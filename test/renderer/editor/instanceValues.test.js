// Goal: inside a component opened from an instance, the data picker shows this
// instance's values at every depth, not their types. A list written out in
// place (`buttons={[{ label, href }]}`) shows its items, each read by its label,
// and each field's own value; a choice shows the word chosen; an imported image
// shows its file name and carries its module so the row can draw the picture; a
// prop the instance does not pass and that has no default says "not set"; code
// that cannot be read without running it says "set in code" and keeps the code
// for the tooltip. Frontmatter constants read the same way: a literal as itself,
// one worked out from props (`color === "dark" ? … : …`, `alt ?? "A pet"`) as its
// value, a call as code; one derived from a prop, or a prop read under another
// name, says which prop under its name. An image-typed prop wears the image kind
// whether it is set or not.
// Method: resolveInstanceProps reads a hand-written instance (as the page's model
// holds it) into the props sample, and dataTree builds the picker's tree from it
// and a SectionHero-like frontmatter; rows are read back by path.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');

const { dataTree } = loadRenderer('src/editor/dataSuggest.ts');
const { resolveInstanceProps } = loadRenderer('src/editor/instanceProps.ts');
const { writtenValue, derivedProp } = loadRenderer('src/editor/writtenValue.ts');

const INSTANCE = {
  props: {
    title: { type: 'string', value: 'Good care, close to home.' },
    variant: { type: 'string', value: 'featured' },
    buttons: { type: 'expr', value: '[{ label: "Book a visit", href: "/book", emphasis: "primary" }, { label: "Our clinics", href: "/clinics" }]' },
    image: { type: 'expr', value: 'heroPet' },
    price: { type: 'expr', value: 'formatPrice(40)' },
  },
};
const IMPORTS = [{ name: 'heroPet', path: '@/assets/hero-pet.webp' }];
const FRONTMATTER = [
  'const { title, variant, buttons, image, price, imageAlt: alt, color = "dark" } = Astro.props;',
  'const greeting = "Hello";',
  'const colorStyle = color === "dark" ? "bg-dark" : "bg-light";',
  'const label = alt ?? "A pet";',
  'const sharp = getSharp(image);',
].join('\n');
const SCHEMA = [
  { name: 'variant', type: 'enum', options: ['featured', 'plain'] },
  { name: 'image', type: 'other' },
  { name: 'imageAlt', type: 'string' },
  { name: 'cover', type: 'other', typeText: 'ImageMetadata' },
];

function treeFor(instance) {
  const sample = resolveInstanceProps(instance, { imports: IMPORTS });
  return dataTree({ frontmatter: FRONTMATTER, propsSample: sample, propsInstance: { passed: Object.keys(instance.props) }, propsSchema: SCHEMA });
}
function rowsByPath(tree) {
  const out = new Map();
  const pending = [...tree];
  for (let index = 0; index < pending.length; index++) {
    const node = pending[index];
    out.set(node.path, node);
    pending.push(...(node.children ?? []));
  }
  return out;
}
const ROWS = rowsByPath(treeFor(INSTANCE));
const row = (path) => {
  const found = ROWS.get(path);
  assert.ok(found, `a row for ${path}`);
  return found;
};

test('a list of objects written out in place shows its items and their values', () => {
  assert.equal(row('buttons').kind, 'list');
  assert.equal(row('buttons[0]').preview, '"Book a visit"', 'an item is read by its label');
  assert.equal(row('buttons[0].label').preview, '"Book a visit"');
  assert.equal(row('buttons[0].href').preview, '"/book"');
  assert.equal(row('buttons[0].emphasis').preview, '"primary"');
  assert.equal(row('buttons[1].href').preview, '"/clinics"');
});

test('a choice shows the word chosen', () => {
  assert.equal(row('variant').preview, '"featured"');
});

test('an imported image shows its file name and carries its module', () => {
  const image = row('image');
  assert.equal(image.kind, 'image');
  assert.equal(image.preview, 'hero-pet.webp');
  assert.equal(image.importSpec, '@/assets/hero-pet.webp');
});

test('an image-typed prop wears the image kind even when nothing is set', () => {
  const unset = treeFor({ props: { title: { type: 'string', value: 'x' } } });
  const rows = rowsByPath(unset);
  assert.equal(rows.get('image').kind, 'image', 'typed only in code under an image name');
  assert.equal(rows.get('image').note, 'not set');
  assert.equal(rows.get('cover').kind, 'image', 'typed ImageMetadata');
});

test('a prop the instance does not pass, with no default, says not set', () => {
  assert.equal(row('alt').note, 'not set');
  assert.equal(row('alt').preview, '');
});

test('code the picker cannot run says set in code and keeps the code', () => {
  assert.equal(row('price').note, 'set in code');
  assert.equal(row('price').code, 'formatPrice(40)');
  assert.equal(row('sharp').note, 'set in code');
  assert.equal(row('sharp').code, 'getSharp(image)');
});

test('frontmatter constants: a literal, a value worked out from props, and one derived from a prop', () => {
  assert.equal(row('greeting').preview, '"Hello"');
  assert.equal(row('colorStyle').preview, '"bg-dark"', 'the default color is dark');
  assert.equal(row('label').preview, '"A pet"', 'imageAlt is not passed, so the fallback');
  assert.deepEqual(row('label').detailRef, { key: 'editor.dataTree.fromProp', params: { name: 'imageAlt' } });
  assert.equal(row('colorStyle').detailRef, undefined, 'a value computed from a prop is not the prop');
});

test('a prop read under another name says which prop it is', () => {
  assert.deepEqual(row('alt').detailRef, { key: 'editor.dataTree.fromProp', params: { name: 'imageAlt' } });
  assert.equal(row('title').detailRef, undefined);
});

test('the reader: literals, paths, operators, and code for everything else', () => {
  const scope = {
    known: new Map([
      ['color', 'dark'],
      ['card', { title: 'Hi' }],
    ]),
    images: new Map([['hero', '@/a/hero.png']]),
  };
  assert.deepEqual(writtenValue('[1, "a", true]', scope), [1, 'a', true]);
  assert.equal(writtenValue('null', scope), undefined, 'null reads as absent');
  assert.equal(writtenValue('card.title', scope), 'Hi');
  assert.equal(writtenValue('color === "dark" ? 1 : 2', scope), 1);
  assert.equal(writtenValue('missing ?? "fallback"', scope).__stacki, 'code', 'an unknown left side is code');
  assert.deepEqual(writtenValue('hero', scope), { __stacki: 'image', spec: '@/a/hero.png', file: 'hero.png' });
  assert.equal(writtenValue('fetch(url)', scope).__stacki, 'code');
  assert.equal(writtenValue('{ a: [', scope).__stacki, 'code', 'broken code is code');
  const props = new Map([['alt', 'imageAlt']]);
  assert.equal(derivedProp('alt ?? "x"', props), 'imageAlt');
  assert.equal(derivedProp('alt.trim', props), 'imageAlt');
  assert.equal(derivedProp('other ?? alt', props), undefined);
  assert.equal(derivedProp('fn(alt)', props), undefined);
});
