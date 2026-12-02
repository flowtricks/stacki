// Goal: what a `{...spread}` passes to each prop is read truthfully. A value
// written in the file or an imported module is known; a loop item or a render
// sample is known as one example; what only running the code could tell is
// unknown, and a spread whose keys cannot be known never claims to fill a prop.
// Precedence follows Astro: the later write wins on a component, the earlier
// one on a plain element.
// Method: the module's one interface (readSpreads) is bundled and driven table
// first, one row per way a spread is written, with the scope the binding picker
// gives it. Negative rows (mutated objects, clipped samples, unreadable loops)
// pin that nothing is guessed.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule.js');

const { readSpreads } = loadRenderer('src/editor/spread/spreadFields.ts');

const spread = (code) => [`...${code}`, { type: 'spread', value: code }];
const words = (value) => ({ type: 'string', value });
const tag = (writes, extra = {}) => ({ kind: 'component', ...extra, props: Object.fromEntries(writes) });

// A field's reading as one short line.
function line(reading) {
  const { field } = reading;
  switch (field.kind) {
    case 'none':
      return 'none';
    case 'filled': {
      const value = field.value;
      const shown = value.kind === 'primitive' ? JSON.stringify(value.value) : value.kind;
      return `filled ${field.source} ${shown}${value.varies ? ' example' : ''}${field.replacesWritten ? ' replaces' : ''}`;
    }
    case 'maybe':
      return `maybe ${field.source}${field.showsWritten ? ' over written' : ''}`;
    default:
      return `${field.kind} ${field.source}`;
  }
}

const read = (node, scope = {}) => readSpreads(node, () => scope);
const title = (writes, scope, extra) => line(read(tag(writes, extra), scope).field('title'));

const FORMS = [
  ['a const object', 'p', { frontmatter: `const p = { title: "A" };` }, 'filled ...p "A"'],
  ['a typed const', 'p', { frontmatter: `const p = { title: "A" } as const;` }, 'filled ...p "A"'],
  ['a const without that key', 'p', { frontmatter: `const p = { other: 1 };` }, 'none'],
  ['a const built from another', 'p', { frontmatter: `const base = { title: "B" };\nconst p = { ...base, x: 1 };` }, 'filled ...p "B"'],
  ['a member of an object', 'cards.first', { frontmatter: `const cards = { first: { title: "F" } };` }, 'filled ...cards.first "F"'],
  ['an inline literal', '{ title: "inline" }', {}, 'filled ...{ title: "inline" } "inline"'],
  [
    'imported JSON',
    'data.card',
    { imports: [{ name: 'data', path: '../data/cards.json' }], importedValues: { data: { kind: 'data', value: { card: { title: 'J' } } } } },
    'filled ...data.card "J"',
  ],
  [
    'an imported literal',
    'CARD',
    { imports: [{ name: 'CARD', path: '../consts', named: true }], importedValues: { CARD: { kind: 'literal', text: '{ title: "C" }' } } },
    'filled ...CARD "C"',
  ],
  ['an import that cannot be read', 'CARD', { imports: [{ name: 'CARD', path: 'pkg' }] }, 'maybe ...CARD'],
  ['a function result', 'make()', {}, 'maybe ...make()'],
  ['a function result in a const', 'p', { frontmatter: 'const p = make();' }, 'maybe ...p'],
  ['a function result the canvas rendered', 'p', { frontmatter: 'const p = make();', valueSamples: { p: { title: 'R' } } }, 'filled ...p "R" example'],
  [
    'content collection data the canvas rendered',
    'post.data',
    { frontmatter: 'const post = await getEntry("blog", "a");', valueSamples: { post: { id: 'a', data: { title: 'Post' } } } },
    'filled ...post.data "Post" example',
  ],
  [
    'a rendered string the sampler clipped',
    'p',
    { frontmatter: 'const p = make();', valueSamples: { p: { title: `${'x'.repeat(160)}…` } } },
    'filled ...p unknown',
  ],
  ['a decided condition', 'on ? { title: "Y" } : {}', { frontmatter: 'const on = true;' }, 'filled ...on ? { title: "Y" } : {} "Y"'],
  ['an undecided condition on one side', 'flag && { title: "Y" }', {}, 'maybe ...flag && { title: "Y" }'],
  ['an undecided condition on both sides', 'flag ? { title: "Y" } : { title: "N" }', {}, 'filled ...flag ? { title: "Y" } : { title: "N" } unknown'],
  ['an undecided condition that agrees', 'flag ? { title: "S" } : { title: "S" }', {}, 'filled ...flag ? { title: "S" } : { title: "S" } "S"'],
  ['a computed key', '{ title: "A", [key]: 1 }', {}, 'filled ...{ title: "A", [key]: 1 } unknown'],
  ['a computed key alone names nothing', '{ [key]: 1 }', {}, 'maybe ...{ [key]: 1 }'],
  ['an unknown spread inside a literal', '{ ...make() }', {}, 'maybe ...{ ...make() }'],
  ['a method of a literal', '{ title() { return 1; } }', {}, 'filled ...{ title() { return 1; } } unknown'],
  ['an object changed after it is declared', 'p', { frontmatter: 'const p = { title: "A" };\np.title = other();' }, 'maybe ...p'],
  ['an object a key is added to', 'p', { frontmatter: 'const p = {};\nif (x) p.title = "late";' }, 'maybe ...p'],
  ['Object.assign onto it', 'p', { frontmatter: 'const p = { a: 1 };\nObject.assign(p, more);' }, 'maybe ...p'],
  ['Astro.props of a component', 'Astro.props', { componentFile: true }, 'maybe ...Astro.props'],
  ["Astro.props of a page's entry", 'Astro.props', { propsSample: { title: 'Entry' } }, 'filled ...Astro.props "Entry" example'],
  ['rest props of a component', 'rest', { componentFile: true, frontmatter: 'const { a, ...rest } = Astro.props;' }, 'maybe ...rest'],
  [
    'rest props never include what was taken out',
    'rest',
    { componentFile: true, frontmatter: 'const { title, ...rest } = Astro.props;', propsSample: { title: 'T', a: 1 }, propsInstance: { passed: ['title'] } },
    'maybe ...rest',
  ],
  ['a spread of nothing', 'undefined', {}, 'none'],
  ['a name nothing declares', 'ghost', {}, 'maybe ...ghost'],
];

for (const [name, code, scope, expected] of FORMS) {
  test(`spread form: ${name}`, () => {
    assert.equal(title([spread(code)], scope), expected);
  });
}

test('a loop item is read as the copy shown, as an example', () => {
  const frontmatter = `const items = [{ title: "One" }, { title: "Two", extra: 1 }];`;
  const scope = { frontmatter, ancestorHeads: ['items.map((item) => ('] };
  assert.equal(title([spread('item')], scope), 'filled ...item "One" example');
  assert.equal(title([spread('item')], { ...scope, selectedCopy: { occurrence: 1, copies: 2 } }), 'filled ...item "Two" example');
  assert.equal(title([spread('item')], { ...scope, itemIndex: { item: 1 } }), 'filled ...item "Two" example');
  // A key only another item has may be passed by this copy's line, never claimed for this one.
  assert.equal(line(read(tag([spread('item')]), scope).field('extra')), 'maybe ...item');
});

test('a loop over a list nothing can read claims nothing', () => {
  const scope = { frontmatter: 'const items = await load();', ancestorHeads: ['items.map((item) => ('] };
  assert.equal(title([spread('item')], scope), 'maybe ...item');
  assert.equal(title([spread('item')], { ancestorHeads: ['Object.entries(x).map(([key, item]) => ('] }), 'maybe ...item');
});

const TWO_OBJECTS = { frontmatter: 'const a = { title: "a" };\nconst b = { title: "b" };' };
const PRECEDENCE = [
  ['a component: written before the spread loses', [['title', words('own')], spread('a')], 'filled ...a "a" replaces'],
  ['a component: written after the spread wins', [spread('a'), ['title', words('own')]], 'overrides ...a'],
  ['a component: the later of two spreads wins', [spread('a'), spread('b')], 'filled ...b "b"'],
  ['a component: reversed', [spread('b'), spread('a')], 'filled ...a "a"'],
  ['a component: written between two spreads loses', [spread('a'), ['title', words('own')], spread('b')], 'filled ...b "b" replaces'],
  [
    'a component: an undefined from a spread overrides',
    [['title', words('own')], spread('{ title: undefined }')],
    'filled ...{ title: undefined } undefined replaces',
  ],
  ['a component: a false condition passes nothing', [['title', words('own')], spread('false && b')], 'none'],
  ['a component: an unknown spread may replace', [['title', words('own')], spread('make()')], 'maybe ...make() over written'],
  ['a component: written after an unknown spread wins', [spread('make()'), ['title', words('own')]], 'overrides ...make()'],
  ['a component: a known value under an unknown spread', [spread('a'), spread('make()')], 'filled ...a, ...make() unknown'],
];

for (const [name, writes, expected] of PRECEDENCE) {
  test(name, () => assert.equal(title(writes, TWO_OBJECTS), expected));
}

const element = { kind: 'element', name: 'div' };
const ELEMENT = [
  ['a plain element: the written value before the spread wins', [['title', words('own')], spread('a')], 'overrides ...a'],
  ['a plain element: a spread before the written value wins', [spread('a'), ['title', words('own')]], 'filled ...a "a" replaces'],
  ['a plain element: the first of two spreads wins', [spread('a'), spread('b')], 'filled ...a "a"'],
  ['a plain element: undefined prints nothing', [spread('{ title: undefined }'), ['title', words('own')]], 'none'],
];

for (const [name, writes, expected] of ELEMENT) {
  test(name, () => assert.equal(title(writes, TWO_OBJECTS, element), expected));
}

test('a dynamic tag takes the object, so the later write wins', () => {
  assert.equal(title([spread('a'), ['title', words('own')]], TWO_OBJECTS, { ...element, dynamicTag: true }), 'overrides ...a');
});

const placement = (writes, extra) => read(tag(writes, extra), TWO_OBJECTS).field('title').placement;

test('where a written value must stand to take effect', () => {
  const after = (attribute) => ({ side: 'after', attribute });
  const before = (attribute) => ({ side: 'before', attribute });
  assert.deepEqual(placement([spread('a')]), after('...a'));
  assert.deepEqual(placement([['title', words('own')], spread('a'), spread('b')]), after('...b'));
  // An earlier keystroke already put it there: the same place is stated again.
  assert.deepEqual(placement([spread('a'), ['title', words('own')]]), after('...a'));
  assert.deepEqual(placement([spread('a')], element), before('...a'));
  assert.deepEqual(placement([spread('a'), spread('b'), ['title', words('own')]], element), before('...a'));
  // A fallback a spread only may replace stays where it was written.
  assert.equal(placement([['title', words('own')], spread('make()')]), undefined);
  assert.equal(placement([spread('{ other: 1 }')]), undefined);
});

test('class and class:list on a component are merged, so a spread class:list only adds', () => {
  const reading = read(tag([spread('{ "class:list": ["x"] }'), ['class', words('own')]]));
  assert.equal(line(reading.field('class')), 'adds ...{ "class:list": ["x"] }');
  assert.equal(reading.field('class').placement, undefined);
  const both = read(tag([['class', words('own')], spread('{ class: "sp" }')]));
  assert.equal(line(both.field('class')), 'filled ...{ class: "sp" } "sp" replaces');
});

test('a spread routes no slot and runs no directive', () => {
  const reading = read(tag([spread('{ slot: "side", "set:html": "<b>", "client:load": true }')]));
  for (const name of ['slot', 'set:html', 'client:load']) {
    assert.equal(line(reading.field(name)), 'none', name);
  }
});

test('keys a spread surely does not have stay untouched, and no-spread tags read nothing', () => {
  const reading = read(tag([spread('a')]), TWO_OBJECTS);
  assert.equal(line(reading.field('size')), 'none');
  let asked = false;
  const plain = readSpreads(tag([['title', words('x')]]), () => {
    asked = true;
    return {};
  });
  assert.equal(plain.spreads, false);
  assert.equal(asked, false, 'a tag without spreads reads no scope');
});

test('an imported image keeps its name, so its field can show it', () => {
  const scope = { imports: [{ name: 'hero', path: '../assets/hero.png' }] };
  const value = read(tag([spread('{ image: hero }')]), scope).field('image').field.value;
  assert.deepEqual(value, { kind: 'asset', name: 'hero', varies: false });
});

test('a name that reads itself is unknown, not a loop', () => {
  assert.equal(title([spread('p')], { frontmatter: 'const p = { ...p, other: 1 };' }), 'maybe ...p');
});
