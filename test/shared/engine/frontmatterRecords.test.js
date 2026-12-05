// Goal: a frontmatter list of records (`const features = [{ heading, icon, text }, …]`) reads as rows and typed cells
// even when some fields are not literals (a name the page reads, a method call), and every edit the records editor
// offers (one cell, a row moved, removed or added, a cell switched between kinds) changes only the bytes it should.
// Everything else stays exactly as the strict reader read it before: a value that is not a list of records with a
// code field keeps its "set in code" reason.
//
// Method: real pages go through main's parser with source ranges and readInventory, as the panel reads them. The
// records model turns an edit into the new value text (recordsEdited) and planManagerEdit, the one entry the panel
// uses, writes it; results are compared byte for byte with the page they should be and parsed again. Round trips
// prove source → model → source is unchanged: no edit writes nothing, and an edit undone by its inverse restores the
// page byte for byte. The negative space covers code that is not one expression, stale indices, mixed lists and
// top-level code, which must stay code.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const { planManagerEdit } = load('shared/engine/frontmatterManager/managerEdit.ts');
const { readInventory } = load('shared/engine/frontmatterManager/readInventory.ts');
const { readRecords, recordsEdited, cellText, cellCode, newRowText, movedOrder, cellOf } = load('shared/engine/frontmatterManager/recordsModel.ts');
const { scopeNamesFor, fittingNames } = load('src/features/props/frontmatter/recordScope.ts');

const FEATURES = `---
import featureFocus from "@/assets/icons/focus.svg";
import featureGlobal from "@/assets/icons/global.svg";
import Heading from "@/components/Heading.astro";

const lorem = "Lorem ipsum dolor sit amet";
// The features grid.
const features = [
  {
    heading: "User focused",
    icon: featureFocus,
    text: lorem.replace("dolor sit", "<strong>dolor sit</strong>"),
  },
  { heading: "Global", icon: featureGlobal, text: lorem }, // Second.
  { heading: "Global", icon: featureGlobal, text: lorem },
  { heading: "User focused", icon: featureFocus, text: lorem },
];
const later = "after";
---
<Heading text={lorem} />
{features.map((feature) => <p>{feature.heading}</p>)}
`;

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

function variableOf(source, name) {
  const inventory = readInventory(fileOf(source));
  const variable = inventory.variables.find((candidate) => candidate.name === name);
  assert.ok(variable, `${name} is a variable`);
  return { inventory, variable };
}

function recordsOf(source, name = 'features') {
  const { variable } = variableOf(source, name);
  assert.equal(variable.value.kind, 'data', `${name} reads as data`);
  const read = readRecords(variable.value.value);
  assert.equal(read.ok, true, `${name} reads as records`);
  const records = read.value;
  const place = { text: source.slice(records.list.span.from, records.list.span.to), from: records.list.span.from };
  return { records, place };
}

// The page after `edit`, through the records model and the manager's one entry, as the panel writes it.
function recordEdited(source, edit, name = 'features') {
  const { records, place } = recordsOf(source, name);
  const text = recordsEdited(records, place, edit);
  assert.equal(text.ok, true, JSON.stringify(text.error));
  const result = planManagerEdit(fileOf(source), { kind: 'value', name, text: text.value });
  assert.equal(result.ok, true, JSON.stringify(result.problem));
  assert.equal(parsePage(result.text, { locs: true }).editable, true, 'The result is still a page');
  return result.text;
}

const cellCodeOf = (input, quote = '"') => {
  const text = cellText(input, quote);
  assert.equal(text.ok, true, JSON.stringify(text.error));
  return text.value;
};

test('a list of records with names and code in its fields reads as rows of typed cells', () => {
  const { records } = recordsOf(FEATURES);
  assert.equal(records.rows.length, 4);
  assert.deepEqual(
    records.columns.map((column) => [column.key, column.kind, column.reference]),
    [
      ['heading', 'text', undefined],
      ['icon', 'reference', 'featureFocus'],
      ['text', 'reference', 'lorem'],
    ],
  );
  const first = records.rows[0];
  assert.deepEqual(cellOf(first, 'icon').value.name, 'featureFocus');
  assert.equal(cellOf(first, 'text').value.kind, 'expression');
  assert.equal(cellOf(first, 'text').value.text, 'lorem.replace("dolor sit", "<strong>dolor sit</strong>")');
  assert.equal(cellOf(records.rows[1], 'text').value.kind, 'reference');
  assert.equal(records.quote, '"');
});

test('without an edit, nothing is written: source → model → source is unchanged', () => {
  const { records, place } = recordsOf(FEATURES);
  const same = recordsEdited(records, place, { kind: 'cell', row: 0, key: 'text', text: 'lorem.replace("dolor sit", "<strong>dolor sit</strong>")' });
  assert.deepEqual(same, { ok: false, error: { code: 'no-change' } });
  assert.deepEqual(recordsEdited(records, place, { kind: 'move', source: 1, gap: 1 }), { ok: false, error: { code: 'no-change' } });
  assert.deepEqual(recordsEdited(records, place, { kind: 'move', source: 1, gap: 2 }), { ok: false, error: { code: 'no-change' } });
  const unchanged = planManagerEdit(fileOf(FEATURES), { kind: 'value', name: 'features', text: place.text });
  assert.deepEqual(unchanged, { ok: false, problem: { code: 'no-change' } });
});

test('editing one cell writes only that cell, in the quote it was written with', () => {
  const heading = recordEdited(FEATURES, { kind: 'cell', row: 1, key: 'heading', text: cellCodeOf({ kind: 'text', value: 'Worldwide' }) });
  assert.equal(
    heading,
    FEATURES.replace(
      '{ heading: "Global", icon: featureGlobal, text: lorem }, // Second.',
      '{ heading: "Worldwide", icon: featureGlobal, text: lorem }, // Second.',
    ),
  );
  const icon = recordEdited(FEATURES, { kind: 'cell', row: 3, key: 'icon', text: cellCodeOf({ kind: 'reference', name: 'featureGlobal' }) });
  assert.equal(
    icon,
    FEATURES.replace('{ heading: "User focused", icon: featureFocus, text: lorem }', '{ heading: "User focused", icon: featureGlobal, text: lorem }'),
  );
  const code = recordEdited(FEATURES, { kind: 'cell', row: 0, key: 'text', text: cellCodeOf({ kind: 'code', text: '  lorem.toUpperCase() ' }) });
  assert.equal(code, FEATURES.replace('lorem.replace("dolor sit", "<strong>dolor sit</strong>")', 'lorem.toUpperCase()'));
  // Code that reads as a literal is a literal again: the cell becomes words.
  const words = recordEdited(FEATURES, { kind: 'cell', row: 0, key: 'text', text: cellCodeOf({ kind: 'text', value: "It's" }) });
  assert.ok(words.includes(`    text: "It's",\n`));
});

test('an edit undone by its inverse restores the page byte for byte', () => {
  const edited = recordEdited(FEATURES, { kind: 'cell', row: 2, key: 'icon', text: 'featureFocus' });
  assert.equal(recordEdited(edited, { kind: 'cell', row: 2, key: 'icon', text: 'featureGlobal' }), FEATURES);
  const moved = recordEdited(FEATURES, { kind: 'move', source: 0, gap: 4 });
  assert.equal(recordEdited(moved, { kind: 'move', source: 3, gap: 0 }), FEATURES);
});

// As every list the planner moves (valueEdit.ts movedItems), each slot takes the text of the row now in it and the
// separators, with a comment after a row's comma, stay where they are written.
test('a row moves by its whole text; separators, comments and the other rows keep their bytes', () => {
  const moved = recordEdited(FEATURES, { kind: 'move', source: 3, gap: 0 });
  assert.ok(
    moved.includes(`const features = [
  { heading: "User focused", icon: featureFocus, text: lorem },
  {
    heading: "User focused",
    icon: featureFocus,
    text: lorem.replace("dolor sit", "<strong>dolor sit</strong>"),
  }, // Second.
  { heading: "Global", icon: featureGlobal, text: lorem },
  { heading: "Global", icon: featureGlobal, text: lorem },
];`),
    moved,
  );
  assert.deepEqual(movedOrder(4, 3, 0), [3, 0, 1, 2]);
  assert.deepEqual(movedOrder(4, 0, 4), [1, 2, 3, 0]);
  assert.deepEqual(movedOrder(4, 1, 3), [0, 2, 1, 3]);
});

test('a row is removed with its separator, and the list keeps its layout', () => {
  const removed = recordEdited(FEATURES, { kind: 'remove', row: 0 });
  assert.ok(removed.includes('const features = [\n  { heading: "Global", icon: featureGlobal, text: lorem }, // Second.\n'), removed);
  const last = recordEdited(FEATURES, { kind: 'remove', row: 3 });
  assert.ok(last.includes('  { heading: "Global", icon: featureGlobal, text: lorem },\n];'), last);
});

test('a new row takes its shape and defaults from the other rows, on a line of its own', () => {
  const { records } = recordsOf(FEATURES);
  assert.equal(newRowText(records), '{ heading: "", icon: featureFocus, text: lorem }');
  const added = recordEdited(FEATURES, { kind: 'add' });
  assert.ok(added.includes('  { heading: "User focused", icon: featureFocus, text: lorem },\n  { heading: "", icon: featureFocus, text: lorem },\n];'), added);
  // A list written on one line without a trailing comma stays on one line.
  const inline = "---\nconst links = [{ label: 'Home', href: '/', count: 2, open: true }];\n---\n<p/>\n";
  const { records: one } = recordsOf(inline, 'links');
  assert.equal(newRowText(one), "{ label: '', href: '', count: 0, open: false }");
  const appended = recordEdited(inline, { kind: 'add' }, 'links');
  assert.ok(appended.includes("const links = [{ label: 'Home', href: '/', count: 2, open: true }, { label: '', href: '', count: 0, open: false }];"), appended);
});

test('a row without a key gains it when its cell is set; the other rows are untouched', () => {
  const source = '---\nconst cards = [\n  { title: "A", size: 1 },\n  { title: "B" },\n];\n---\n<p/>\n';
  const { records } = recordsOf(source, 'cards');
  assert.deepEqual(
    records.columns.map((column) => column.key),
    ['title', 'size'],
  );
  assert.equal(cellOf(records.rows[1], 'size'), undefined);
  const set = recordEdited(source, { kind: 'cell', row: 1, key: 'size', text: '3' }, 'cards');
  assert.ok(set.includes('  { title: "A", size: 1 },\n'), set);
  assert.ok(/\{ title: "B",\s*size: 3\s*\}/.test(set), set);
});

test('code that is not one expression is refused before anything is written', () => {
  assert.deepEqual(cellCode('   '), { ok: false, error: { code: 'empty-code' } });
  assert.deepEqual(cellCode('a, b'), { ok: false, error: { code: 'invalid-code' } });
  assert.deepEqual(cellCode('lorem.replace('), { ok: false, error: { code: 'invalid-code' } });
  assert.deepEqual(cellCode('x; y'), { ok: false, error: { code: 'invalid-code' } });
  assert.deepEqual(cellCode('{ a: 1 '), { ok: false, error: { code: 'invalid-code' } });
  assert.deepEqual(cellCode(' `Hi ${name}` '), { ok: true, value: '`Hi ${name}`' });
  assert.deepEqual(cellText({ kind: 'reference', name: '1bad' }, '"'), { ok: false, error: { code: 'invalid-name' } });
  assert.deepEqual(cellText({ kind: 'number', value: Number.NaN }, '"'), { ok: false, error: { code: 'not-a-number' } });
  assert.deepEqual(cellText({ kind: 'text', value: 'a"b' }, '"'), { ok: true, value: '"a\\"b"' });
});

test('an edit against a list that changed, or a row that is gone, is refused', () => {
  const { records, place } = recordsOf(FEATURES);
  assert.deepEqual(recordsEdited(records, place, { kind: 'remove', row: 9 }), { ok: false, error: { code: 'no-row' } });
  assert.deepEqual(recordsEdited(records, place, { kind: 'cell', row: -1, key: 'icon', text: 'x' }), { ok: false, error: { code: 'no-row' } });
  assert.deepEqual(recordsEdited(records, place, { kind: 'move', source: 0, gap: 5 }), { ok: false, error: { code: 'no-row' } });
  assert.deepEqual(recordsEdited(records, { text: `${place.text} `, from: place.from }, { kind: 'add' }), { ok: false, error: { code: 'stale' } });
});

test('only a list of records takes code cells; every other value keeps the reason it is code', () => {
  const source = [
    '---',
    'const a = 1;',
    'const top = a;',
    'const names = [a, "b"];',
    'const mixed = [{ v: a }, "b"];',
    'const card = { v: a };',
    'const spread = [{ v: 1 }, ...other];',
    'const short = [{ a }];',
    'const nested = [[{ v: a }]];',
    'const deep = [{ link: { href: a, label: "x" } }];',
    '---',
    '<p/>',
    '',
  ].join('\n');
  const byName = new Map(readInventory(fileOf(source)).variables.map((variable) => [variable.name, variable.value]));
  assert.deepEqual(byName.get('top'), { kind: 'code', reason: 'expression' });
  assert.deepEqual(byName.get('names'), { kind: 'code', reason: 'expression' });
  assert.deepEqual(byName.get('mixed'), { kind: 'code', reason: 'expression' });
  assert.deepEqual(byName.get('card'), { kind: 'code', reason: 'expression' });
  assert.deepEqual(byName.get('spread'), { kind: 'code', reason: 'spread' });
  assert.deepEqual(byName.get('short'), { kind: 'code', reason: 'expression' });
  assert.deepEqual(byName.get('nested'), { kind: 'code', reason: 'expression' });
  // A literal nested in a record's field reads names inside it too; the editor shows that field as its code.
  const deep = byName.get('deep');
  assert.equal(deep.kind, 'data');
  const link = deep.value.items[0].fields[0].value;
  assert.equal(link.kind, 'object');
  assert.deepEqual(
    link.fields.map((field) => field.value.kind),
    ['reference', 'string'],
  );
});

test('the names a cell may read: imports, and variables declared before the list, sorted into families', () => {
  const { inventory } = variableOf(FEATURES, 'features');
  const names = scopeNamesFor(inventory, 'features');
  assert.deepEqual(
    names.map((entry) => [entry.name, entry.family]),
    [
      ['featureFocus', 'image'],
      ['featureGlobal', 'image'],
      ['Heading', 'component'],
      ['lorem', 'variable'],
    ],
  );
  assert.equal(names.find((entry) => entry.name === 'lorem').preview, 'Lorem ipsum dolor sit amet');
  assert.deepEqual(
    fittingNames(names, 'featureFocus').map((entry) => entry.name),
    ['featureFocus', 'featureGlobal'],
  );
  assert.deepEqual(
    fittingNames(names, 'lorem').map((entry) => entry.name),
    ['lorem'],
  );
  assert.equal(fittingNames(names, undefined).length, 4);
  assert.equal(fittingNames(names, 'window').length, 4);
});
