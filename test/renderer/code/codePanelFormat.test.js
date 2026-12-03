// Goal: the Code panel formats the page's code by hand, and only its code. Shift+Option+F while the editor has the
// cursor, or Format in the right-click menu, asks the project's formatter and puts the answer in as a typed edit
// (the panel's onChange, the path every keystroke takes); nothing formats on its own, since the page saves itself as it
// is typed. A page outside the project (no `format`) offers no Format, and the keys then do nothing to it.
// Method: the real CodePanel bundled with esbuild and mounted in jsdom inside an owner that keeps the source in state,
// as the shell does, over a fake `window.avb` whose replies go through the real boundary parsers. Keys and right
// clicks go to the editor's content as a person's would; the test waits for what it reads.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

/** Waits until `read` gives something, and returns it. */
const present = (what, read) => waitFor({ what, read, until: (value) => value !== undefined && value !== null && value !== false });

const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
// A Mac, as CodeMirror reads it when it loads: there a keymap never matches Option with a letter, so the shortcut must not
// depend on one.
Object.defineProperty(dom.window.navigator, 'platform', { value: 'MacIntel', configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
for (const name of [
  'Element',
  'HTMLElement',
  'Node',
  'Text',
  'Range',
  'MutationObserver',
  'getComputedStyle',
  'KeyboardEvent',
  'MouseEvent',
  'Event',
  'Window',
]) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.ResizeObserver = global.ResizeObserver;
dom.window.HTMLElement.prototype.scrollIntoView = () => undefined;
dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
global.IS_REACT_ACT_ENVIRONMENT = true;

const SOURCE = '<div   class="a"  >Hi</div>\n';
const FORMATTED = '<div class="a">Hi</div>\n';
// As a Mac sends ⇧⌥F: Option turns the key into Ï, and only the physical key code still names F.
const FORMAT = { key: 'Ï', code: 'KeyF', keyCode: 70, shiftKey: true, altKey: true };

const main = { asked: [] };
dom.window.avb = {
  platform: 'darwin',
  codeFormat: async (payload) => {
    main.asked.push(payload);
    return { kind: 'formatted', text: FORMATTED };
  },
};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

let modules;
test.before(async () => {
  const outfile = repoPath('node_modules/.stacki-test/code-panel-format.cjs');
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  await esbuild.build({
    stdin: {
      contents: [`export { default as CodePanel } from './src/features/code/CodePanel';`, `export { EditorView } from '@codemirror/view';`].join('\n'),
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
    loader: { '.css': 'empty', '.svg': 'empty', '.png': 'empty' },
    logLevel: 'silent',
  });
  modules = require(outfile);
});

async function mount(context, options) {
  main.asked = [];
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const toasts = [];
  const edits = [];
  function Owner() {
    const [source, setSource] = React.useState(SOURCE);
    return React.createElement(modules.CodePanel, {
      source,
      relativePath: 'src/pages/index.astro',
      model: undefined,
      selectedId: undefined,
      onChange: (next) => {
        edits.push(next);
        setSource(next);
      },
      onSelect: () => {},
      onOpenComponent: () => {},
      format: options.format ? { projectPath: '/site', path: 'src/pages/index.astro', notify: (message, kind) => toasts.push({ message, kind }) } : undefined,
    });
  }
  await act(async () => root.render(React.createElement(Owner)));
  context.after(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const content = await present('the editor', () => host.querySelector('.cm-content'));
  const view = modules.EditorView.findFromDOM(host.querySelector('.cm-editor'));
  return {
    content,
    edits,
    text: () => view.state.doc.toString(),
    press: () => act(async () => content.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...FORMAT }))),
    rightClick: () =>
      act(async () => content.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }))),
    settle: () => act(async () => new Promise((resolve) => setImmediate(resolve))),
  };
}

const formatRow = () => [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent.includes('Format'));

test('Shift+Option+F formats the page code as a typed edit', async (context) => {
  const panel = await mount(context, { format: true });
  await panel.press();
  await present('the formatted code', () => panel.text() === FORMATTED);
  assert.deepEqual(main.asked, [{ projectPath: '/site', path: 'src/pages/index.astro', text: SOURCE }]);
  assert.equal(panel.edits.at(-1), FORMATTED, 'the formatted code reaches the page as an edit');
});

test('Format in the right-click menu formats the page code', async (context) => {
  const panel = await mount(context, { format: true });
  await panel.rightClick();
  const row = await present('the Format row', formatRow);
  await act(async () => row.click());
  await present('the formatted code', () => panel.text() === FORMATTED);
});

test('a page outside the project offers no Format and the keys format nothing', async (context) => {
  const panel = await mount(context, { format: false });
  await panel.rightClick();
  await panel.settle();
  assert.equal(formatRow(), undefined, 'no Format row');
  await panel.press();
  await panel.settle();
  assert.deepEqual(main.asked, []);
  assert.deepEqual(
    panel.edits.filter((edit) => edit === FORMATTED),
    [],
  );
});
