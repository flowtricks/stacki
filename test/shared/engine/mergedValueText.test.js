// Goal: a list or an object a tag's attribute holds keeps its lines, quotes and comments when the props panel edits it.
// The panel's editors hand back the whole value on one line; mergedValueText writes it as the smallest edit of the
// value as written, whatever its items are (records, words, bare names, calls, spreads inside a field).
//
// Method: an edit is made the way ListField makes it: the value read into items (arrayItems, bindable), changed, and
// written back whole (arrayText). Results are compared byte for byte with the value they should be. The negative space
// covers values with nothing to merge into (unset, half typed, a spread, a name), which are written as the new code.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');

const { mergedValueText } = load('shared/engine/frontmatterManager/valueEdit.ts');
const { arrayItems, arrayText, moveItem } = load('src/features/props/arrayValue.ts');

const FIRST = `{
          title: "Selecting",
          text:
            "Long words on a line of their own.",
          image: tree,
        }`;
const SECOND = `{
          title: "Drying",
          text: 'Single quotes',
          image: logs,
        }`;
const STAGES = `[
        ${FIRST},
        // The second stage.
        ${SECOND},
      ]`;

const itemsOf = (value) => {
  const items = arrayItems(value, 0, 'bindable');
  assert.ok(items, 'the value reads as list items');
  return items;
};
const edited = (value, change) => mergedValueText(value, arrayText(change(itemsOf(value))));
const withField = (key, change) => (items) =>
  items.map((item, at) => (at === 0 ? { fields: item.fields.map((field) => (field.key === key ? { ...field, ...change } : field)) } : item));

test('a list handed back unchanged is the value as written', () => {
  assert.equal(
    edited(STAGES, (items) => items),
    STAGES,
  );
});

test('editing one field changes that field only', () => {
  assert.equal(edited(STAGES, withField('title', { text: 'Choosing' })), STAGES.replace('"Selecting"', '"Choosing"'));
  assert.equal(edited(STAGES, withField('image', { text: 'oak' })), STAGES.replace('image: tree', 'image: oak'));
});

test('a moved or removed item leaves the others as written', () => {
  assert.equal(
    edited(STAGES, (items) => moveItem(items, 0, 2)),
    `[\n        ${SECOND},\n        // The second stage.\n        ${FIRST},\n      ]`,
  );
  assert.equal(
    edited(STAGES, (items) => items.slice(0, 1)),
    `[\n        ${FIRST},\n      ]`,
  );
});

test('an added item is laid out as the ones beside it, and removing it restores the value', () => {
  const added = edited(STAGES, (items) => [
    ...items,
    {
      fields: [
        { key: 'title', text: 'Carving', quote: '"' },
        { key: 'image', text: 'carved', quote: undefined },
      ],
    },
  ]);
  const item = '{\n          title: "Carving",\n          image: carved,\n        }';
  assert.equal(added, STAGES.replace(/\n {6}\]$/, `\n        ${item},\n      ]`));
  assert.equal(
    edited(added, (items) => items.slice(0, 2)),
    STAGES,
  );
  // Beside items on one line, one line; Windows line breaks stay Windows line breaks.
  assert.equal(mergedValueText('[\n  { a: 1 },\n]', '[{ a: 1 }, { a: 2 }]'), '[\n  { a: 1 },\n  { a: 2 },\n]');
  assert.equal(mergedValueText('[\r\n  {\r\n    a: 1\r\n  }\r\n]', '[{ a: 1 }, { a: 2 }]'), '[\r\n  {\r\n    a: 1\r\n  },\r\n  {\r\n    a: 2\r\n  }\r\n]');
});

test('an object given or losing a field stays one field per line', () => {
  const picture = '{\n        src: tree,\n        "data-id":\n          "a",\n      }';
  assert.equal(
    mergedValueText(picture, '{ src: tree, "data-id": "a", alt: "Trees" }'),
    '{\n        src: tree,\n        "data-id": "a",\n        alt: "Trees",\n      }',
  );
  assert.equal(mergedValueText(picture, '{ src: tree }'), '{\n        src: tree,\n      }');
  assert.equal(mergedValueText(picture, '{}'), '{}');
  assert.equal(mergedValueText('{ a: 1 }', '{ a: 1, b: 2 }'), '{ a: 1, b: 2 }');
});

test('a list of names, calls and words keeps its lines too', () => {
  const images = '[\n  tree, // The oak.\n  pick(logs),\n  "/a.png",\n]';
  assert.equal(
    edited(images, (items) => items),
    images,
  );
  assert.equal(
    edited(images, (items) => [...items, { text: 'carved', quote: undefined }]),
    images.replace('"/a.png",', '"/a.png",\n  carved,'),
  );
  assert.equal(
    edited(images, (items) => items.map((item, at) => (at === 0 ? { text: 'oak', quote: undefined } : item))),
    images.replace('tree', 'oak'),
  );
});

test('a number is written as it is typed, so a decimal can be typed', () => {
  assert.equal(mergedValueText('{\n  a: 1,\n}', '{ a: 1. }'), '{\n  a: 1.,\n}');
  assert.equal(mergedValueText('{\n  a: 1.,\n}', '{ a: 1.0 }'), '{\n  a: 1.0,\n}');
});

test('a list longer or deeper than the manager reads as data is still written whole', () => {
  const long = Array.from({ length: 600 }, (_, at) => at);
  const next = `[${[...long, 600].join(', ')}]`;
  assert.equal(mergedValueText(`[\n  ${long.join(',\n  ')},\n]`, next), next);
  const deep = '[\n  { a: [{ b: [{ c: [1] }] }] },\n  { a: 1 },\n]';
  assert.equal(mergedValueText(deep, '[{ a: [{ b: [{ c: [1] }] }] }, { a: 2 }]'), deep.replace('{ a: 1 }', '{ a: 2 }'));
});

test('with nothing to merge into, the new value is written as it is', () => {
  for (const old of ['', 'stages', '[...stages, a]', '[a, ', '{ a: }', 'a; b']) {
    assert.equal(mergedValueText(old, '[{ a: 1 }]'), '[{ a: 1 }]', old);
  }
  for (const next of ['{ a:  }', '[a, ', '{ a: - }']) {
    assert.equal(mergedValueText('{\n  a: 1,\n}', next), next, next);
  }
});
