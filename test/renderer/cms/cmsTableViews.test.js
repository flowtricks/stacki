// Goal: the CMS table's views behave as Airtable's do and never crash on what a team's file or a CMS hands them.
// Sorting orders numbers as numbers, dates as dates, switches off before on and text as a person reads it, keeps
// empty values last either way and keeps ties in the saved order; several sorts apply in turn. Filters compare by
// the field's kind (text, numbers, dates, switches, choices, lists of tags or references), with "and" and "or",
// leave out conditions still being written and let unread rows through. Grouping gathers rows into runs, empty
// last, and folding a group takes its rows out of the keyboard's way. A view naming fields that are gone is drawn
// without them and says which. Columns arrange with the title first and pinned fields next, and a drag across the
// pin boundary pins or unpins. Starting an edit follows the cell's kind, the key and the pointer. The shared views
// file parses known-good shapes and refuses each bad one with a reason, and 5,000 rows sort, filter and group well
// inside a frame budget.
// Method: the pure modules are bundled with esbuild and called with values written here; mixed, empty, malformed
// and large inputs are built in the test. Timings use performance.now over the real functions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { measureSpeedFactor } = require('../../helpers/rendererModule')('test/helpers/scaleFixtures.ts');

const output = repoPath('node_modules/.stacki-test/cms-table-views.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const modules = [
  'src/features/cms/table/view/viewQuery',
  'src/features/cms/table/view/viewFilter',
  'src/features/cms/table/view/viewValues',
  'src/features/cms/table/view/viewLayout',
  'src/features/cms/table/view/viewModel',
  'src/features/cms/table/gridEditing',
  'src/features/cms/table/gridKeys',
  'src/features/cms/table/useVirtualRows',
  'src/features/cms/table/local/localValues',
  'src/features/cms/table/remote/remoteCellValues',
  'shared/properties/cmsViews',
  'shared/properties/cmsViewsParse',
];
buildSync({
  stdin: { contents: modules.map((name) => `export * from './${name}';`).join('\n'), resolveDir: ROOT, loader: 'ts' },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react-dom'],
  logLevel: 'silent',
});
const views = require(output);

const EMPTY_FILTER = { conjunction: 'and', conditions: [] };
const text = (value) => (value === undefined || value === '' ? { kind: 'empty' } : { kind: 'text', text: value });
const number = (value) => (value === undefined ? { kind: 'empty' } : { kind: 'number', number: value });
const list = (...items) => ({ kind: 'list', items });

// A small collection of every kind, with gaps and mixed values.
function fixture() {
  const records = [
    { title: 'Banana', price: 3, date: '2026-03-01', live: true, kind: 'fruit', tags: ['yellow', 'sweet'] },
    { title: 'apple', price: 10, date: '2025-12-31', live: false, kind: 'fruit', tags: ['red'] },
    { title: 'Carrot', price: undefined, date: '', live: false, kind: 'veg', tags: [] },
    { title: 'Item 10', price: 2, date: '2026-03-01T09:30:00Z', live: true, kind: '', tags: ['red', 'sweet'] },
    { title: 'Item 2', price: 2, date: 'not a date', live: true, kind: 'veg', tags: ['green'] },
  ];
  const columns = [
    { key: 'title', kind: 'text' },
    { key: 'price', kind: 'number' },
    { key: 'date', kind: 'date' },
    { key: 'live', kind: 'boolean' },
    { key: 'kind', kind: 'choice' },
    { key: 'tags', kind: 'list' },
  ];
  const valueOf = (row, column) => {
    const record = records[row];
    switch (column.key) {
      case 'title':
        return text(record.title);
      case 'price':
        return number(record.price);
      case 'date':
        return text(record.date);
      case 'live':
        return { kind: 'boolean', value: record.live };
      case 'kind':
        return text(record.kind);
      case 'tags':
        return list(...record.tags);
      default:
        return undefined;
    }
  };
  return { rows: records.map((record, index) => ({ index, title: record.title })), columns, valueOf };
}

const query = (source, view) => views.queryRows(source, { search: '', searchColumns: [], sorts: [], filter: EMPTY_FILTER, group: undefined, ...view });
const condition = (field, operator, ...value) => ({ id: `c${field}${operator}`, field, operator, value });
const filtered = (source, conjunction, ...conditions) => query(source, { filter: { conjunction, conditions } }).order;

test('sorts order each kind as a person expects, empty last both ways, ties in saved order', () => {
  const source = fixture();
  assert.deepEqual(query(source, { sorts: [{ field: 'price', direction: 'ascending' }] }).order, [3, 4, 0, 1, 2]);
  assert.deepEqual(query(source, { sorts: [{ field: 'price', direction: 'descending' }] }).order, [1, 0, 3, 4, 2]);
  assert.deepEqual(query(source, { sorts: [{ field: 'title', direction: 'ascending' }] }).order, [1, 0, 2, 4, 3], 'Item 2 before Item 10');
  assert.deepEqual(query(source, { sorts: [{ field: 'live', direction: 'ascending' }] }).order, [1, 2, 0, 3, 4], 'off before on');
  // A value that names no date sorts by its words after the dates; an empty one sorts last.
  assert.deepEqual(query(source, { sorts: [{ field: 'date', direction: 'ascending' }] }).order.at(-1), 2);
  assert.deepEqual(query(source, { sorts: [{ field: 'date', direction: 'ascending' }] }).order[0], 1, 'the oldest date first');
  assert.deepEqual(query(source, { sorts: [{ field: 'tags', direction: 'ascending' }] }).order.at(-1), 2, 'an empty list last');
});

test('several sorts apply in turn, and a sort on a field the table lacks is ignored', () => {
  const source = fixture();
  const order = query(source, {
    sorts: [
      { field: 'live', direction: 'descending' },
      { field: 'price', direction: 'ascending' },
      { field: 'gone', direction: 'ascending' },
    ],
  }).order;
  assert.deepEqual(order, [3, 4, 0, 1, 2]);
});

test('filters compare by kind: text, numbers, dates, switches, choices and lists', () => {
  const source = fixture();
  assert.deepEqual(filtered(source, 'and', condition('title', 'contains', 'AN')), [0]);
  assert.deepEqual(filtered(source, 'and', condition('title', 'notContains', 'item')), [0, 1, 2]);
  assert.deepEqual(filtered(source, 'and', condition('title', 'is', 'APPLE')), [1]);
  assert.deepEqual(filtered(source, 'and', condition('kind', 'isEmpty')), [3]);
  assert.deepEqual(filtered(source, 'and', condition('kind', 'isNotEmpty')), [0, 1, 2, 4]);
  assert.deepEqual(filtered(source, 'and', condition('price', 'greater', '2')), [0, 1]);
  assert.deepEqual(filtered(source, 'and', condition('price', 'lessOrEqual', '2')), [3, 4]);
  assert.deepEqual(filtered(source, 'and', condition('price', 'notEqual', '2')), [0, 1, 2], 'an empty number is "not equal"');
  assert.deepEqual(filtered(source, 'and', condition('price', 'equal', 'two')), [0, 1, 2, 3, 4], 'a value that is no number filters nothing');
  assert.deepEqual(filtered(source, 'and', condition('date', 'on', '2026-03-01')), [0, 3], 'a time on that day is on it');
  assert.deepEqual(filtered(source, 'and', condition('date', 'before', '2026-01-01')), [1]);
  assert.deepEqual(filtered(source, 'and', condition('date', 'after', '2026-01-01')), [0, 3]);
  assert.deepEqual(filtered(source, 'and', condition('live', 'checked')), [0, 3, 4]);
  assert.deepEqual(filtered(source, 'and', condition('live', 'unchecked')), [1, 2]);
  assert.deepEqual(filtered(source, 'and', condition('kind', 'hasAnyOf', 'veg', 'nut')), [2, 4]);
  assert.deepEqual(filtered(source, 'and', condition('tags', 'hasAnyOf', 'RED')), [1, 3]);
  assert.deepEqual(filtered(source, 'and', condition('tags', 'hasAllOf', 'red', 'sweet')), [3]);
  assert.deepEqual(filtered(source, 'and', condition('tags', 'isExactly', 'sweet', 'yellow')), [0]);
  assert.deepEqual(filtered(source, 'and', condition('tags', 'contains', 'ree')), [4], 'contains reads inside each item');
  assert.deepEqual(filtered(source, 'and', condition('tags', 'isEmpty')), [2]);
});

test('and needs every condition, or needs one; incomplete or unknown conditions are left out', () => {
  const source = fixture();
  const cheap = condition('price', 'less', '5');
  const live = condition('live', 'checked');
  assert.deepEqual(filtered(source, 'and', cheap, live), [0, 3, 4]);
  assert.deepEqual(filtered(source, 'or', condition('price', 'greater', '5'), condition('kind', 'isEmpty')), [1, 3]);
  assert.deepEqual(filtered(source, 'and', condition('title', 'contains')), [0, 1, 2, 3, 4], 'no value yet: no effect');
  assert.deepEqual(filtered(source, 'and', condition('gone', 'contains', 'x')), [0, 1, 2, 3, 4], 'a field the table lacks');
  assert.deepEqual(filtered(source, 'and', condition('live', 'contains', 'x')), [0, 1, 2, 3, 4], 'an operator the kind lacks');
  assert.deepEqual(filtered(source, 'or'), [0, 1, 2, 3, 4], 'an empty "or" filter shows everything');
});

test('rows not read yet pass filters, sort last and are counted', () => {
  const source = { ...fixture() };
  const read = source.valueOf;
  source.valueOf = (row, column) => (row === 1 ? undefined : read(row, column));
  const result = query(source, {
    filter: { conjunction: 'and', conditions: [condition('price', 'greater', '50')] },
    sorts: [{ field: 'price', direction: 'ascending' }],
  });
  assert.deepEqual(result.order, [1]);
  assert.equal(result.unread, 1);
});

test('the search reads the title and the shown columns', () => {
  const source = fixture();
  assert.deepEqual(query(source, { search: 'sweet', searchColumns: ['tags'] }).order, [0, 3]);
  assert.deepEqual(query(source, { search: 'sweet', searchColumns: [] }).order, []);
  assert.deepEqual(query(source, { search: '  carrot ', searchColumns: [] }).order, [2]);
});

test('groups gather each value once, empty last, rows sorted inside, and fold out of the order', () => {
  const source = fixture();
  const result = query(source, { group: { field: 'kind', direction: 'ascending' }, sorts: [{ field: 'price', direction: 'descending' }] });
  assert.deepEqual(
    result.groups.map((group) => [group.label, group.count]),
    [
      ['fruit', 2],
      ['veg', 2],
      ['', 1],
    ],
  );
  assert.deepEqual(result.order, [1, 0, 4, 2, 3]);
  const layout = views.layoutOf(result, new Set(['veg']));
  assert.deepEqual(layout.order, [1, 0, 3], 'a folded group’s rows leave the keyboard’s order');
  assert.deepEqual(
    layout.lines.map((line) => line.kind),
    ['group', 'row', 'row', 'group', 'group', 'row'],
  );
  assert.deepEqual(layout.lineOf, [1, 2, 5]);
  // "Apple" and "apple" are two values that read alike: two groups, never interleaved.
  const cased = {
    rows: ['a', 'b', 'c', 'd'].map((title, index) => ({ index, title })),
    columns: [{ key: 'name', kind: 'text' }],
    valueOf: (row) => text(['Apple', 'apple', 'Apple', 'apple'][row]),
  };
  assert.equal(query(cased, { group: { field: 'name', direction: 'ascending' } }).groups.length, 2);
});

test('a view naming fields that are gone is drawn without them and says which', () => {
  const view = {
    ...views.plainView('grid', 'Grid'),
    order: ['answer', 'old', 'question'],
    hidden: ['question', 'gone'],
    pinned: ['answer', 'question'],
    widths: { answer: 300, old: 200 },
    sorts: [{ field: 'old', direction: 'ascending' }],
    filter: { conjunction: 'or', conditions: [{ id: 'c1', field: 'gone', operator: 'isEmpty', value: [] }] },
    group: { field: 'old', direction: 'ascending' },
  };
  const fitted = views.fitView(view, new Set(['question', 'answer']), 'question');
  assert.deepEqual(fitted.dropped, ['gone', 'old']);
  assert.deepEqual(fitted.view.order, ['answer']);
  assert.deepEqual(fitted.view.hidden, [], 'the title is never hidden');
  assert.deepEqual(fitted.view.pinned, ['answer'], 'the title is pinned already, never listed');
  assert.deepEqual(fitted.view.widths, { answer: 300 });
  assert.deepEqual(fitted.view.sorts, []);
  assert.deepEqual(fitted.view.filter.conditions, []);
  assert.equal(fitted.view.group, undefined);
  assert.deepEqual(views.fitView(views.plainView('grid', 'Grid'), new Set(), 'x').dropped, []);
});

test('columns arrange title first, then pinned, then the rest; hidden ones leave', () => {
  const column = (key) => ({ key, label: key, kind: 'text' });
  const all = ['title', 'a', 'b', 'c', 'd'].map(column);
  const view = { ...views.plainView('grid', 'Grid'), order: ['c', 'a'], hidden: ['b'], pinned: ['a'] };
  const arranged = views.arrangeColumns(all, view);
  assert.deepEqual(
    arranged.columns.map((entry) => entry.key),
    ['title', 'a', 'c', 'd'],
  );
  assert.equal(arranged.pinnedCount, 2);
});

test('moving a field: before another, last, and across the pin boundary', () => {
  const view = { ...views.plainView('grid', 'Grid'), pinned: ['a'] };
  const fields = ['a', 'b', 'c', 'd'];
  const pinned = new Set(view.pinned);
  const move = (key, index) => views.movedField(view, fields, views.dropTarget(fields, pinned, { key, index }));
  assert.deepEqual(move('d', 1).order, ['a', 'd', 'b', 'c']);
  assert.deepEqual(move('d', 1).pinned, ['a'], 'right after the pinned ones, it keeps its own state: unpinned');
  assert.deepEqual(move('c', 0).pinned, ['c', 'a'], 'dropped among the pinned ones, it pins');
  assert.deepEqual(move('a', 2).pinned, [], 'dropped past them, it unpins');
  assert.deepEqual(move('a', 2).order, ['b', 'c', 'a', 'd']);
  assert.deepEqual(move('b', 99).order, ['a', 'c', 'd', 'b'], 'past the end lands last');
  assert.throws(() => views.dropTarget(fields, pinned, { key: 'zz', index: 0 }), /Assertion failed: dropTarget/);
});

test('view edits keep widths in range and take any number of conditions', () => {
  const view = views.plainView('grid', 'Grid');
  assert.equal(views.withWidth(view, 'a', 5).widths.a, 72);
  assert.equal(views.withWidth(view, 'a', 9_000).widths.a, 800);
  assert.deepEqual(views.withHidden(views.withHidden(view, 'a', { hidden: true }), 'a', { hidden: false }).hidden, []);
  assert.deepEqual(views.withPinned(view, 'a', { pinned: true }).pinned, ['a']);
  let filtering = view;
  for (let index = 0; index < 500; index++) {
    filtering = views.withCondition(filtering, { id: `c${index}`, field: 'a', operator: 'isEmpty', value: [] });
  }
  assert.equal(filtering.filter.conditions.length, 500);
  const ids = Array.from({ length: 30 }, () => views.freshId('v', []));
  assert.ok(ids.every((id) => /^v[a-z0-9]+$/.test(id)));
  assert.throws(() => views.plainView('', 'x'), /Assertion failed: plainView/);
});

test('operators and operands follow the field kind', () => {
  assert.deepEqual(views.operatorsFor('boolean'), ['checked', 'unchecked']);
  assert.ok(views.operatorsFor('number').includes('greaterOrEqual'));
  assert.ok(!views.operatorsFor('text').includes('greater'));
  assert.equal(views.operandOf('isEmpty'), 'none');
  assert.equal(views.operandOf('hasAllOf'), 'many');
  assert.equal(views.operandOf('before'), 'one');
  assert.equal(views.timeOf('nonsense'), undefined);
  assert.equal(views.dayOf('2026-02-30'), undefined, 'a day that does not exist names no day');
});

test('starting an edit follows the cell, the key and the pointer, as Airtable does', () => {
  const cell = (edit, more = {}) => ({ edit, text: '', pasteable: true, loading: false, ...more });
  const request = (more = {}) => ({
    at: { row: 0, column: 1 },
    row: 4,
    column: 'answer',
    nameColumn: false,
    typed: undefined,
    coarse: false,
    text: () => 'Old',
    ...more,
  });
  assert.deepEqual(views.editStart(cell('longtext'), request()), { kind: 'longtext', at: { row: 0, column: 1 }, initial: 'Old' });
  assert.deepEqual(views.editStart(cell('longtext'), request({ typed: 'N' })).initial, 'N', 'typing replaces');
  assert.deepEqual(views.editStart(cell('text'), request({ typed: 'x' })), { kind: 'inline', at: { row: 0, column: 1 }, initial: 'x', edit: 'text' });
  assert.deepEqual(views.editStart(cell('choice'), request({ typed: 'b' })).query, 'b', 'typing searches the choices');
  assert.equal(views.editStart(cell('sheet'), request()).kind, 'sheet');
  assert.equal(views.editStart(cell('sheet'), request({ typed: '2' })).kind, 'inline', 'a date takes typing in the cell');
  assert.equal(views.editStart(cell('sheet', { pasteable: false }), request({ typed: 'x' })).kind, 'sheet', 'a picture opens its editor');
  assert.equal(views.editStart(cell('toggle'), request()).kind, 'toggle');
  assert.equal(views.editStart(cell('toggle'), request({ typed: 'x' })).kind, 'none');
  assert.equal(views.editStart(cell('locked'), request()).kind, 'none');
  assert.equal(views.editStart(cell('text', { loading: true }), request()).kind, 'none');
  assert.equal(views.editStart(cell('longtext'), request({ coarse: true })).kind, 'sheet', 'a finger edits in a sheet');
  assert.equal(views.editStart(cell('locked'), request({ nameColumn: true })).kind, 'open');
  assert.throws(() => views.editStart(cell('text'), request({ row: -1 })), /Assertion failed: editStart/);
  assert.deepEqual(views.gridKeyAction({ key: 'Delete', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }), { kind: 'clear' });
  assert.deepEqual(views.gridKeyAction({ key: 'Backspace', shiftKey: false, altKey: false, ctrlKey: false, metaKey: false }), { kind: 'clear' });
});

test('local and CMS values become comparable values; code and unread rows never crash', () => {
  assert.equal(views.localKind('longtext'), 'text');
  assert.equal(views.localKind('list'), 'list');
  assert.deepEqual(views.localCellValue(''), { kind: 'empty' });
  assert.deepEqual(views.localCellValue(4), { kind: 'number', number: 4 });
  assert.deepEqual(views.localCellValue('<p>Soft <b>linen</b></p>'), { kind: 'text', text: 'Soft linen' });
  assert.deepEqual(views.localCellValue(['a', { name: 'B' }, { other: 1 }]), { kind: 'list', items: ['a', 'B'] });
  assert.deepEqual(views.localCellValue(Number.NaN), { kind: 'empty' });
  const references = () => [{ id: 'r1', title: 'Jane' }];
  const choice = { kind: 'string', options: [{ title: 'News', value: 'news' }] };
  assert.equal(views.remoteKind(choice), 'choice');
  assert.deepEqual(views.remoteFilterOptions(choice, references), [{ value: 'news', label: 'News' }]);
  assert.deepEqual(views.remoteCellValue({ kind: 'reference', to: ['author'] }, { _ref: 'r1' }, references), { kind: 'list', items: ['Jane'] });
  assert.deepEqual(views.remoteCellValue({ kind: 'array', of: [{ kind: 'reference', to: ['author'] }] }, [{ _ref: 'r1' }, { _ref: 'gone' }], references), {
    kind: 'list',
    items: ['Jane', 'gone'],
  });
  assert.deepEqual(views.remoteCellValue({ kind: 'slug', options: [] }, { _type: 'slug', current: 'a-b' }, references), { kind: 'text', text: 'a-b' });
  assert.deepEqual(views.remoteCellValue({ kind: 'richText' }, [{ children: [{ text: 'Hi' }, { text: 'there' }] }], references), {
    kind: 'text',
    text: 'Hi there',
  });
  assert.deepEqual(views.remoteCellValue({ kind: 'number', options: [] }, 'x', references), { kind: 'empty' });
  assert.equal(views.summaryCellValue({ kind: 'reference', to: [] }, 'Jane'), undefined, 'a summary line is not a list');
  assert.deepEqual(views.summaryCellValue({ kind: 'number', options: [] }, 3), { kind: 'number', number: 3 });
  assert.equal(views.summaryCellValue({ kind: 'string', options: [] }, undefined), undefined);
});

test('the views file parses good shapes and refuses each bad one with a reason', () => {
  const good = {
    version: 1,
    collections: {
      'local:content/faqs.json': {
        views: [
          {
            id: 'grid',
            name: 'Grid',
            order: ['question', 'answer'],
            hidden: ['answer'],
            pinned: [],
            widths: { question: 240 },
            sorts: [{ field: 'question', direction: 'descending' }],
            filter: { conjunction: 'or', conditions: [{ id: 'c1', field: 'answer', operator: 'contains', value: ['ship'] }] },
            group: { field: 'answer', direction: 'ascending' },
            rowHeight: 'tall',
          },
        ],
      },
    },
  };
  const parsed = views.parseCmsViews(good);
  assert.equal(parsed.ok, true);
  const text = views.serializeCmsViews(parsed.value);
  assert.deepEqual(views.parseCmsViewsSource(text), parsed, 'what is written reads back the same');
  assert.ok(text.endsWith('\n'));
  assert.deepEqual(views.parseCmsViewsSource(undefined), { ok: true, value: { version: 1, collections: {} } });
  const view = good.collections['local:content/faqs.json'].views[0];
  const withView = (change) => ({ version: 1, collections: { k: { views: [{ ...view, ...change }] } } });
  const bad = [
    ['not json', '{'],
    ['an array', '[]'],
    ['version 2', JSON.stringify({ ...good, version: 2 })],
    ['no collections', JSON.stringify({ version: 1 })],
    ['views not a list', JSON.stringify({ version: 1, collections: { k: { views: {} } } })],
    ['an empty name', JSON.stringify(withView({ name: '' }))],
    ['a repeated field', JSON.stringify(withView({ order: ['a', 'a'] }))],
    ['a narrow width', JSON.stringify(withView({ widths: { a: 10 } }))],
    ['a fractional width', JSON.stringify(withView({ widths: { a: 100.5 } }))],
    ['an unknown direction', JSON.stringify(withView({ sorts: [{ field: 'a', direction: 'up' }] }))],
    ['an unknown operator', JSON.stringify(withView({ filter: { conjunction: 'and', conditions: [{ id: 'c', field: 'a', operator: 'like', value: [] }] } }))],
    ['a value not a list', JSON.stringify(withView({ filter: { conjunction: 'and', conditions: [{ id: 'c', field: 'a', operator: 'is', value: 'x' }] } }))],
    ['a bad conjunction', JSON.stringify(withView({ filter: { conjunction: 'xor', conditions: [] } }))],
    ['a bad group', JSON.stringify(withView({ group: { field: 'a' } }))],
    ['a bad row height', JSON.stringify(withView({ rowHeight: 'huge' }))],
    ['a repeated view id', JSON.stringify({ version: 1, collections: { k: { views: [view, view] } } })],
  ];
  for (const [name, source] of bad) {
    const result = views.parseCmsViewsSource(source);
    assert.equal(result.ok, false, name);
    assert.match(result.error.message, /^\.stacki\/cms-views\.json: /, `${name} says where`);
  }
});

test('a views file of any size is written and read back whole', () => {
  const fields = Array.from({ length: 3000 }, (_, index) => `field${index}`);
  const view = {
    ...views.plainView('v0', 'n'.repeat(5000)),
    order: fields,
    hidden: fields.slice(1500),
    sorts: fields.slice(0, 100).map((field) => ({ field, direction: 'ascending' })),
    filter: {
      conjunction: 'and',
      conditions: fields.slice(0, 300).map((field, index) => ({ id: `c${index}`, field, operator: 'contains', value: ['x'.repeat(2000)] })),
    },
  };
  const list = Array.from({ length: 200 }, (_, index) =>
    index === 0 ? view : { ...view, id: `v${index}`, order: [], hidden: [], sorts: [], filter: { conjunction: 'and', conditions: [] } },
  );
  const collections = Object.fromEntries(Array.from({ length: 600 }, (_, index) => [`local:content/${index}.json`, { views: [list[1]] }]));
  const file = { version: 1, collections: { ...collections, big: { views: list } } };
  const parsed = views.parseCmsViews(file);
  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.error.message);
  assert.deepEqual(views.parseCmsViewsSource(views.serializeCmsViews(parsed.value)), parsed);
  assert.equal(parsed.value.collections.big.views.length, 200);
  assert.equal(parsed.value.collections.big.views[0].order.length, 3000);
});

test('lines of two heights find their window by offsets, bounded however tall the screen', () => {
  const heights = Array.from({ length: 5_000 }, (_, index) => (index % 50 === 0 ? 36 : 100));
  const offsets = views.lineOffsets(heights);
  assert.equal(offsets.length, 5_001);
  assert.equal(offsets[2], 136);
  const middle = views.offsetWindow({ scrollTopPx: offsets[2_500], heightPx: 800, offsets });
  assert.ok(middle.first <= 2_500 && middle.end > 2_500, `${middle.first}..${middle.end}`);
  assert.ok(middle.end - middle.first <= 160);
  const tall = views.offsetWindow({ scrollTopPx: 0, heightPx: 1_000_000, offsets });
  assert.equal(tall.end - tall.first, 160, 'a very tall screen still draws a bounded number of lines');
  assert.deepEqual(views.offsetWindow({ scrollTopPx: 400, heightPx: 700, offsets: [0] }), { first: 0, end: 0 });
  assert.throws(() => views.lineOffsets([36, 0]), /Assertion failed: lineOffsets/);
});

test('5,000 rows sort, filter, search and group inside a frame budget', () => {
  const count = 5_000;
  const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon'];
  const source = {
    rows: Array.from({ length: count }, (_, index) => ({ index, title: `Item ${count - index}` })),
    columns: [
      { key: 'title', kind: 'text' },
      { key: 'price', kind: 'number' },
      { key: 'kind', kind: 'choice' },
      { key: 'tags', kind: 'list' },
    ],
    valueOf: (row, column) => {
      if (column.key === 'price') {
        return row % 17 === 0 ? { kind: 'empty' } : number((row * 7919) % 1000);
      }
      if (column.key === 'kind') {
        return text(words[row % words.length]);
      }
      if (column.key === 'tags') {
        return list(words[row % 3], words[(row + 1) % 5]);
      }
      return text(`Item ${count - row}`);
    },
  };
  const view = {
    search: 'item',
    searchColumns: ['kind'],
    sorts: [
      { field: 'kind', direction: 'ascending' },
      { field: 'price', direction: 'descending' },
    ],
    filter: { conjunction: 'and', conditions: [condition('price', 'greater', '100'), condition('tags', 'hasAnyOf', 'beta', 'gamma')] },
    group: { field: 'kind', direction: 'ascending' },
  };
  views.queryRows(source, view);
  const started = performance.now();
  const result = views.queryRows(source, view);
  const layout = views.layoutOf(result, new Set(['beta']));
  const elapsed = performance.now() - started;
  assert.ok(result.order.length > 1_000, `${result.order.length} rows kept`);
  assert.equal(result.groups.length, 5);
  assert.ok(layout.order.length < result.order.length);
  // 400 ms on the reference machine (locally a few tens of milliseconds), scaled by how much slower this runner
  // measured the same fixed workload in this run, so a loaded runner is held to the same standard.
  const elapsedMsMax = 400 * measureSpeedFactor();
  assert.ok(elapsed < elapsedMsMax, `5,000 rows took ${elapsed.toFixed(1)} ms (bound ${Math.round(elapsedMsMax)} ms)`);
});
