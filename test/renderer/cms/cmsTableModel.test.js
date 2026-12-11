// Goal: the CMS table's pure core behaves like a spreadsheet and never lets
// text become a wrong value. Clipboard text round-trips through the same
// tab-separated rules spreadsheets use; the keyboard moves as in one; a pasted
// block lands where the selection says, refuses values its cells cannot take
// (and repeated unique values) one by one; a sort is a view that keeps empty
// values last (view/viewQuery.ts, tested whole in cmsTableViews.test.js); local and connected-CMS cells read text as values only where it
// converts without guessing, and hold every value to the field's own rules; a
// local change set leaves untouched items as the very same values and never
// writes over code; a run of CMS writes stops after repeated failures and
// counts every change; and the row window stays bounded however tall the
// screen or long the collection.
// Method: the modules are bundled together and called with values written
// here; a translator that names its key stands in for the catalog.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/cms-table-model.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const modules = [
  'tsv',
  'gridSelection',
  'gridKeys',
  'view/viewQuery',
  'tablePaste',
  'useVirtualRows',
  'viewPreference',
  'local/localCells',
  'local/localEdits',
  'remote/remoteCells',
  'remote/remoteWrites',
];
buildSync({
  stdin: { contents: modules.map((name) => `export * from './src/features/cms/table/${name}';`).join('\n'), resolveDir: ROOT, loader: 'ts' },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['react', 'react-dom'],
  logLevel: 'silent',
});
const table = require(output);
const translate = (key, params) => (params === undefined ? key : `${key} ${JSON.stringify(params)}`);
const rules = { enforced: false, translate };

test('clipboard text round-trips through spreadsheet quoting', () => {
  const block = [
    ['plain', 'with\ttab', 'two\nlines'],
    ['say "hi"', '', 'end'],
  ];
  const text = table.toTsv(block);
  assert.equal(text, 'plain\t"with\ttab"\t"two\nlines"\n"say ""hi"""\t\tend');
  assert.deepEqual(table.parseTsv(text), block);
  // A spreadsheet's trailing line break is not an empty row; Windows line ends read the same.
  assert.deepEqual(table.parseTsv('a\tb\r\nc\td\r\n'), [
    ['a', 'b'],
    ['c', 'd'],
  ]);
  assert.deepEqual(table.parseTsv(''), [['']]);
});

test('a paste or copy of any size is read whole', () => {
  assert.equal(table.parseTsv('x'.repeat(4_000_001))[0][0].length, 4_000_001);
  const rows = Array.from({ length: 30_000 }, (_, row) => Array.from({ length: 12 }, (_, column) => `${row}:${column}`));
  const read = table.parseTsv(table.toTsv(rows));
  assert.equal(read.length, 30_000);
  assert.deepEqual(read[29_999], rows[29_999]);
});

test('keys move as in a spreadsheet and stay inside the table', () => {
  const size = { rows: 3, columns: 2 };
  const key = (name, extra = {}) => table.gridKeyAction({ key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra });
  assert.deepEqual(key('ArrowDown'), { kind: 'move', move: 'down', extend: false });
  assert.deepEqual(key('ArrowRight', { shiftKey: true }), { kind: 'move', move: 'right', extend: true });
  assert.deepEqual(key('ArrowLeft', { metaKey: true }), { kind: 'none' });
  assert.deepEqual(key('Enter'), { kind: 'edit' });
  assert.deepEqual(key('Tab', { shiftKey: true }), { kind: 'move', move: 'previous', extend: false });
  assert.deepEqual(key('a'), { kind: 'type', text: 'a' });
  assert.deepEqual(key('c', { metaKey: true }), { kind: 'none' }, 'Cmd+C belongs to the copy event');
  assert.deepEqual(key(' '), { kind: 'toggle' });
  assert.deepEqual(key('Shift'), { kind: 'none' });
  assert.deepEqual(table.moved({ row: 0, column: 1 }, 'next', size), { row: 1, column: 0 }, 'Tab wraps to the next row');
  assert.deepEqual(table.moved({ row: 1, column: 0 }, 'previous', size), { row: 0, column: 1 });
  assert.deepEqual(table.moved({ row: 2, column: 1 }, 'next', size), { row: 2, column: 1 }, 'the last cell stays put');
  assert.deepEqual(table.moved({ row: 0, column: 0 }, 'up', size), { row: 0, column: 0 });
  assert.deepEqual(table.clampPoint({ row: 9, column: -3 }, size), { row: 2, column: 0 });
  assert.deepEqual(table.clampPoint({ row: 4, column: 4 }, { rows: 0, columns: 0 }), { row: 0, column: 0 });
});

test('a pasted block lands at the selection; one value fills a chosen block', () => {
  const size = { rows: 4, columns: 3 };
  const range = table.rangeOf({ active: { row: 1, column: 2 }, anchor: { row: 2, column: 1 } });
  assert.deepEqual(range, { rowFirst: 1, rowLast: 2, columnFirst: 1, columnLast: 2 });
  const filled = table.pasteTargets([['x']], range, size);
  assert.equal(filled.length, 4);
  assert.ok(filled.every((target) => target.text === 'x'));
  const block = table.pasteTargets(
    [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
      ['g', 'h', 'i'],
      ['j', 'k', 'l'],
    ],
    range,
    size,
  );
  // Cut at the table's edges, never wrapped: rows 1–3, columns 1–2.
  assert.deepEqual(
    block.map((target) => `${target.row}:${target.column}:${target.text}`),
    ['1:1:a', '1:2:b', '2:1:d', '2:2:e', '3:1:g', '3:2:h'],
  );
});

test('a paste refuses what its cells cannot take, one value at a time', () => {
  const columns = [
    { key: 'name', unique: false },
    { key: 'slug', unique: true },
    { key: 'price', unique: false },
    { key: 'photo', unique: false },
  ];
  const values = [
    { name: 'A', slug: 'a', price: 1 },
    { name: 'B', slug: 'b', price: 2 },
    { name: 'C', slug: 'c', price: 3 },
  ];
  const source = {
    rows: values.map((value, index) => ({ key: String(index), index, title: value.name })),
    shownRows: [0, 1, 2],
    shownColumns: columns,
    cell: (row, column) => ({
      edit: 'text',
      text: column.key === 'photo' ? undefined : String(values[row][column.key]),
      pasteable: column.key !== 'photo',
      loading: false,
    }),
    parse: (_row, column, text) => {
      if (column.key === 'price') {
        return /^\d+$/.test(text) ? { ok: true, value: Number(text) } : { ok: false, error: 'not a number' };
      }
      return { ok: true, value: text };
    },
    reasons: { notPasteable: 'not pasteable', duplicate: 'duplicate' },
  };
  const targets = [
    { row: 0, column: 1, text: 'c' }, // Row 2 holds slug "c": refused.
    { row: 1, column: 1, text: 'new' },
    { row: 2, column: 1, text: 'new' }, // Repeats the slug pasted just above: refused.
    { row: 0, column: 2, text: 'ten' },
    { row: 1, column: 2, text: '20' },
    { row: 2, column: 3, text: 'x.png' },
    { row: 2, column: 0, text: 'Z' },
  ];
  const plan = table.planPaste(targets, source);
  assert.deepEqual(plan.changes, [
    { row: 1, column: 'slug', value: 'new' },
    { row: 1, column: 'price', value: 20 },
    { row: 2, column: 'name', value: 'Z' },
  ]);
  assert.equal(plan.refused, 4);
  assert.equal(plan.reason, 'duplicate');
  // Swapping two slugs in one paste is refused: one half could fail and leave both items sharing one.
  const swap = table.planPaste(
    [
      { row: 0, column: 1, text: 'b' },
      { row: 1, column: 1, text: 'a' },
    ],
    source,
  );
  assert.equal(swap.refused, 2);
  const same = table.planPaste([{ row: 0, column: 1, text: 'a' }], source);
  assert.equal(same.refused, 0, 'a cell may take the value it already holds');
});

test('a sort is a view: numbers as numbers, names as read, empty values last', () => {
  const rows = ['Item 10', 'item 2', '', 'Item 1'].map((title, index) => ({ key: String(index), index, title }));
  const prices = [3, undefined, 10, 2];
  const columns = [{ key: 'price', kind: 'number' }];
  const source = { rows, columns, valueOf: (row) => (prices[row] === undefined ? { kind: 'empty' } : { kind: 'number', number: prices[row] }) };
  const view = (sorts, search = '') => ({ search, searchColumns: [], sorts, filter: { conjunction: 'and', conditions: [] }, group: undefined });
  assert.deepEqual(table.queryRows(source, view([])).order, [0, 1, 2, 3]);
  assert.deepEqual(table.queryRows(source, view([{ field: 'price', direction: 'ascending' }])).order, [3, 0, 2, 1]);
  assert.deepEqual(table.queryRows(source, view([{ field: 'price', direction: 'descending' }])).order, [2, 0, 3, 1]);
  assert.deepEqual(table.queryRows(source, view([], 'ITEM')).order, [0, 1, 3]);
});

test('local cells take text only where it converts without guessing', () => {
  const parse = (type, text) => table.parseLocal(type, text, translate);
  assert.deepEqual(parse('number', ' 4.5 '), { ok: true, value: 4.5 });
  assert.deepEqual(parse('number', ''), { ok: true, value: '' });
  assert.equal(parse('number', '1,200').ok, false, 'a thousands comma means different things in different places');
  assert.equal(parse('number', 'Infinity').ok, false);
  assert.deepEqual(parse('boolean', 'Yes'), { ok: true, value: true });
  assert.deepEqual(parse('boolean', 'FALSE'), { ok: true, value: false });
  assert.equal(parse('boolean', 'maybe').ok, false);
  assert.equal(parse('boolean', '').ok, false, 'a switch must say yes or no');
  assert.deepEqual(parse('date', '2026-12-01'), { ok: true, value: '2026-12-01' });
  assert.equal(parse('date', '2026-02-30').ok, false);
  assert.deepEqual(parse('color', '#1e90ff'), { ok: true, value: '#1e90ff' });
  assert.equal(parse('color', 'blue-ish').ok, false);
  assert.equal(parse('email', 'not an email').ok, false);
  assert.deepEqual(parse('link', 'https://example.com'), { ok: true, value: 'https://example.com' });
  assert.equal(parse('link', 'example dot com').ok, false);
  for (const type of ['image', 'list', 'object', 'objects', 'code']) {
    assert.equal(parse(type, 'anything').ok, false, `${type} is never pasted over`);
  }
  // Each value is edited as the item editor's field for that value would be.
  assert.equal(table.localCell('text', 'Plain').edit, 'text');
  assert.equal(table.localCell('text', '<p>Rich</p>').edit, 'sheet');
  assert.equal(table.localCell('text', '<p>Rich</p>').pasteable, false);
  assert.equal(table.localCell('text', 7).edit, 'number', 'a number in a text column edits as a number');
  assert.equal(table.localCell('boolean', true).text, 'TRUE');
  assert.equal(table.localCell('image', { __expr: 'hero', __asset: 'src/assets/hero.png' }).pasteable, false);
  assert.equal(table.localCell('list', ['a']).text, undefined);
});

test('a local change set is one new list that leaves other items and code untouched', () => {
  const second = { title: 'Two', price: 2 };
  const items = [{ title: 'One', price: 1, year: { __expr: 'new Date().getFullYear()' } }, second, 'loose'];
  const applied = table.applyLocalChanges(items, [
    { row: 0, column: 'price', value: 10 },
    { row: 0, column: 'year', value: 2026 },
    { row: 1, column: 'price', value: 2 },
    { row: 2, column: 'title', value: 'x' },
  ]);
  assert.equal(applied.changed, 1);
  assert.equal(applied.refused, 2, 'code and an item that is not a set of fields are refused');
  assert.deepEqual(applied.items[0], { title: 'One', price: 10, year: { __expr: 'new Date().getFullYear()' } });
  assert.deepEqual(Object.keys(applied.items[0]), ['title', 'price', 'year'], 'keys keep their order');
  assert.equal(applied.items[1], second, 'an unchanged item is the same value');
  assert.equal(table.applyLocalChanges(items, [{ row: 1, column: 'price', value: 2 }]).items, items, 'no change, no new list');
  assert.throws(() => table.applyLocalChanges(items, [{ row: 3, column: 'title', value: 'x' }]), /existing item/);
});

test('connected-CMS cells read text as the field’s value and hold it to its rules', () => {
  const field = (type, extra = {}) => ({ name: 'f', title: 'F', description: '', required: false, rules: [], type, ...extra });
  const string = (options = []) => ({ kind: 'string', options });
  const choices = field(string([{ title: 'Large', value: 'lg' }]));
  assert.deepEqual(table.parseRemote(choices, 'large', rules), { ok: true, value: 'lg' }, 'a choice by its title');
  assert.deepEqual(table.parseRemote(choices, 'lg', rules), { ok: true, value: 'lg' });
  assert.equal(table.parseRemote(choices, 'huge', rules).ok, false);
  assert.deepEqual(table.parseRemote(field({ kind: 'slug', options: [] }), ' my-post ', rules), { ok: true, value: { _type: 'slug', current: 'my-post' } });
  assert.deepEqual(table.parseRemote(field({ kind: 'datetime', options: [] }), '2026-12-01T09:30:00Z', rules), { ok: true, value: '2026-12-01T09:30:00.000Z' });
  assert.equal(table.parseRemote(field({ kind: 'date', options: [] }), '2026-02-30', rules).ok, false);
  assert.deepEqual(table.parseRemote(field(string()), '', rules), { ok: true, value: undefined }, 'empty text unsets');
  const email = field({ kind: 'email', options: [] }, { rules: [{ level: 'error', kind: 'email' }] });
  assert.equal(table.parseRemote(email, 'nope', rules).ok, false, 'the field’s own rule refuses it');
  const warned = field({ kind: 'number', options: [] }, { rules: [{ level: 'warning', kind: 'max', limit: 5 }] });
  assert.deepEqual(table.parseRemote(warned, '9', rules), { ok: true, value: 9 }, 'a warning does not refuse');
  const required = field(string(), { required: true });
  assert.equal(table.parseRemote(required, '', { enforced: true, translate }).ok, false, 'an Astro entry keeps its required field');
  assert.equal(table.parseRemote(required, '', rules).ok, true, 'a CMS draft may be empty until publishing');
  for (const kind of ['image', 'file', 'reference', 'richText', 'geopoint']) {
    assert.equal(table.remoteCell(field({ kind, to: [], fields: [] }), undefined).pasteable, false, `${kind} is never pasted over`);
  }
  assert.equal(table.remoteCell(field(string(), { readOnly: 'always' }), 'x').edit, 'locked');
  assert.equal(table.remoteCell(field(string(), { readOnly: 'when-set' }), undefined).edit, 'text');
  assert.equal(table.remoteUnique(field({ kind: 'slug', options: [] })), true);
});

test('a run of CMS writes goes in order, stops after repeated failures and counts every change', async () => {
  const changes = Array.from({ length: 6 }, (_, index) => ({ id: `d${index}`, field: 'title', value: `T${index}` }));
  const order = [];
  const answers = [true, false, false, false, true, true];
  const settled = [];
  const outcome = await table.runWrites(
    changes,
    async (change) => {
      order.push(change.id);
      const index = Number(change.id.slice(1));
      return answers[index] ? { ok: true, value: { id: change.id } } : { ok: false, message: `refused ${change.id}` };
    },
    (change, result) => settled.push(`${change.id}:${result.ok}`),
  );
  assert.deepEqual(order, ['d0', 'd1', 'd2', 'd3'], 'three failures in a row stop the run');
  assert.deepEqual(outcome, { saved: 1, failed: 5, reason: 'refused d1' });
  assert.equal(settled.length, 6, 'every cell is settled, sent or not');
  const thrown = await table.runWrites(
    [changes[0]],
    async () => Promise.reject(new Error('offline')),
    () => undefined,
  );
  assert.equal(thrown.failed, 1);
  const chain = table.createWriteChain();
  const log = [];
  // The first run is held until the test releases it, so the second is queued behind a run still in flight.
  let releaseFirst = () => undefined;
  const firstHeld = new Promise((resolve) => (releaseFirst = resolve));
  const runs = Promise.all([
    chain(async () => {
      await firstHeld;
      log.push('first');
    }),
    chain(async () => log.push('second')),
  ]);
  await Promise.resolve();
  assert.deepEqual(log, [], 'the second run has not started while the first is held');
  releaseFirst();
  await runs;
  assert.deepEqual(log, ['first', 'second'], 'a run waits for the one before it');
});

test('the row window stays bounded; a stored list or table choice is read defensively', () => {
  const window = table.rowWindow({ scrollTopPx: 36_000, heightPx: 700, rowHeightPx: 36, count: 2_000 });
  assert.ok(window.first > 900 && window.end < 1_040, `window ${window.first}..${window.end}`);
  assert.ok(window.end - window.first <= 160);
  const tall = table.rowWindow({ scrollTopPx: 0, heightPx: 100_000, rowHeightPx: 36, count: 2_000 });
  assert.equal(tall.end - tall.first, 160, 'a very tall screen still draws a bounded number of rows');
  assert.deepEqual(table.rowWindow({ scrollTopPx: 500, heightPx: 700, rowHeightPx: 36, count: 0 }), { first: 0, end: 0 });
  assert.equal(table.readItemsView('table'), 'table');
  assert.equal(table.readItemsView('grid'), 'list');
  assert.equal(table.readItemsView(undefined), 'list');
});
