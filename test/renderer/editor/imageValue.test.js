// Goal: pin when a data row is drawn as an image. Astro's ImageMetadata (src, width, height, format) and a
// text that is one path to an image file are images; everything that merely looks close is not. A wrong
// image mark on an ordinary text field is worse than a missing one, so the negative space is the bulk here.
//
// Method: the real predicates, the real data tree sampler (fromSample) and the real chip value of a node
// (chipValueOfNode), bundled with esbuild and fed hand-made values. Positive: the metadata's `src` row becomes an
// "image url" and wears the image kind; a text value that is a root-relative image path wears it too. Negative: a
// `src` on an object without the other three members, wrong member types, a `format` string, prose containing
// ".png", paths with spaces, non-image extensions, clipped previews, and oversized text.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/image-value');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'image-value.cjs');
buildSync({
  stdin: {
    contents: [
      "export { isImageMetadata, isImagePathText } from './src/editor/imageValue';",
      "export { fromSample } from './src/editor/dataSample';",
      "export { chipValueOfNode } from './src/ui/chipKind/chipScope';",
      "export { resolveChipKind, EMPTY_CHIP_SCOPE } from './src/ui/chipKind/chipKind';",
      "export { scanRoots } from './src/ui/chipKind/chipScope';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const { isImageMetadata, isImagePathText, fromSample, chipValueOfNode, resolveChipKind, scanRoots } = require(output);

const METADATA = { src: '/@fs/Users/me/site/src/assets/x.webp', width: 640, height: 480, format: 'webp' };

function kindOfRow(tree, key) {
  const row = tree.find((node) => node.key === key);
  assert.ok(row, `the tree has a ${key} row`);
  return { node: row, chip: chipValueOfNode(row).kind };
}

test('ImageMetadata is recognised by all four members of the right types', () => {
  assert.equal(isImageMetadata(METADATA), true);
  assert.equal(isImageMetadata({ ...METADATA, extra: 1 }), true);
});

test('an object missing a member, or with a wrong type, is not ImageMetadata', () => {
  for (const missing of ['src', 'width', 'height', 'format']) {
    const value = { ...METADATA };
    delete value[missing];
    assert.equal(isImageMetadata(value), false, `without ${missing}`);
  }
  assert.equal(isImageMetadata({ ...METADATA, width: '640' }), false);
  assert.equal(isImageMetadata({ ...METADATA, height: JSON.parse('null') }), false);
  assert.equal(isImageMetadata({ ...METADATA, src: 3 }), false);
  assert.equal(isImageMetadata({ ...METADATA, format: undefined }), false);
  assert.equal(isImageMetadata({ src: '/a.png' }), false);
  assert.equal(isImageMetadata(JSON.parse('null')), false);
  assert.equal(isImageMetadata('src'), false);
  assert.equal(isImageMetadata([METADATA]), false);
});

test('the src row of ImageMetadata is an image url and wears the image kind; its siblings do not', () => {
  const tree = fromSample({ image: METADATA }, 'page', 0);
  const image = tree.find((node) => node.key === 'image');
  // Astro's imported image is an image: one row, picked as the image, its fields still beneath it.
  assert.equal(image.kind, 'image', 'the object itself is the image');
  assert.equal(chipValueOfNode(image).kind, 'image');
  const address = kindOfRow(image.children, 'src');
  assert.equal(address.node.kind, 'image url');
  assert.equal(address.chip, 'image');
  assert.equal(kindOfRow(image.children, 'width').chip, 'number');
  assert.equal(kindOfRow(image.children, 'height').chip, 'number');
  assert.equal(kindOfRow(image.children, 'format').chip, 'text', 'a format string stays text');
});

test('a plain src on an object without the metadata shape stays text', () => {
  const tree = fromSample({ link: { src: '/about', label: 'hi' }, partial: { src: 'a', width: 1, height: 2 } }, 'page', 0);
  for (const name of ['link', 'partial']) {
    const object = tree.find((node) => node.key === name);
    const address = kindOfRow(object.children, 'src');
    assert.equal(address.node.kind, 'text', `${name}.src keeps the text kind`);
    assert.equal(address.chip, 'text', `${name}.src keeps the quote icon`);
  }
});

test('a value of a list of metadata marks every item', () => {
  const tree = fromSample({ gallery: [METADATA, METADATA] }, 'page', 0);
  const gallery = tree.find((node) => node.key === 'gallery');
  assert.equal(gallery.children.length, 2);
  for (const item of gallery.children) {
    assert.equal(kindOfRow(item.children, 'src').chip, 'image');
  }
});

test('a chip bound to the src of an imported image reads as an image', () => {
  const scope = { roots: scanRoots({ imports: [{ name: 'hero', path: '../assets/hero.webp' }] }), nodes: new Map() };
  assert.equal(resolveChipKind('hero.src', scope, undefined).value.kind, 'image');
  assert.equal(resolveChipKind('hero.format', scope, undefined).value.kind, 'text');
  assert.equal(resolveChipKind('hero.width', scope, undefined).value.kind, 'number');
});

test('image path text: a path or address ending in an image extension, as one word', () => {
  for (const text of [
    '/@fs/Users/me/site/src/assets/x.webp',
    '/images/hero.png',
    '/images/hero.JPG',
    './a/b.svg',
    '../a/b.avif',
    'https://example.com/a.gif',
    'https://example.com/a.jpeg?w=200#top',
  ]) {
    assert.equal(isImagePathText(text), true, text);
  }
});

test('a long image path is still an image path', () => {
  assert.equal(isImagePathText(`/${'a'.repeat(10_000)}.png`), true);
});

test('text that only mentions an image is not an image path', () => {
  for (const text of [
    'See logo.png for the logo',
    'logo.png',
    'png',
    'webp',
    '.png',
    'Download the file /images/hero.png now',
    '/images/hero.png and more',
    '/docs/readme.pdf',
    '/notes.txt',
    '/images/hero.pngx',
    '/images/hero.png/extra',
    'format',
    '',
  ]) {
    assert.equal(isImagePathText(text), false, text.slice(0, 40));
  }
});

test('a sampled text row wears the image kind only when it is one image path', () => {
  const tree = fromSample(
    { hero: '/images/hero.png', note: 'Use hero.png in the banner', format: 'webp', title: 'Hello', long: `/${'segment/'.repeat(12)}picture.png` },
    'page',
    0,
  );
  assert.equal(kindOfRow(tree, 'hero').chip, 'image');
  assert.equal(kindOfRow(tree, 'note').chip, 'text');
  assert.equal(kindOfRow(tree, 'format').chip, 'text');
  assert.equal(kindOfRow(tree, 'title').chip, 'text');
  // A preview clipped before its extension cannot be told from any other text, so it stays text.
  assert.equal(kindOfRow(tree, 'long').chip, 'text');
});
