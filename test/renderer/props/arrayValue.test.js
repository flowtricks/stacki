// An array a list can edit, and one it cannot.
//
//   node test/renderer/props/arrayValue.test.js
//
// A prop that takes a list of words is edited as a list of rows. That only
// works while every item is a value a row can SHOW — a word or a number.
// `[...defaults, other]`, `[{ value, label }]`, a name standing for a list
// somewhere else: those are programs, and a row that pretended otherwise would
// lose what it could not draw. So the reader answers with items or with undefined,
// and undefined is the field's cue to stay in the code editor.
//
// The writer's job is smaller and just as easy to get wrong: put back what the
// file had. A project that writes single quotes should not find double ones the
// first time somebody drags a row.

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { repoPath } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

(async () => {
  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const out = path.join(buildDirectory, 'array-value.bundle.mjs');
  await esbuild.build({
    entryPoints: [repoPath('src/features/props/arrayValue.ts')],
    outfile: out,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const { arrayItems, arrayText, blankLike, itemLabel, moveItem } = await import(`${pathToFileURL(out).href}?v=${Date.now()}`);

  const texts = (source) => (arrayItems(source) || []).map((i) => i.text);

  // --- what a list can show ------------------------------------------------------
  check('a list of words', texts('["Designer", "Developer"]').join() === 'Designer,Developer');
  check('written with single quotes', texts("['a', 'b']").join() === 'a,b');
  check('numbers', texts('[1, 2.5, -3]').join() === '1,2.5,-3');
  check('one item', texts('["only"]').join() === 'only');
  check('an empty list is a list, not a refusal', Array.isArray(arrayItems('[]')) && arrayItems('[]').length === 0, JSON.stringify(arrayItems('[]')));
  check('laid out across lines', texts('[\n  "a",\n  "b",\n]').join() === 'a,b');
  check('with a trailing comma', texts('["a", "b",]').join() === 'a,b');
  check('a comma inside an item is part of it', texts('["Smith, Jane", "b"]').join() === 'Smith, Jane,b');
  check('and an escaped quote', texts('["say \\"hi\\"", "b"]').join() === 'say "hi",b');
  check('a backtick with nothing in it is a word', texts('[`a`, `b`]').join() === 'a,b');

  // --- and what it cannot ----------------------------------------------------------
  const refuses = (source, why) => check(`refuses ${why}`, arrayItems(source) === undefined, JSON.stringify(arrayItems(source)));
  refuses('jobs', 'a name standing for a list');
  refuses('[...defaults, "other"]', 'a spread');
  refuses('[{ value, label }]', 'an object that names things instead of saying them');
  refuses('[{ value: { deep: 1, ...more } }]', 'an object inside an object that is a program');
  const deep = `[{ a: ${'{ b: '.repeat(12)}1${' }'.repeat(12)} }]`;
  check('an object nested many levels deep is still a group, kept as written', arrayText(arrayItems(deep)) === deep);
  check('an object inside an object is a nested group, kept as written', arrayText(arrayItems('[{ value: { deep: 1 } }]')) === '[{ value: { deep: 1 } }]');
  refuses('["a", other]', 'an item that is a name');
  refuses('[items.map((i) => i.name)]', 'a call');
  refuses('[`${prefix} one`]', 'a template with a hole in it');
  refuses('[["a"], ["b"]]', 'a list of lists');
  refuses('["a", , "b"]', 'a hole');
  refuses('["a"', 'an unclosed array');
  refuses('', 'nothing at all');
  refuses('"a"', 'a value that is not an array');

  // --- an item with more than one thing in it ---------------------------------------
  //
  // `{ value: "us", label: "United States" }` is a row with two fields, which is
  // what the popup is for.
  {
    const items = arrayItems('[{ value: "us", label: "United States" }, { value: "ca", label: "Canada" }]');
    check('an object per item is a list of rows', items?.length === 2, JSON.stringify(items));
    check(
      'with its fields, in the order they were written',
      items?.[0].fields.map((field) => `${field.key}=${field.text}`).join() === 'value=us,label=United States',
      JSON.stringify(items?.[0]),
    );
    check('a row is named by the field a person reads', itemLabel(items[0]) === 'United States', itemLabel(items[0]));
    check('and it goes back as it came', arrayText(items) === '[{ value: "us", label: "United States" }, { value: "ca", label: "Canada" }]', arrayText(items));
  }
  {
    const items = arrayItems("[{ 'value': 1, name: 'One' }]");
    check('a quoted key keeps its quotes', arrayText(items) === "[{ 'value': 1, name: 'One' }]", arrayText(items));
    check('and a number value stays a number', items[0].fields[0].quote === undefined, JSON.stringify(items[0]));
  }
  check(
    'an object with nothing to read by falls back to its first field',
    itemLabel(arrayItems('[{ id: "x-1" }]')[0]) === 'x-1',
    itemLabel(arrayItems('[{ id: "x-1" }]')[0]),
  );
  check('a word names itself', itemLabel({ text: 'Designer', quote: '"' }) === 'Designer');

  // The next item is shaped like the ones already there: a list of objects that
  // offered a bare word would write an array the component cannot read.
  {
    const shaped = blankLike(arrayItems('[{ value: "us", label: "United States" }]'));
    check('a new item takes the shape of the list', shaped.fields?.map((field) => field.key).join() === 'value,label', JSON.stringify(shaped));
    check(
      'with nothing in it yet',
      shaped.fields.every((field) => field.text === ''),
      JSON.stringify(shaped),
    );
    check('and in a list of words it is a word', blankLike(arrayItems('["a"]')).text === '', JSON.stringify(blankLike(arrayItems('["a"]'))));
    check('an empty list starts with a word', blankLike([]).text === '', JSON.stringify(blankLike([])));
  }

  // --- putting it back ---------------------------------------------------------------
  check('a list comes back as it went in', arrayText(arrayItems('["a", "b"]')) === '["a", "b"]');
  check('in the quote the file used', arrayText(arrayItems("['a', 'b']")) === "['a', 'b']", arrayText(arrayItems("['a', 'b']")));
  check('numbers stay numbers', arrayText(arrayItems('[1, 2]')) === '[1, 2]', arrayText(arrayItems('[1, 2]')));
  check('an empty list writes as one', arrayText([]) === '[]', arrayText([]));
  check(
    'a quote inside an item is escaped',
    arrayText([{ text: 'say "hi"', quote: '"' }]) === '["say \\"hi\\""]',
    arrayText([{ text: 'say "hi"', quote: '"' }]),
  );
  check(
    'and what comes back reads the same again',
    texts(arrayText([{ text: 'say "hi"', quote: '"' }])).join() === 'say "hi"',
    texts(arrayText([{ text: 'say "hi"', quote: '"' }])).join(),
  );
  check(
    'a new item takes the list’s own quote',
    arrayText([...arrayItems("['a']"), { text: 'b', quote: "'" }]) === "['a', 'b']",
    arrayText([...arrayItems("['a']"), { text: 'b', quote: "'" }]),
  );

  // --- moving one -----------------------------------------------------------------
  //
  // The target is a GAP between rows, which is what a drop lands in: dropping
  // the first row into the gap after the second means "after b", so the answer
  // is [b, a, c] and not [b, c, a].
  const abc = arrayItems('["a", "b", "c"]');
  const order = (from, to) =>
    moveItem(abc, from, to)
      .map((i) => i.text)
      .join();
  check('to the end', order(0, 3) === 'b,c,a', order(0, 3));
  check('to the middle', order(0, 2) === 'b,a,c', order(0, 2));
  check('backwards', order(2, 0) === 'c,a,b', order(2, 0));
  check('into the gap it already fills changes nothing', order(1, 1) === 'a,b,c', order(1, 1));
  check('and neither does the gap just after it', order(1, 2) === 'a,b,c', order(1, 2));
  check('a row that is not there changes nothing', order(9, 0) === 'a,b,c', order(9, 0));
  check('a gap past the end is the end', order(0, 99) === 'b,c,a', order(0, 99));
  check('the list it was given is not touched', abc.map((i) => i.text).join() === 'a,b,c');

  if (failures.length) {
    console.error(`\narray-value: ${failures.length} failed, ${checked - failures.length} passed\n`);
    console.error(failures.join('\n') + '\n');
    process.exit(1);
  }
  console.log(`array-value: ${checked} passed  [a list, and what is not one]`);
})();
