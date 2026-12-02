// Goal: pin when a purple chip swaps its image icon for the picture of its image import, and when it must
// not. The chip keeps its icon until the picture has loaded, keeps it for good when the file is missing, too
// large, not an image, unresolvable or broken, and never asks for more than IMPORT_PICTURE_ROWS_MAX pictures.
//
// Method: the real controller (src/ui/chipKind/chipPictures.ts) bundled with esbuild, run in jsdom against a
// fake preload bridge (`window.avb.resolveSourcePath`) and a fake image that loads or fails on demand. Chips
// are plain elements handed to `observe` with the chip values the resolver would give. Everything is awaited
// through a microtask flush, so no timers are involved.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/chip-pictures');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'chip-pictures.cjs');
buildSync({
  stdin: {
    contents:
      "export { createChipPictures } from './src/ui/chipKind/chipPictures'; export { IMPORT_PICTURE_ROWS_MAX, IMPORT_PICTURE_BYTES_MAX } from './src/ui/importedImagePicture';",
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

const dom = new JSDOM('<!doctype html><body></body>');
const view = dom.window;
let imageBehaviour = 'load';
view.Image = class FakeImage {
  set src(value) {
    this.address = value;
    queueMicrotask(() => (imageBehaviour === 'load' ? this.onload?.() : this.onerror?.()));
  }
};
const resolutions = [];
let resolveAnswer = (spec) => ({ ok: true, rel: `src/assets/${spec.split('/').pop()}` });
global.window = {
  avb: {
    resolveSourcePath: async (payload) => {
      resolutions.push(payload.spec);
      return resolveAnswer(payload.spec);
    },
  },
};
const { createChipPictures, IMPORT_PICTURE_ROWS_MAX, IMPORT_PICTURE_BYTES_MAX } = require(output);

const flush = async () => {
  for (let turn = 0; turn < 20; turn++) {
    await Promise.resolve();
  }
};
const file = (name, size = 1000) => ({
  rel: `src/assets/${name}`,
  name,
  parent: 'src/assets',
  root: 'src',
  isDir: false,
  size,
  abs: `/project/src/assets/${name}`,
});
const imageValue = (name) => ({ kind: 'image', detail: name, source: `../assets/${name}` });

function setup(entries, options = {}) {
  const site = { projectPath: '/project', filePath: '/project/src/pages/index.astro', entries };
  const wanted = [];
  const pictures = createChipPictures(
    () => site,
    () => wanted.push(true),
  );
  const chip = (name = 'inline1') => {
    const element = view.document.createElement('span');
    element.className = 'expr-chip';
    element.textContent = name;
    view.document.body.append(element);
    return element;
  };
  return { site, wanted, pictures, chip, ...options };
}

test('a chip bound to an image import gets its picture once it has loaded', async () => {
  imageBehaviour = 'load';
  const { pictures, chip, wanted } = setup([file('hero.webp')]);
  const element = chip();
  pictures.observe(element, imageValue('hero.webp'));
  assert.equal(wanted.length, 1, 'the host is told files are wanted');
  assert.equal(element.hasAttribute('data-chip-picture'), false, 'the icon stays until the picture has loaded');
  await flush();
  assert.equal(element.hasAttribute('data-chip-picture'), true);
  assert.match(element.style.getPropertyValue('--chip-picture'), /^url\(".*hero\.webp"\)$/);
  pictures.dispose();
  assert.equal(element.hasAttribute('data-chip-picture'), false, 'disposing gives the icon back');
});

test('a chip that is not an image import never asks for anything', async () => {
  resolutions.length = 0;
  const { pictures, chip, wanted } = setup([file('hero.webp')]);
  for (const value of [{ kind: 'text' }, { kind: 'image' }, { kind: 'image', source: '' }, { kind: 'component', source: '../a.astro' }, { kind: 'unknown' }]) {
    const element = chip();
    pictures.observe(element, value);
    await flush();
    assert.equal(element.hasAttribute('data-chip-picture'), false);
  }
  assert.deepEqual(resolutions, []);
  assert.equal(wanted.length, 0);
});

test('a missing, oversized, non-image or unresolvable file keeps the icon', async () => {
  imageBehaviour = 'load';
  const cases = [
    { name: 'missing.webp', entries: [file('other.webp')] },
    { name: 'big.png', entries: [file('big.png', IMPORT_PICTURE_BYTES_MAX + 1)] },
    { name: 'clip.mp4', entries: [file('clip.mp4')] },
    { name: 'wait.png', entries: undefined },
  ];
  for (const { name, entries } of cases) {
    const { pictures, chip } = setup(entries);
    const element = chip();
    pictures.observe(element, imageValue(name));
    await flush();
    assert.equal(element.hasAttribute('data-chip-picture'), false, name);
  }
  resolveAnswer = () => ({ ok: false });
  const { pictures, chip } = setup([file('gone.png')]);
  const element = chip();
  pictures.observe(element, imageValue('gone.png'));
  await flush();
  assert.equal(element.hasAttribute('data-chip-picture'), false, 'an import the project cannot resolve');
  resolveAnswer = (spec) => ({ ok: true, rel: `src/assets/${spec.split('/').pop()}` });
});

test('a picture that fails to load leaves the icon, without throwing', async () => {
  imageBehaviour = 'fail';
  const { pictures, chip } = setup([file('broken.avif')]);
  const element = chip();
  pictures.observe(element, imageValue('broken.avif'));
  await flush();
  assert.equal(element.hasAttribute('data-chip-picture'), false);
  imageBehaviour = 'load';
});

test('files that arrive later are picked up by refresh', async () => {
  imageBehaviour = 'load';
  const { site, pictures, chip } = setup(undefined);
  const element = chip();
  pictures.observe(element, imageValue('late.png'));
  await flush();
  assert.equal(element.hasAttribute('data-chip-picture'), false);
  site.entries = [file('late.png')];
  pictures.refresh();
  await flush();
  assert.equal(element.hasAttribute('data-chip-picture'), true);
});

test('a chip repointed at something else loses its picture', async () => {
  imageBehaviour = 'load';
  const { pictures, chip } = setup([file('hero.webp')]);
  const element = chip();
  pictures.observe(element, imageValue('hero.webp'));
  await flush();
  assert.equal(element.hasAttribute('data-chip-picture'), true);
  pictures.observe(element, { kind: 'text' });
  assert.equal(element.hasAttribute('data-chip-picture'), false);
  assert.equal(element.style.getPropertyValue('--chip-picture'), '');
});

test('no more than the row limit of chips draw a picture', async () => {
  imageBehaviour = 'load';
  const entries = Array.from({ length: IMPORT_PICTURE_ROWS_MAX + 6 }, (_, index) => file(`p${index}.png`));
  const { pictures, chip } = setup(entries);
  const chips = entries.map((entry) => {
    const element = chip(entry.name);
    pictures.observe(element, imageValue(entry.name));
    return element;
  });
  await flush();
  const drawn = chips.filter((element) => element.hasAttribute('data-chip-picture')).length;
  assert.equal(drawn, IMPORT_PICTURE_ROWS_MAX);
});
