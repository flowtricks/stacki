// Goal: a frontmatter list of records (`const features = [{ heading, icon, text }, …]`) whose fields read imports and
// hold code is data, edited by the props panel's list editor (ListField.tsx), never one code chip; and every edit that
// editor makes (one field, a row moved, removed or added) changes only the bytes it should, keeping the fields it
// cannot model (`lorem.replace(…)`) exactly as written. Every other value keeps its "set in code" reason.
//
// Method: real pages go through main's parser with source ranges and readInventory, as the panel reads them. An edit is
// made the way ListField makes it: the value read into items (arrayValue.ts arrayItems, bindable), changed, and written
// back whole (arrayText); planManagerEdit, the one entry the panel uses, writes it as the smallest change of the file.
// Results are compared byte for byte with the page they should be and parsed again. Round trips prove source → items
// → source is unchanged: no edit writes nothing, and an edit undone by its inverse restores the page byte for byte.
// The negative space covers mixed lists, spreads, shorthands and top-level code, which must stay code.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const { planManagerEdit } = load('shared/engine/frontmatterManager/managerEdit.ts');
const { readInventory } = load('shared/engine/frontmatterManager/readInventory.ts');
const { arrayItems, arrayText, blankLike, itemLabel, moveItem } = load('src/features/props/arrayValue.ts');

const FEATURES = `---
import featureFocus from "@/assets/icons/focus.svg";
import featureGlobal from "@/assets/icons/global.svg";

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
{features.map((feature) => <p>{feature.heading}</p>)}
`;

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

function variableOf(source, name) {
  const variable = readInventory(fileOf(source)).variables.find((candidate) => candidate.name === name);
  assert.ok(variable, `${name} is a variable`);
  return variable;
}

// The value as the file writes it, and its items as the list editor reads them.
function itemsOf(source, name = 'features') {
  const variable = variableOf(source, name);
  assert.equal(variable.value.kind, 'data', `${name} reads as data, not code`);
  const span = variable.value.value.span;
  const text = source.slice(span.from, span.to);
  const items = arrayItems(text, 0, 'bindable');
  assert.ok(items, `${name} reads as list items`);
  return items;
}

// The page after the list editor writes `items` whole, through the manager's one entry.
function written(source, items, name = 'features') {
  const result = planManagerEdit(fileOf(source), { kind: 'value', name, text: arrayText(items) });
  assert.equal(result.ok, true, JSON.stringify(result.problem));
  assert.equal(parsePage(result.text, { locs: true }).editable, true, 'The result is still a page');
  return result.text;
}

const withField = (items, row, key, change) =>
  items.map((item, at) => (at === row ? { ...item, fields: item.fields.map((field) => (field.key === key ? { ...field, ...change } : field)) } : item));

test('a list of records with names and code in its fields is data, read as items the list editor draws', () => {
  const items = itemsOf(FEATURES);
  assert.equal(items.length, 4);
  assert.deepEqual(
    items[0].fields.map((field) => [field.key, field.text, field.quote]),
    [
      ['heading', 'User focused', '"'],
      ['icon', 'featureFocus', undefined],
      ['text', 'lorem.replace("dolor sit", "<strong>dolor sit</strong>")', undefined],
    ],
  );
  // A row is called by its words, never by the code beside them.
  assert.deepEqual(
    items.map((item) => itemLabel(item)),
    ['User focused', 'Global', 'Global', 'User focused'],
  );
  assert.equal(itemLabel({ fields: [{ key: 'text', text: 'lorem', quote: undefined }] }), 'lorem', 'code is a name of last resort');
});

test('without an edit, nothing is written: source → items → source is unchanged', () => {
  const unchanged = planManagerEdit(fileOf(FEATURES), { kind: 'value', name: 'features', text: arrayText(itemsOf(FEATURES)) });
  assert.deepEqual(unchanged, { ok: false, problem: { code: 'no-change' } });
});

test('editing one field writes only that field; the code fields stay exactly as written', () => {
  const heading = written(FEATURES, withField(itemsOf(FEATURES), 1, 'heading', { text: 'Worldwide' }));
  assert.equal(
    heading,
    FEATURES.replace(
      '{ heading: "Global", icon: featureGlobal, text: lorem }, // Second.',
      '{ heading: "Worldwide", icon: featureGlobal, text: lorem }, // Second.',
    ),
  );
  const icon = written(FEATURES, withField(itemsOf(FEATURES), 3, 'icon', { text: 'featureGlobal' }));
  assert.equal(
    icon,
    FEATURES.replace('{ heading: "User focused", icon: featureFocus, text: lorem }', '{ heading: "User focused", icon: featureGlobal, text: lorem }'),
  );
  const code = written(FEATURES, withField(itemsOf(FEATURES), 0, 'text', { text: 'lorem.toUpperCase()' }));
  assert.equal(code, FEATURES.replace('lorem.replace("dolor sit", "<strong>dolor sit</strong>")', 'lorem.toUpperCase()'));
  // A variable chip replaced by words: written as a quoted string.
  const words = written(FEATURES, withField(itemsOf(FEATURES), 2, 'text', { text: "It's", quote: '"' }));
  assert.ok(words.includes(`{ heading: "Global", icon: featureGlobal, text: "It's" },\n  { heading: "User focused"`), words);
});

test('an edit undone by its inverse restores the page byte for byte', () => {
  const edited = written(FEATURES, withField(itemsOf(FEATURES), 2, 'icon', { text: 'featureFocus' }));
  assert.equal(written(edited, withField(itemsOf(edited), 2, 'icon', { text: 'featureGlobal' })), FEATURES);
  const moved = written(FEATURES, moveItem(itemsOf(FEATURES), 0, 4));
  assert.equal(written(moved, moveItem(itemsOf(moved), 3, 0)), FEATURES);
});

test('a row is removed, and one added is shaped like the others', () => {
  const removed = written(FEATURES, itemsOf(FEATURES).slice(1));
  assert.ok(!removed.includes('lorem.replace'), 'the row and its code are gone together');
  assert.ok(removed.includes('{ heading: "Global", icon: featureGlobal, text: lorem }, // Second.'), removed);
  const items = itemsOf(FEATURES);
  const blank = blankLike(items);
  assert.deepEqual(
    blank.fields.map((field) => field.key),
    ['heading', 'icon', 'text'],
  );
  const added = written(FEATURES, [...items, blank]);
  assert.equal(itemsOf(added).length, 5);
  assert.ok(added.includes('lorem.replace("dolor sit", "<strong>dolor sit</strong>")'), 'the other rows keep their code');
});

test('only a list of records takes code fields; every other value keeps the reason it is code', () => {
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
});
