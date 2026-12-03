// Goal: the Files editor's Format follows the person's choices. Shift+Option+F, while the editor has the cursor, and
// Format in its right-click menu format the open text without saving it, and say so when there is nothing to do; the
// same keys pressed elsewhere in the frame ask nothing. Cmd+S saves the text as written while Format on save is off and asks
// Prettier nothing; with it on, the text is formatted first and the formatted text is what is written; when Prettier
// cannot format it, the save still happens, as written, with a warning that names why. Saves from the canvas never
// pass through this editor (FileEditorView shows the page editor instead), so they are never formatted.
// Method: the real FileEditorView bundled with esbuild and mounted in jsdom over a fake `window.avb` whose replies go
// through the real boundary parsers: one text file on a fake disk, a Prettier answer set per test, and the preference
// set per test. Keys are pressed on the editor's content as a person presses them; the test waits for what it reads.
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

const CHECKSUM = 'a'.repeat(64);
const WRITTEN = 'b'.repeat(64);
const SOURCE = "const a='x'\n";
const FORMATTED = 'const a = "x";\n';

// The fake main process: one file, the Prettier answer and the preference the test sets, and what was asked.
const main = { formatOnSave: false, answer: { kind: 'formatted', text: FORMATTED }, formatted: [], written: [] };
dom.window.avb = {
  platform: 'darwin',
  readFile: async () => ({ ok: true, value: { kind: 'text', text: SOURCE, checksum: CHECKSUM, byteOrderMark: false, sizeBytes: SOURCE.length } }),
  writeFile: async ({ text }) => {
    main.written.push(text);
    return { ok: true, value: { checksum: WRITTEN } };
  },
  codeFormat: async ({ text }) => {
    main.formatted.push(text);
    return main.answer;
  },
  settings: async () => ({
    sound: false,
    usageCountsEnabled: false,
    appsPersonHidden: false,
    aiAskBeforeTrust: false,
    aiTrackChanges: false,
    aiReviewChanges: false,
    codeChips: false,
    showServerStatus: false,
    formatOnSave: main.formatOnSave,
  }),
  fileGitStatus: async () => ({ kind: 'none' }),
  fileCommittedText: async () => ({ kind: 'none' }),
  watchFiles: async ({ directories }) => ({ watching: directories.length }),
  onFilesChanged: () => () => {},
  onFilesCloseRequested: () => () => {},
  guardFilesClose: async () => ({}),
  allowFilesClose: async () => ({}),
};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

let modules;
test.before(async () => {
  const outfile = repoPath('node_modules/.stacki-test/files-format-document.cjs');
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  await esbuild.build({
    stdin: {
      contents: [`export { default as FileEditorView } from './src/features/files/FileEditorView';`, `export { EditorView } from '@codemirror/view';`].join(
        '\n',
      ),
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

async function open(context, settings) {
  Object.assign(main, { formatOnSave: false, answer: { kind: 'formatted', text: FORMATTED }, formatted: [], written: [] }, settings);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const toasts = [];
  await act(async () =>
    root.render(
      React.createElement(modules.FileEditorView, {
        projectPath: '/site',
        platform: 'darwin',
        path: 'src/a.js',
        hidden: false,
        showToast: (message, kind) => toasts.push({ message, kind }),
        liveEditor: undefined,
      }),
    ),
  );
  context.after(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const content = await present('the editor', () => host.querySelector('.cm-content'));
  const view = modules.EditorView.findFromDOM(host.querySelector('.cm-editor'));
  const text = () => view.state.doc.toString();
  await present('the file text in the editor', () => text() === SOURCE);
  const press = (init) => act(async () => content.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
  return { view, content, text, toasts, press, settle: () => act(async () => new Promise((resolve) => setImmediate(resolve))) };
}

const SAVE = { key: 's', code: 'KeyS', metaKey: true };
// As a Mac sends ⇧⌥F: Option turns the key into Ï, and only the physical key code still names F.
const FORMAT = { key: 'Ï', code: 'KeyF', keyCode: 70, shiftKey: true, altKey: true };

test('Shift+Option+F formats the open text and does not save it', async (context) => {
  const editor = await open(context, {});
  await editor.press(FORMAT);
  await present('the formatted text in the editor', () => editor.text() === FORMATTED);
  assert.deepEqual(main.formatted, [SOURCE], 'Prettier saw the text as it was');
  await editor.settle();
  assert.deepEqual(main.written, [], 'formatting by hand writes nothing');
});

test('Format in the right-click menu formats like the shortcut', async (context) => {
  const editor = await open(context, {});
  await act(async () => editor.content.dispatchEvent(new dom.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })));
  const item = await present('the Format row', () => [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent.includes('Format')));
  await act(async () => item.click());
  await present('the formatted text in the editor', () => editor.text() === FORMATTED);
});

test('the shortcut acts only while the editor has the cursor', async (context) => {
  const editor = await open(context, {});
  const header = editor.content.closest('.files-editor-frame').querySelector('.files-editor-save');
  await act(async () => header.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...FORMAT })));
  await editor.settle();
  assert.deepEqual(main.formatted, [], 'a key pressed outside the code asks the formatter nothing');
  assert.equal(editor.text(), SOURCE);
});

test('a format with nothing to do says so', async (context) => {
  const editor = await open(context, { answer: { kind: 'no-prettier' } });
  await editor.press(FORMAT);
  await present('a notice', () => editor.toasts.at(-1));
  assert.equal(editor.toasts.at(-1).kind, 'info');
  assert.equal(editor.text(), SOURCE);
});

test('with Format on save off, Cmd+S writes the text as written and asks Prettier nothing', async (context) => {
  const editor = await open(context, { formatOnSave: false });
  await act(async () => editor.view.dispatch({ changes: { from: SOURCE.length, insert: 'a;\n' } }));
  await editor.press(SAVE);
  await present('a save', () => main.written.at(-1));
  assert.deepEqual(main.written, [`${SOURCE}a;\n`]);
  assert.deepEqual(main.formatted, []);
});

test('with Format on save on, Cmd+S writes the formatted text', async (context) => {
  const editor = await open(context, { formatOnSave: true });
  await act(async () => editor.view.dispatch({ changes: { from: 0, insert: ' ' } }));
  await editor.press(SAVE);
  await present('a save', () => main.written.at(-1));
  assert.deepEqual(main.formatted, [` ${SOURCE}`]);
  assert.deepEqual(main.written, [FORMATTED], 'the formatted text is what is written');
  assert.equal(editor.text(), FORMATTED);
});

test('when Prettier cannot format, the save still happens as written, with a warning', async (context) => {
  const editor = await open(context, { formatOnSave: true, answer: { kind: 'syntax', message: 'Unexpected token', line: 1 } });
  await act(async () => editor.view.dispatch({ changes: { from: 0, insert: ' ' } }));
  await editor.press(SAVE);
  await present('a save', () => main.written.at(-1));
  assert.deepEqual(main.written, [` ${SOURCE}`]);
  const warning = editor.toasts.find((toast) => toast.kind === 'warning');
  assert.ok(warning, 'a warning says the file was saved as written');
  assert.match(warning.message, /line 1/);
});
