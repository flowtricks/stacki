// Goal: pin what kind every purple chip shows. The resolver (src/ui/chipKind/chipKind.ts) reads a chip's
// text in the scope of its file, and must name a kind only when something establishes it: the file's own
// text (an import's file type, a declared literal, a prop's type, Astro's globals), then the sampled data
// tree, then the kind its field expects, else the neutral kind. A wrong icon is worse than none.
//
// Method: the real resolver, scope builder and expression reader, bundled with esbuild and called with
// hand-made scopes and data contexts. Each priority path gets a case where it wins and a case where it
// yields to the one above it; the expression reader gets every literal, operator and call shape it claims,
// plus malformed, oversized and empty text, which must fall back without throwing. The tooltip words are
// checked in English, with their counts.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/chip-kind-resolver');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'chip-kind-resolver.cjs');
buildSync({
  stdin: {
    contents: [
      "export { resolveChipKind, parseChipPath, EMPTY_CHIP_SCOPE, CHIP_KINDS, CHIP_KIND_LIMITS } from './src/ui/chipKind/chipKind';",
      "export { kindOfExpression } from './src/ui/chipKind/chipExpression';",
      "export { chipScopeOf, kindOfImport, kindOfValue, scanRoots, indexTree, expectedKindOfField, chipValueOfNode } from './src/ui/chipKind/chipScope';",
      "export { chipKindWords, chipKindName } from './src/ui/chipKind/chipKindWords';",
      "export { ENGLISH_TRANSLATE } from './shared/properties/i18n/englishTranslator';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const chip = require(output);

const scope = (roots = {}, nodes = {}) => ({ roots: new Map(Object.entries(roots)), nodes: new Map(Object.entries(nodes)) });
const kindOf = (text, given = chip.EMPTY_CHIP_SCOPE, expected = undefined) => chip.resolveChipKind(text, given, expected).value.kind;
const sourceOf = (text, given = chip.EMPTY_CHIP_SCOPE, expected = undefined) => chip.resolveChipKind(text, given, expected).source;
const words = (value) => chip.chipKindWords(value, chip.ENGLISH_TRANSLATE);

test('imports: the file type decides, a query suffix makes text, a type import says nothing', () => {
  const cases = [
    [{ name: 'inline1', path: '@/assets/images/home/inline-1.webp' }, 'image'],
    [{ name: 'photo', path: './photo.PNG' }, 'image'],
    [{ name: 'logo', path: '../logo.svg' }, 'image'],
    [{ name: 'hero', path: './hero.avif' }, 'image'],
    [{ name: 'spin', path: './spin.gif' }, 'image'],
    [{ name: 'shot', path: './shot.jpeg' }, 'image'],
    [{ name: 'thumb', path: './thumb.jpg?w=400' }, 'image'],
    [{ name: 'logoUrl', path: './logo.svg?url' }, 'text'],
    [{ name: 'logoRaw', path: './logo.svg?raw' }, 'markup'], // An SVG's own text is markup, for set:html.
    [{ name: 'logoData', path: './logo.png?inline' }, 'text'],
    [{ name: 'HeroHome', path: '@/components/HeroHome.astro' }, 'component'],
    [{ name: 'Counter', path: './Counter.tsx' }, 'component'],
    [{ name: 'Menu', path: './Menu.jsx' }, 'component'],
    [{ name: 'Toggle', path: './Toggle.svelte' }, 'component'],
    [{ name: 'Card', path: './Card.vue' }, 'component'],
    [{ name: 'Image', path: 'astro:assets', named: true }, 'component'],
  ];
  for (const [imp, kind] of cases) {
    assert.equal(chip.kindOfImport(imp)?.kind, kind, imp.path);
  }
  assert.equal(chip.kindOfImport({ name: 'Props', path: './types.ts', typeOnly: true }), undefined, 'import type has no value');
  assert.equal(chip.kindOfImport({ name: 'Hero', path: './Hero.astro', typeOnly: true }), undefined, 'import type of a component');
  assert.equal(chip.kindOfImport({ name: 'data', path: './data.ts' }), undefined, 'a module does not say');
  assert.equal(chip.kindOfImport({ name: 'getCollection', path: 'astro:content', named: true }), undefined);
  assert.equal(chip.kindOfImport({ name: 'meta', path: './a.png', named: true }), undefined, 'a named export of an image is not the image');
  assert.equal(chip.kindOfImport({ name: '', path: './a.png' }), undefined, 'no local name');
  assert.equal(chip.kindOfImport({ name: 'a', path: '' }), undefined, 'no module');
  assert.equal(chip.kindOfImport({ name: 'inline1', path: '@/assets/images/home/inline-1.webp' }).detail, 'inline-1.webp');
  assert.equal(chip.kindOfImport({ name: 'HeroHome', path: '@/components/HeroHome.astro' }).detail, 'HeroHome');
});

test('expressions: literals', () => {
  const cases = [
    ['"hello"', 'text'],
    ["'it\\'s'", 'text'],
    ['""', 'text'],
    ['`plain`', 'text'],
    ['`Hi ${name}`', 'text'],
    ['"https://example.com/a"', 'link'],
    ["'mailto:a@b.c'", 'link'],
    ['"/about"', 'text'],
    ['42', 'number'],
    ['-3.5', 'number'],
    ['1_000', 'number'],
    ['0xff', 'number'],
    ['1e3', 'number'],
    ['true', 'boolean'],
    ['false', 'boolean'],
    ['null', 'empty'],
    ['undefined', 'empty'],
    ['[1, 2, 3]', 'list'],
    ['[]', 'list'],
    ['{ a: 1, b: "x" }', 'object'],
    ['{}', 'object'],
    ['new Date("2024-01-01")', 'date'],
    ['() => 1', 'function'],
    ['async (x) => x', 'function'],
    ['x => x * 2', 'function'],
    ['function (a) { return a; }', 'function'],
    ['[1, 2] as const', 'list'],
    ['{ a: 1 } satisfies Thing', 'object'],
    ['await getCollection("blog")', 'list'],
    ['getEntry("blog", "a")', 'entry'],
    ['("wrapped")', 'text'],
    ['((1))', 'number'],
  ];
  for (const [text, kind] of cases) {
    assert.equal(chip.kindOfExpression(text).kind, kind, text);
  }
  assert.equal(chip.kindOfExpression('[1, 2, 3]').count, 3);
  assert.equal(chip.kindOfExpression('[{ question: "a", answer: "b" }, { question: "c", answer: "d" }]').count, 2);
  assert.equal(chip.kindOfExpression('{ a: 1, b: [1, 2], c: "x,y" }').count, 3, 'commas inside values and strings do not count');
  assert.equal(chip.kindOfExpression('[...a, b]').count, undefined, 'a spread hides the count');
});

test('expressions: operators, ternaries and calls', () => {
  const cases = [
    ['a === b', 'boolean'],
    ['a !== "x"', 'boolean'],
    ['count > 3', 'boolean'],
    ['!open', 'boolean'],
    ['a && b', 'boolean'],
    ['"key" in obj', 'boolean'],
    ['typeof x', 'text'],
    ['price * 2', 'number'],
    ['a - b', 'number'],
    ['1 + 2', 'number'],
    ['"Hi " + name', 'text'],
    ['name + "!"', 'text'],
    ['open ? "Yes" : "No"', 'text'],
    ['open ? 1 : 2', 'number'],
    ['open ? "Yes" : 2', 'expression'],
    ['"Untitled" ?? null', 'text'],
    ['title ?? null', 'expression'],
    ['title || "Untitled"', 'expression'],
    ['"a" || "b"', 'text'],
    ['a?.b ? `x` : `y`', 'text'],
    ['items.map((item) => item.title)', 'list'],
    ['items.filter(Boolean)', 'list'],
    ['Object.keys(data)', 'list'],
    ['tags.join(", ")', 'text'],
    ['name.toUpperCase()', 'text'],
    ['String(count)', 'text'],
    ['JSON.stringify(data)', 'text'],
    ['tags.includes("a")', 'boolean'],
    ['Array.isArray(x)', 'boolean'],
    ['Math.round(x)', 'number'],
    ['items.indexOf(x)', 'number'],
    ['date.getFullYear()', 'number'],
    ['format(date)', 'expression'],
    ['a + b', 'expression'],
    ['items.find((i) => i.id === id)', 'expression'],
  ];
  for (const [text, kind] of cases) {
    assert.equal(chip.kindOfExpression(text).kind, kind, text);
  }
});

test('expressions: malformed, empty and oversized text falls back, never throws', () => {
  for (const text of ['(', ')', '[1, 2', '{ a: ', '"unterminated', '`open ${x', 'a ? b', '???', ')(', ',', '...', '"', "'", '`', '=>', '}{']) {
    const kind = chip.kindOfExpression(text).kind;
    assert.ok(chip.CHIP_KINDS.includes(kind), text);
    assert.notEqual(kind, 'unknown', `${text} is never unknown`);
  }
  assert.equal(chip.kindOfExpression('').kind, 'expression');
  assert.equal(chip.kindOfExpression('   ').kind, 'expression');
  const long = `"${'a'.repeat(chip.CHIP_KIND_LIMITS.expressionCharsMax + 1)}"`;
  assert.equal(chip.kindOfExpression(long).kind, 'expression', 'past the limit is not read');
  assert.equal(kindOf(long), 'expression');
  const deep = `${'('.repeat(40)}1${')'.repeat(40)}`;
  assert.equal(chip.kindOfExpression(deep).kind, 'expression', 'nesting past the depth limit is not followed');
  assert.equal(kindOf(''), 'unknown');
  assert.equal(sourceOf(''), 'none');
  assert.equal(kindOf('   '), 'unknown');
});

test('paths: member chains, optional chaining and bracket steps', () => {
  assert.deepEqual(chip.parseChipPath('post.data.title'), { root: 'post', steps: ['data', 'title'], key: 'post.data.title' });
  assert.deepEqual(chip.parseChipPath('featured?.data.title'), { root: 'featured', steps: ['data', 'title'], key: 'featured.data.title' });
  assert.deepEqual(chip.parseChipPath('items[0]'), { root: 'items', steps: ['0'], key: 'items[0]' });
  assert.deepEqual(chip.parseChipPath('items?.[0]'), { root: 'items', steps: ['0'], key: 'items[0]' });
  assert.deepEqual(chip.parseChipPath('post.data["campus-name"]'), { root: 'post', steps: ['data', 'campus-name'], key: 'post.data["campus-name"]' });
  assert.deepEqual(chip.parseChipPath("post.data['campus-name']"), { root: 'post', steps: ['data', 'campus-name'], key: 'post.data["campus-name"]' });
  for (const text of ['a + b', 'fn()', '1abc', 'a.', 'a..b', 'a[b]', '"text"', '.title', 'a b']) {
    assert.equal(chip.parseChipPath(text), undefined, text);
  }
  const longPath = ['a', ...Array.from({ length: chip.CHIP_KIND_LIMITS.pathStepsMax + 1 }, () => 'b')].join('.');
  assert.equal(chip.parseChipPath(longPath), undefined, 'past the step limit is not a path');
});

test('priority: scan outranks sample, sample outranks the field, the field outranks nothing', () => {
  const given = scope({ inline1: { kind: 'image', detail: 'inline-1.webp' } }, { inline1: { kind: 'object', count: 4 }, services: { kind: 'list', count: 6 } });
  assert.equal(kindOf('inline1', given), 'image', 'the import beats the sampled object');
  assert.equal(sourceOf('inline1', given), 'scan');
  assert.equal(kindOf('services', given), 'list');
  assert.equal(sourceOf('services', given), 'sample');
  assert.equal(kindOf('services', given, 'image'), 'list', 'a known value beats the field');
  assert.equal(kindOf('mystery', given, 'image'), 'image', 'the field stands in for an unknown value');
  assert.equal(sourceOf('mystery', given, 'image'), 'expected');
  assert.equal(kindOf('mystery', given), 'unknown', 'nothing known, nothing claimed');
  assert.equal(sourceOf('mystery', given), 'none');
  assert.equal(kindOf('mystery', given, 'unknown'), 'unknown', 'an undecided field claims nothing');
  // A sampled value that says nothing yields to the field.
  const vague = scope({}, { item: { kind: 'unknown' } });
  assert.equal(kindOf('item', vague, 'number'), 'number');
  // An imported image's own fields: its address is an image, its size a number.
  assert.equal(kindOf('inline1.src', given), 'image');
  assert.equal(kindOf('inline1.width', given), 'number');
  assert.equal(kindOf('inline1.whatever', given), 'unknown');
  assert.equal(kindOf('services.length', given), 'number');
  assert.equal(kindOf('services[0]', scope({}, { 'services[0]': { kind: 'object', count: 3 } })), 'object');
});

test('Astro globals have fixed kinds', () => {
  const cases = [
    ['Astro.url', 'link'],
    ['Astro.url.href', 'link'],
    ['Astro.url.pathname', 'text'],
    ['Astro.props', 'object'],
    ['Astro.params', 'object'],
    ['Astro.params.slug', 'text'],
    ['Astro.slots', 'object'],
    ['Astro.request', 'object'],
    ['Astro.site', 'link'],
    ['Astro.redirect', 'function'],
    ['Astro.currentLocale', 'text'],
    ['Astro', 'object'],
    ['Astro.somethingNew', 'unknown'],
    ['Astro.request.headers', 'unknown'],
  ];
  for (const [text, kind] of cases) {
    assert.equal(kindOf(text), kind, text);
  }
});

test('the scope a file builds: imports, declarations, props, imported values and the sampled tree', () => {
  const frontmatter = [
    'import inline1 from "@/assets/images/home/inline-1.webp";',
    'import HeroHome from "@/components/HeroHome.astro";',
    'const services = await getServices();',
    'const species = ["Oak", "Pine", "Elm", "Ash", "Fir"];',
    'const faqs = [{ question: "a", answer: "b" }, { question: "c", answer: "d" }];',
    'const title = "Hello";',
    'const count = 3;',
    'const open = true;',
    'const settings = { a: 1, b: 2, c: 3, d: 4, e: 5 };',
    'const format = (value) => String(value);',
    'const when = new Date();',
    'const nothing = null;',
  ].join('\n');
  const context = {
    frontmatter,
    imports: [
      { name: 'inline1', path: '@/assets/images/home/inline-1.webp' },
      { name: 'HeroHome', path: '@/components/HeroHome.astro' },
      { name: 'Props', path: './types', typeOnly: true },
      { name: 'SITE', path: '@/consts', named: true },
    ],
    importedValues: { SITE: { kind: 'data', value: { name: 'x', url: 'y' } } },
    valueSamples: { services: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }, { name: 'e' }, { name: 'f' }] },
    propsSchema: [
      { name: 'heading', type: 'string' },
      { name: 'size', type: 'number' },
      { name: 'dark', type: 'boolean' },
      { name: 'photo', type: 'image' },
      { name: 'items', type: 'other', shapeIsList: true },
      { name: 'whatever', type: 'other' },
    ],
  };
  const built = chip.chipScopeOf(context);
  const expectations = [
    ['inline1', 'image', 'Image from inline-1.webp'],
    ['HeroHome', 'component', 'Component: HeroHome'],
    ['species', 'list', 'List of 5 items'],
    ['faqs', 'list', 'List of 2 items'],
    ['title', 'text', 'Text'],
    ['count', 'number', 'Number'],
    ['open', 'boolean', 'True/false'],
    ['settings', 'object', 'Object with 5 fields'],
    ['format', 'function', 'Function'],
    ['when', 'date', 'Date'],
    ['nothing', 'empty', 'Empty'],
    ['SITE', 'object', 'Object with 2 fields'],
    ['heading', 'text', 'Text'],
    ['size', 'number', 'Number'],
    ['dark', 'boolean', 'True/false'],
    ['photo', 'image', 'Image'],
    ['items', 'list', 'List'],
    ['whatever', 'unknown', 'Value'],
    ['Props', 'unknown', 'Value'],
    ['services', 'list', 'List of 6 items'],
  ];
  for (const [name, kind, tip] of expectations) {
    const facts = chip.resolveChipKind(name, built, undefined);
    assert.equal(facts.value.kind, kind, name);
    assert.equal(words(facts.value), tip, `${name} tooltip`);
  }
  assert.equal(chip.resolveChipKind('services', built, undefined).source, 'sample', 'a call is read from its sample');
  assert.equal(chip.resolveChipKind('species', built, undefined).source, 'scan');
});

test('a loop item shows the kind of the item, and an entry is known by its shape', () => {
  const tree = [
    {
      path: 'service',
      key: 'service',
      kind: 'object',
      preview: '',
      section: 'loop',
      children: [
        { path: 'service.name', key: 'name', kind: 'text', preview: '', children: undefined },
        { path: 'service.price', key: 'price', kind: 'number', preview: '', children: undefined },
      ],
    },
    {
      path: 'post',
      key: 'post',
      kind: 'object',
      preview: '',
      children: [
        { path: 'post.id', key: 'id', kind: 'text', preview: '', children: undefined },
        { path: 'post.collection', key: 'collection', kind: 'text', preview: '', children: undefined },
        { path: 'post.data', key: 'data', kind: 'object', preview: '', children: [] },
      ],
    },
    { path: 'tags', key: 'tags', kind: 'list', preview: '', entryCount: 12, children: [] },
    { path: 'when', key: 'when', kind: 'date', preview: '', children: undefined },
    { path: 'cover', key: 'cover', kind: 'image url', preview: '', children: undefined },
    { path: 'raw', key: 'raw', kind: 'imported', preview: '', children: undefined },
  ];
  const given = { roots: new Map(), nodes: chip.indexTree(tree) };
  assert.equal(kindOf('service', given), 'object');
  assert.equal(words(chip.resolveChipKind('service', given, undefined).value), 'Object with 2 fields');
  assert.equal(kindOf('service.name', given), 'text');
  assert.equal(kindOf('service?.price', given), 'number');
  assert.equal(kindOf('post', given), 'entry');
  assert.equal(words(chip.resolveChipKind('post', given, undefined).value), 'Collection entry');
  assert.equal(kindOf('tags', given), 'list');
  assert.equal(words(chip.resolveChipKind('tags', given, undefined).value), 'List of 12 items', 'a paged list counts all of it');
  assert.equal(kindOf('when', given), 'date');
  assert.equal(kindOf('cover', given), 'image');
  assert.equal(kindOf('raw', given), 'unknown', 'an import the app could not read stays neutral');
});

test('the tree index is bounded', () => {
  const many = Array.from({ length: chip.CHIP_KIND_LIMITS.scopeNodesMax + 50 }, (_, index) => ({
    path: `n${index}`,
    key: `n${index}`,
    kind: 'text',
    preview: '',
    children: undefined,
  }));
  assert.equal(chip.indexTree(many).size, chip.CHIP_KIND_LIMITS.scopeNodesMax);
});

test('a field stands in only with a kind it can be certain of', () => {
  assert.equal(chip.expectedKindOfField('image'), 'image');
  assert.equal(chip.expectedKindOfField('number'), 'number');
  assert.equal(chip.expectedKindOfField('boolean'), 'boolean');
  assert.equal(chip.expectedKindOfField('list'), 'list');
  assert.equal(chip.expectedKindOfField('string'), undefined, 'any value prints into text');
  assert.equal(chip.expectedKindOfField(undefined), undefined);
  assert.equal(chip.expectedKindOfField('mystery'), undefined);
});

test('a sampled value names its kind', () => {
  assert.equal(chip.kindOfValue('a').kind, 'text');
  assert.equal(chip.kindOfValue(1).kind, 'number');
  assert.equal(chip.kindOfValue(false).kind, 'boolean');
  assert.equal(chip.kindOfValue(JSON.parse('null')).kind, 'empty', 'a JSON null is empty');
  assert.equal(chip.kindOfValue(undefined).kind, 'empty');
  assert.deepEqual(chip.kindOfValue([1, 2]), { kind: 'list', count: 2 });
  assert.deepEqual(chip.kindOfValue({ a: 1 }), { kind: 'object', count: 1 });
  assert.equal(chip.kindOfValue(Symbol('x')).kind, 'unknown');
});

test('the tooltip words for every kind, and a count asserts it is whole', () => {
  for (const kind of chip.CHIP_KINDS) {
    const text = words({ kind });
    assert.ok(text.length > 0, kind);
    assert.equal(chip.chipKindName(kind, chip.ENGLISH_TRANSLATE), text, `${kind} with nothing known is its name`);
  }
  assert.equal(words({ kind: 'list', count: 1 }), 'List of 1 item');
  assert.equal(words({ kind: 'object', count: 0 }), 'Object with 0 fields');
  assert.throws(() => words({ kind: 'list', count: 1.5 }), /Assertion failed: chipKindWords: a count is a whole number/);
  assert.throws(() => words({ kind: 'list', count: -1 }), /Assertion failed: chipKindWords: a count is not negative/);
});
