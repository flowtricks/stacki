// Goal: the Files panel's Open in canvas is offered for exactly the `.astro` files the canvas has a place for, and each
// opens in the right place (src/app/shell/filesCanvasTarget.ts): a component in the component canvas, a layout as the
// edited document, a page as the open page. Everything else gets no action: a `.ts` or `.css` file, a folder, an
// `.astro` file the scan does not list, a package's component, and any file while no project is open.
//
// Method: bundle the real resolver, hand it a fixed scan (one page, one component, one layout listed as a layout, one
// component the scan marks as a layout, one package component) and ask it about project-relative paths, valid and
// invalid. Case folding is checked both ways: macOS ignores case, Linux does not. The root path is a programmer error,
// and the test pins its assertion message.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/files-canvas-target.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  entryPoints: [repoPath('src/app/shell/filesCanvasTarget.ts')],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const { filesCanvasTargetOf } = require(output);

const PROJECT = '/fixture/site';
const page = { path: `${PROJECT}/src/pages/index.astro`, name: 'index.astro', route: '/' };
const markdownPage = { path: `${PROJECT}/src/pages/notes.md`, name: 'notes.md', route: '/notes' };
const button = {
  path: `${PROJECT}/src/components/wrapper/ButtonWrapper.astro`,
  file: 'src/components/wrapper/ButtonWrapper.astro',
  name: 'ButtonWrapper',
  folder: 'wrapper',
};
// From an older host: no `file`, matched by its absolute path.
const card = { path: `${PROJECT}/src/components/Card.astro`, name: 'Card', folder: '' };
const layout = { path: `${PROJECT}/src/layouts/Base.astro`, file: 'src/layouts/Base.astro', name: 'Base', folder: '', isLayout: true };
const markedLayout = { path: `${PROJECT}/src/components/Shell.astro`, file: 'src/components/Shell.astro', name: 'Shell', folder: '', isLayout: true };
const packaged = {
  path: `${PROJECT}/node_modules/kit/Badge.astro`,
  name: 'Badge',
  folder: '',
  origin: { kind: 'package', packageName: 'kit', specifier: 'kit/Badge.astro' },
};
const scan = { pages: [page, markdownPage], layouts: [layout], components: [button, card, markedLayout, packaged] };
const place = { scan, projectPath: PROJECT, platform: 'darwin' };

test('a component opens in the component canvas', () => {
  assert.deepEqual(filesCanvasTargetOf(place, 'src/components/wrapper/ButtonWrapper.astro'), { kind: 'component', component: button });
});

test('a component without a project-relative file is found by its absolute path', () => {
  assert.deepEqual(filesCanvasTargetOf(place, 'src/components/Card.astro'), { kind: 'component', component: card });
});

test('a layout opens as the edited document, whether listed as a layout or marked as one', () => {
  assert.deepEqual(filesCanvasTargetOf(place, 'src/layouts/Base.astro'), { kind: 'layout', component: layout });
  assert.deepEqual(filesCanvasTargetOf(place, 'src/components/Shell.astro'), { kind: 'layout', component: markedLayout });
});

test('an .astro page opens as the open page', () => {
  assert.deepEqual(filesCanvasTargetOf(place, 'src/pages/index.astro'), { kind: 'page', page });
});

test('files that are not .astro get no action: .ts, .css, a markdown page, a folder', () => {
  for (const each of ['src/lib/data.ts', 'src/styles/global.css', 'src/pages/notes.md', 'src/components', 'src/components/wrapper']) {
    assert.equal(filesCanvasTargetOf(place, each), undefined, each);
  }
});

test('an .astro file the scan does not list, and a package component, get no action', () => {
  assert.equal(filesCanvasTargetOf(place, 'src/components/Missing.astro'), undefined);
  assert.equal(filesCanvasTargetOf(place, 'node_modules/kit/Badge.astro'), undefined);
});

test('no project open: nothing opens on the canvas', () => {
  const closed = { scan, projectPath: '', platform: 'darwin' };
  assert.equal(filesCanvasTargetOf(closed, 'src/components/wrapper/ButtonWrapper.astro'), undefined);
  assert.equal(filesCanvasTargetOf(closed, 'src/pages/index.astro'), undefined);
});

test('case is ignored where the file system ignores it, and kept on Linux', () => {
  assert.deepEqual(filesCanvasTargetOf(place, 'SRC/components/card.astro'), { kind: 'component', component: card });
  assert.equal(filesCanvasTargetOf({ ...place, platform: 'linux' }, 'SRC/components/card.astro'), undefined);
  assert.deepEqual(filesCanvasTargetOf({ ...place, platform: 'linux' }, 'src/components/Card.astro'), { kind: 'component', component: card });
});

test('Windows paths are matched with their own separators', () => {
  const windows = { path: 'C:\\site\\src\\components\\Card.astro', name: 'Card', folder: '' };
  const target = filesCanvasTargetOf(
    { scan: { pages: [], layouts: [], components: [windows] }, projectPath: 'C:\\site', platform: 'win32' },
    'src/components/Card.astro',
  );
  assert.deepEqual(target, { kind: 'component', component: windows });
});

test('the project root is not a file: asking about it is a programmer error', () => {
  assert.throws(() => filesCanvasTargetOf(place, ''), /Assertion failed: filesCanvasTargetOf: the project root is a folder, not a file/);
});
