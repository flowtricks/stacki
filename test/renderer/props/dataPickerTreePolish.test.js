// Goal: three picker changes. (1) A paged list opens straight onto the chosen
// item's fields, with no `{} 0` row between them, the item's label beside the
// pager ("1/5 Dogs"), and every field's path still naming its item
// (`species[0].name`). (2) A field that takes one kind shows, by default, only
// the rows it can take; switching Only matching off shows the full tree with the
// rest dimmed, and when nothing fits one muted line says so with Show all.
// (3) Astro's sampled image (`{ src, width, height, format }`) is one image row,
// read by its file name and picked as the image, its fields still beneath it; its
// `src` row reads the file name, not the dev server's `/@fs/…` address, and both
// draw the picture from the project file the address names.
// Method: the pure helpers (pagedRows, imageAddressSpec, sampleNode) are bundled
// with esbuild and fed hand-built rows; the real DataPicker is rendered into jsdom
// with React's act, its rows read by their tooltips, clicked, and their picks
// recorded. Session storage is jsdom's, cleared before each picker.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
global.document = dom.window.document;
global.sessionStorage = dom.window.sessionStorage;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'FocusEvent']) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'data-picker-tree-polish.bundle.cjs');
buildSync({
  stdin: { contents: "export { default as DataPicker, pagedRows } from './src/features/props/DataPicker.tsx';", resolveDir: ROOT },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
const { DataPicker, pagedRows } = require(output);
const { imageAddressSpec } = loadRenderer('src/features/props/dataPickerImages.ts');
const { sampleNode } = loadRenderer('src/editor/dataSample.ts');

const HERO = { src: '/@fs/Users/me/site/src/assets/dogs.webp?origWidth=800&origHeight=600&origFormat=webp', width: 800, height: 600, format: 'webp' };
const SPECIES = ['Dogs', 'Cats', 'Birds'].map((name, order) => ({ name, order, illustration: HERO }));
const TREE = [sampleNode('species', 'species', SPECIES, 0), sampleNode('title', 'title', 'Our animals', 0), sampleNode('total', 'total', 3, 0)];

const rowOf = (pathText) => [...document.querySelectorAll('.dp-row')].find((row) => (row.getAttribute('data-tooltip') ?? '').split(' — ')[0] === pathText);
const rowPaths = () => [...document.querySelectorAll('.dp-row')].map((row) => (row.getAttribute('data-tooltip') ?? '').split(' — ')[0]);
const click = (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));

async function mount(props) {
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(DataPicker, { tree: TREE, footer: false, onPick() {}, ...props })));
  return root;
}

test('pagedRows: the chosen item gives way to its fields; a word in a list of words stays its own row', () => {
  const item = { path: 'species[1]', children: [{ path: 'species[1].name' }, { path: 'species[1].order' }] };
  const missing = { path: 'species[1].gone', missing: true };
  assert.deepEqual(
    pagedRows([item, missing], 'species[1]').map((row) => row.path),
    ['species[1].name', 'species[1].order', 'species[1].gone'],
  );
  const word = { path: 'tags[0]', children: undefined };
  assert.deepEqual(pagedRows([word], 'tags[0]'), [word]);
  assert.deepEqual(pagedRows([item], undefined), [item], 'no pager, nothing changes');
});

test('a paged list opens straight onto its item’s fields, the item named beside the pager', async () => {
  sessionStorage.clear();
  const picks = [];
  const root = await mount({ current: 'species[0].name', onPick: (picked) => picks.push(picked) });
  const paths = rowPaths();
  assert.equal(paths.includes('species[0]'), false, 'no row for the item');
  assert.ok(paths.includes('species[0].name'));
  assert.equal(rowOf('species').querySelector('.dp-item-count').textContent, '1/3');
  assert.equal(rowOf('species').querySelector('.dp-item-label').textContent, 'Dogs');
  await click(rowOf('species[0].order'));
  assert.deepEqual(picks, ['species[0].order'], 'the path still names the item');
  await click(rowOf('species').querySelectorAll('.dp-step')[1]);
  assert.ok(rowOf('species[1].name'), 'the pager chose the next item');
  assert.equal(rowOf('species').querySelector('.dp-item-label').textContent, 'Cats');
  await act(async () => root.unmount());
});

test('an image field shows only what it can take by default; Only matching off shows the rest dimmed', async () => {
  sessionStorage.clear();
  const root = await mount({ current: 'species[0].name', accepts: 'image' });
  assert.equal(rowOf('title'), undefined, 'words are hidden');
  assert.equal(rowOf('total'), undefined, 'numbers are hidden');
  assert.ok(rowOf('species[0].illustration'), 'the image is there');
  assert.ok(rowOf('species[0].name'), 'the current value is never hidden');
  const toggle = document.querySelector('.dp-only-matching [role="switch"]');
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  await click(toggle);
  assert.equal(rowOf('title').getAttribute('aria-disabled'), 'true', 'shown, dimmed');
  assert.equal(sessionStorage.getItem('stacki.dataPicker.onlyMatching'), 'off', 'remembered for the session');
  await act(async () => root.unmount());
  const again = await mount({ accepts: 'image' });
  assert.ok(rowOf('title'), 'a new picker keeps the choice');
  await act(async () => again.unmount());
});

test('without a kind there is no switch, and nothing fitting says so with Show all', async () => {
  sessionStorage.clear();
  const plain = await mount({});
  assert.equal(document.querySelector('.dp-only-matching') === null, true, 'no switch');
  await act(async () => plain.unmount());
  const root = await mount({ tree: [sampleNode('title', 'title', 'Words', 0)], accepts: 'number' });
  const empty = document.querySelector('.dp-empty-fit');
  assert.match(empty.textContent, /Nothing here takes a number/);
  await click(empty.querySelector('button'));
  assert.ok(rowOf('title'), 'Show all shows the full tree');
  await act(async () => root.unmount());
});

test('Astro’s sampled image is one image row, read by its file name, picked as the image, its fields beneath', async () => {
  const node = sampleNode('hero', 'hero', HERO, 0);
  assert.equal(node.kind, 'image');
  assert.equal(node.preview, 'dogs.webp');
  assert.equal(node.imageAddress, HERO.src);
  assert.deepEqual(
    node.children.map((child) => child.key),
    ['src', 'width', 'height', 'format'],
  );
  const address = node.children[0];
  assert.equal(address.kind, 'image url');
  assert.equal(address.preview, '"dogs.webp"', 'the file name, not the /@fs address');
  assert.equal(address.imageAddress, HERO.src);
  sessionStorage.clear();
  const picks = [];
  const root = await mount({ tree: [node], accepts: 'image', onPick: (picked) => picks.push(picked) });
  await click(rowOf('hero'));
  assert.deepEqual(picks, ['hero']);
  await act(async () => root.unmount());
});

test('imageAddressSpec: a dev server address names the project file from the file being edited', () => {
  const site = { projectPath: '/Users/me/site', fromFile: '/Users/me/site/src/pages/index.astro' };
  assert.equal(imageAddressSpec(HERO.src, site), '../assets/dogs.webp');
  assert.equal(imageAddressSpec('/src/assets/cat%20face.png', { ...site, fromFile: 'src/components/Card.astro' }), '../assets/cat face.png');
  assert.equal(imageAddressSpec('/@fs/Users/other/x.webp', site), undefined, 'another project’s file');
  assert.equal(imageAddressSpec('https://cdn.test/a.webp', site), undefined, 'a web address');
  assert.equal(imageAddressSpec(HERO.src, { projectPath: undefined, fromFile: undefined }), undefined, 'no project open');
});
