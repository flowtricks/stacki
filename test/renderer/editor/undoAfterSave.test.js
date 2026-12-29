// Goal: an Undo pressed the moment a save has landed changes the page the editor holds, not only the file. A save's answer
// reaches the page twice: at once through a ref, then as React's own state, another object holding the same page. Undo
// started from the first and installed its result only over that very object, so in the moments between, the file went back
// and the editor kept the undone text: canvas text then refused to open until the page was read again.
// Method: main's real page handlers over a temporary project write an edit; the real undo hook (useStepEdits) then runs with
// a ref and a React state that are two objects. Negative space: an edit made while the undo ran keeps its page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test/undo-after-save');
fs.mkdirSync(buildDirectory, { recursive: true });
const output = path.join(buildDirectory, 'undo-after-save.js');
esbuild.buildSync({
  stdin: {
    contents: `
      export { useStepEdits } from './src/app/state/appHistory';
      export { toEditorPageState } from './src/editor/pageState';
      export { saveStateEdited } from './src/editor/saveState';
      export { parsePageDiskRead, parsePageEditResult } from './shared/ipc/pageSave';
    `,
    resolveDir: repoPath('.'),
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty', '.woff2': 'empty' },
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'getComputedStyle', 'localStorage']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const app = require(output);

const BEFORE = '<h1>Before</h1>\n';
const AFTER = '<h1>After</h1>\n';

// A page whose file was just written, and the undo hook over it; `during` runs once main has reverted the file.
async function undone(context, during) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-undo-after-save-'));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(root, 'user'));
  fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{"astro":"*"}}');
  const pagePath = path.join(root, 'src/pages/index.astro');
  fs.writeFileSync(pagePath, BEFORE);
  const { mainHarness } = await import('../../helpers/mainHarness.ts');
  const harness = mainHarness(path.join(root, 'user'));
  const read = async () => app.toEditorPageState(app.parsePageDiskRead(await harness.invoke('page:read', pagePath)));
  const before = await read();
  const edit = { tag: 'revert', hunks: [{ span: { start: 4, end: 10 }, text: 'After' }] };
  const written = app.parsePageEditResult(await harness.invoke('page:edit', { pagePath, authoredChecksum: before.save.checksum, edit }));
  assert.equal(fs.readFileSync(pagePath, 'utf8'), AFTER, `the fixture edit is written: ${JSON.stringify(written)}`);
  const saved = await read();

  let shown = { ...saved, save: { ...saved.save } }; // React's object for the page the ref below also holds.
  const setPageState = (next) => {
    shown = typeof next === 'function' ? next(shown) : next;
  };
  window.avb = {
    platform: process.platform,
    editPage: async (request) => {
      const reply = await harness.invoke('page:edit', request);
      during?.(setPageState);
      return reply;
    },
  };
  const historyRef = { current: { past: [], future: [], lastPush: 0, lastKey: undefined } };
  let steps;
  const Host = () => {
    steps = app.useStepEdits(
      {
        autosave: async () => undefined,
        editDrafts: { empty: () => true },
        historyRef,
        showToast: (message) => assert.fail(`no toast: ${message}`),
      },
      {
        canvasPathForRef: { current: () => undefined },
        pageStateRef: { current: { currentPage: { kind: 'file', path: pagePath, name: 'index' }, pageState: saved } },
        setPageState,
        setSelectedId: () => undefined,
      },
    );
    return undefined;
  };
  const reactRoot = createRoot(document.getElementById('root'));
  context.after(async () => {
    await act(async () => reactRoot.unmount());
    harness.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  await act(async () => reactRoot.render(React.createElement(Host)));
  const applied = [{ checksum: written.value.checksum, inverse: written.value.inverse }];
  await act(async () => steps.stepEdits({ kind: 'edits', record: { outcome: { tag: 'applied', applied } } }, 'undo'));
  return { file: fs.readFileSync(pagePath, 'utf8'), page: shown.source };
}

test('Undo right after a save puts the old text back in the file and in the page the editor holds', async (context) => {
  assert.deepEqual(await undone(context), { file: BEFORE, page: BEFORE });
});

test('an edit made while the undo ran keeps its page', async (context) => {
  const newer = '<h1>Newer</h1>\n';
  const during = (setPageState) => setPageState((page) => ({ ...page, source: newer, save: app.saveStateEdited(page.save) }));
  assert.deepEqual(await undone(context, during), { file: BEFORE, page: newer });
});
