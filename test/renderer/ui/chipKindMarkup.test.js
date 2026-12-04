// Goal: a value that holds markup (an SVG drawing or a piece of HTML, written
// into the page with set:html) is its own kind, `markup`, which wears the code
// tag icon rather than the quotation marks of plain words: a sampled string that
// starts with a tag, and an SVG or HTML file imported `?raw`. Plain words, a
// `?raw` text file and a `?url` import stay text. Markup is still text to the
// picker's type filter: a text field takes it, an image field does not.
// Method: the pure resolvers (chipScope.ts) and the picker's fitting
// (dataPickerAccepts.ts) are bundled with esbuild and fed hand-built nodes and
// imports; the icon table is read for the kind.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');

const { chipValueOfNode, kindOfImport } = loadRenderer('src/ui/chipKind/chipScope.ts');
const { rowFitsOf } = loadRenderer('src/features/props/dataPickerAccepts.ts');
const { CHIP_KIND_ICONS } = loadRenderer('src/ui/chipKind/chipIcons.tsx');

const textNode = (preview) => ({ path: 'value', key: 'value', kind: 'text', preview, children: undefined });

test('a set:html value that starts with a tag is markup', () => {
  assert.equal(chipValueOfNode(textNode('"<svg viewBox=\\"0 0 24 24\\">…"')).kind, 'markup');
  assert.equal(chipValueOfNode(textNode('"<p>Hello <strong>there</strong></p>"')).kind, 'markup');
  assert.equal(chipValueOfNode(textNode('"<!-- note -->"')).kind, 'markup');
});

test('plain words stay text, even with a < in them', () => {
  assert.equal(chipValueOfNode(textNode('"Good care, close to home."')).kind, 'text');
  assert.equal(chipValueOfNode(textNode('"3 < 4"')).kind, 'text');
  assert.equal(chipValueOfNode(textNode('""')).kind, 'text');
});

test('an SVG or HTML file imported ?raw is markup; other text imports stay text', () => {
  assert.equal(kindOfImport({ name: 'logo', path: '@/icons/logo.svg?raw' })?.kind, 'markup');
  assert.equal(kindOfImport({ name: 'snippet', path: './snippet.html?raw' })?.kind, 'markup');
  assert.equal(kindOfImport({ name: 'notes', path: './notes.md?raw' })?.kind, 'text');
  assert.equal(kindOfImport({ name: 'logoUrl', path: '@/icons/logo.svg?url' })?.kind, 'text');
});

test('markup wears the code tag icon, not the quotation marks', () => {
  assert.ok(CHIP_KIND_ICONS.markup);
  assert.notEqual(CHIP_KIND_ICONS.markup, CHIP_KIND_ICONS.text);
});

test('markup is text to the type filter: a text field takes it, an image field does not', () => {
  const svg = textNode('"<svg viewBox=\\"0 0 24 24\\">…"');
  assert.equal(rowFitsOf([svg], 'text').get(svg), 'pick');
  assert.equal(rowFitsOf([svg], 'media').get(svg), 'pick');
  assert.equal(rowFitsOf([svg], 'image').get(svg), 'blocked');
});
