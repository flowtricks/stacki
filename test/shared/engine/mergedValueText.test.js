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

test('a list longer or deeper than the manager reads as data keeps its lines too', () => {
  const long = Array.from({ length: 600 }, (_, at) => at);
  const lines = (values) => `[\n  // Every number.\n  ${values.join(',\n  ')},\n]`;
  assert.equal(mergedValueText(lines(long), `[${[...long, 600].join(', ')}]`), lines([...long, 600]));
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

test('a comment stays with the item or the field it is about', () => {
  const list = '[\n  // About a.\n  a, // After a.\n  // About b.\n  b,\n  c, // After c.\n  // d,\n]';
  assert.equal(mergedValueText(list, '[b, c]'), '[\n  // About b.\n  b,\n  c, // After c.\n  // d,\n]');
  assert.equal(mergedValueText(list, '[a, b]'), '[\n  // About a.\n  a, // After a.\n  // About b.\n  b,\n  // d,\n]');
  assert.equal(mergedValueText(list, '[a, b, c, e]'), list.replace('// After c.', '// After c.\n  e,'));
  assert.equal(mergedValueText('[\n  a, // After a.\n  b // After b.\n]', '[a]'), '[\n  a // After a.\n]');
  assert.equal(mergedValueText('[\n  a // After a.\n]', '[a, b]'), '[\n  a, // After a.\n  b\n]');
  assert.equal(mergedValueText('[a, /* about b */ b]', '[a]'), '[a]');
  assert.equal(mergedValueText('[a, /* about b */ b]', '[b]'), '[/* about b */ b]');
  assert.equal(mergedValueText('[\n  // None yet.\n]', '[a]'), '[\n  a\n  // None yet.\n]');
  const picture = '{\n  // The oak.\n  src: tree, // Imported.\n  /* Read aloud. */\n  alt: "Oak",\n}';
  assert.equal(mergedValueText(picture, '{ src: tree, alt: "Oak", width: 2 }'), picture.replace('"Oak",', '"Oak",\n  width: 2,'));
  assert.equal(mergedValueText(picture, '{ alt: "Ash" }'), '{\n  /* Read aloud. */\n  alt: "Ash",\n}');
  assert.equal(mergedValueText('{ a: /* one */ 1, b: 2 }', '{ a: 3, b: 2 }'), '{ a: /* one */ 3, b: 2 }');
});

test('a comment around the value, and a comma inside a word or a comment, are no surprise', () => {
  assert.equal(mergedValueText('/* The team. */ [1]', '[2]'), '/* The team. */ [2]');
  assert.equal(mergedValueText('[1] // The team.', '[2]'), '[2] // The team.');
  assert.equal(mergedValueText('["a//b,"]', '["a//b,", "c"]'), '["a//b,", "c"]');
  assert.equal(mergedValueText('[a /* x, y */,]', '[a, b]'), '[a /* x, y */, b,]');
});

test('a template literal in a file with Windows line breaks gains no escaped ones', () => {
  assert.equal(mergedValueText('[`one\r\ntwo`]', '[`one\r\nthree`]'), '[`one\nthree`]');
});

// Values built at random from everything a person can write in a tag, each edited at random, so no combination makes
// the panel throw. A fixed seed: a failure names the pair and comes back on every run.
const SEED = 7;
const PAIRS = 6_000;
// Deeper than the manager's own section reads (valueDepthMax).
const LIMITS = { depthMax: 9 };

function randomSource() {
  let state = SEED;
  const random = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  const below = (count) => Math.floor(random() * count);
  const pick = (choices) => choices[below(choices.length)];
  // prettier-ignore
  const scalars = ['1', '1.', '-2', '- 3', '0x1f', '1_000', '5n', 'true', 'null', 'undefined', 'tree', 'pick(a, b)', 'x => x', 'a ? b : c', '"s"', "'q\\'s'",
    '`t`', '`t ${x, 1} `', '"a//b,"', '"/* no */"', '"\\u00e9"', '`l1\nl2`', '[...xs, a]', '{ ...x, a: 1 }', '[1] as const', '(1, 2)', '{ a }', '{ a() {} }', '/,\\]/g', '1 +', '-'];
  const keys = ['a', 'b', 'c', '"d-e"', "'f'", '1', 'a', '[k]', '"a"', '"\\u0061z"'];
  let comments = 0;
  const comment = (lineBreak) => {
    if (random() < 0.8) {
      return '';
    }
    comments += 1;
    return pick([`/* c${comments}, x */`, `// c${comments}, it's${lineBreak}`, `${lineBreak}// c${comments} [,${lineBreak}`]);
  };
  const value = (depth, lineBreak) => {
    assert.ok(depth <= LIMITS.depthMax, 'the values nest within their bound');
    const roll = random();
    if (depth === 0 || roll < 0.5) {
      return pick(scalars);
    }
    const list = roll < 0.78;
    const lines = random() < 0.5;
    const count = below(5);
    let text = list ? '[' : '{';
    for (let index = 0; index < count; index++) {
      const key = list ? '' : `${pick(keys)}${comment(lineBreak)}:${comment(lineBreak)} `;
      const comma = index < count - 1 || random() < 0.4 ? `,${comment(lineBreak)}` : '';
      text += `${lines ? `${lineBreak}  ` : ' '}${comment(lineBreak)}${key}${value(depth - 1, lineBreak)}${comment(lineBreak)}${comma}`;
    }
    return `${text}${comment(lineBreak)}${lines ? lineBreak : ''}${list ? ']' : '}'}`;
  };
  const edit = (text) => {
    const changed = text.replace(/\d+|"s"|tree|true/g, (match) => (random() < 0.3 ? pick(scalars) : match));
    const added = random() < 0.3 ? changed.replace(/,([^,]*)$/, (_, rest) => `,${pick(scalars)},${rest}`) : changed;
    return random() < 0.2 ? added.replace(/([^,[]*),/, '') : added;
  };
  return { random, below, pick, comment, value, edit };
}

test('no pair of values makes the merge throw, and a value merged into itself is untouched', () => {
  const { random, pick, comment, value, edit } = randomSource();
  for (let pair = 0; pair < PAIRS; pair++) {
    const lineBreak = pick(['\n', '\r\n']);
    const depth = pick([1, 2, 3, LIMITS.depthMax]);
    const old = `${comment(lineBreak)}${value(depth, lineBreak)}${comment(lineBreak)}`;
    const next = random() < 0.3 ? value(depth, '\n') : edit(old);
    assert.doesNotThrow(() => mergedValueText(old, next), JSON.stringify([old, next]));
    assert.equal(mergedValueText(old, old), old);
  }
});

test('adding or removing entries at random keeps every comment of the ones that stay', () => {
  const { random, below, pick } = randomSource();
  for (let round = 0; round < 2_000; round++) {
    const lineBreak = pick(['\n', '\r\n']);
    const list = random() < 0.5;
    const count = 1 + below(5);
    const entries = Array.from({ length: count }, (_, index) => (list ? `item${index}` : `item${index}: ${index}`));
    // Each entry on its line, with a comment above it, one after it, or both.
    const above = entries.map(() => random() < 0.5);
    const after = entries.map(() => random() < 0.5);
    const lines = entries.map((entry, index) => {
      const comma = index < count - 1 || round % 2 === 0 ? ',' : '';
      return `${above[index] ? `  // Above ${index}, it's.${lineBreak}` : ''}  ${entry}${comma}${after[index] ? ` // After ${index}, it's.` : ''}`;
    });
    const [open, close] = list ? ['[', ']'] : ['{', '}'];
    const old = `${open} // Opening.${lineBreak}${lines.join(lineBreak)}${lineBreak}  // Closing.${lineBreak}${close}`;
    const kept = entries.map(() => random() < 0.7);
    const next = entries.filter((_, index) => kept[index]);
    if (random() < 0.5) {
      next.splice(below(next.length + 1), 0, list ? 'added' : 'added: 1');
    }
    const text = mergedValueText(old, `${open}${next.join(', ')}${close}`);
    const context = JSON.stringify([old, next, text]);
    assert.ok(text.includes('// Opening.') && text.includes('// Closing.'), context);
    // As many entries out as in is read as each changed in place, where every comment stays.
    const sameCount = next.length === count;
    for (const index of entries.keys()) {
      assert.equal(text.includes(`// Above ${index}, `), above[index] && (kept[index] || (list && sameCount)), context);
      assert.equal(text.includes(`// After ${index}, `), after[index] && (kept[index] || (list && sameCount)), context);
    }
  }
});

test('an item is read without the comments around it, and its words without their escapes', () => {
  const unchanged = [
    '[\n  tree,\n  logs // last, not least\n]',
    '["a", "b" /* it\'s b */]',
    "[tree, // it's, one\n  logs, // it's\n  oak]",
    '[\n  // one, two\n  a\n]',
    '[{ a: 1 /* one, two */, b: /* the oak */ "x" // it\'s\n }]',
    '[a /* plus */ + 1, b.replace(/\\/\\//g, "")]',
    '["a\\tb", "\\u00e9", "one\\r\\ntwo", "a\\\\nb"]',
    '[`costs \\${price}`]',
  ];
  for (const value of unchanged) {
    assert.equal(
      edited(value, (items) => [...items]),
      value,
    );
  }
  assert.deepEqual(itemsOf('["a\\tb", "a\\\\nb"]'), [
    { text: 'a\tb', quote: '"' },
    { text: 'a\\nb', quote: '"' },
  ]);
  // Words typed in backticks stay words, and an escape no reader knows stays code.
  assert.equal(arrayText([{ text: 'costs ${price}', quote: '`' }]), '[`costs \\${price}`]');
  assert.equal(arrayItems('["\\1"]'), undefined);
});
