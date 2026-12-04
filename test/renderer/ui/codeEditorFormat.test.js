// Goal: the CodeEditor handle the Files editor formats through (replaceSource) applies a formatted text as one edit
// of only the lines that changed: the caret on an unchanged line stays where it was, one undo gives back exactly the
// text from before the format, and the owner is told the new source byte for byte, even when Prettier changes the
// width of the indentation, which the editor's tab view shows the same way. The same text is no edit at all.
// Method: the real CodeEditor bundled with esbuild and mounted in jsdom through React, inside a small owner that keeps
// the source in state as the Files editor does; the handle is called as Format calls it, and undo is CodeMirror's own
// command on the mounted view.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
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
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });
global.IS_REACT_ACT_ENVIRONMENT = true;

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

let editor;
before(async () => {
  const output = repoPath('node_modules/.stacki-test/code-editor-format.cjs');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await build({
    stdin: {
      contents: `
        export { default as CodeEditor } from './src/ui/CodeEditor';
        export { EditorView } from '@codemirror/view';
        export { undo } from '@codemirror/commands';
      `,
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile: output,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    loader: { '.css': 'empty' },
    // One React for the bundle and the test, or hooks find no renderer.
    external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
    logLevel: 'silent',
  });
  editor = require(output);
});

/** An owner that keeps the source in state, as the Files editor does, and records every change it is told. */
async function mount(context, source) {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const handle = { current: undefined };
  const told = [];
  function Owner() {
    const [value, setValue] = React.useState(source);
    return React.createElement(editor.CodeEditor, {
      language: 'javascript',
      value,
      handle,
      onChange: (text) => {
        told.push(text);
        setValue(text);
      },
    });
  }
  await act(async () => root.render(React.createElement(Owner)));
  context.after(() => act(() => root.unmount()));
  const view = editor.EditorView.findFromDOM(container.querySelector('.cm-editor'));
  assert.ok(view, 'the editor is mounted');
  assert.ok(handle.current, 'the handle is set while the editor is mounted');
  return { view, handle, told };
}

test('a format replaces only the changed lines, keeps the caret, and one undo takes it back', async (context) => {
  const before = "const a = 1;\nconst b='x'\nconst c = 3;\n";
  const after = 'const a = 1;\nconst b = "x";\nconst c = 3;\n';
  const { view, handle, told } = await mount(context, before);
  const caret = before.indexOf('c = 3');
  await act(async () => view.dispatch({ selection: { anchor: caret } }));
  let replaced;
  await act(async () => {
    replaced = handle.current.applyFormatted(after);
  });
  assert.equal(replaced, true);
  assert.equal(view.state.doc.toString(), after);
  assert.equal(told.at(-1), after, 'the owner is told the formatted source');
  assert.equal(view.state.selection.main.head, after.indexOf('c = 3'), 'the caret stays on its unchanged line');
  await act(async () => editor.undo(view));
  assert.equal(view.state.doc.toString(), before, 'one undo gives back the text from before the format');
  assert.equal(told.at(-1), before);
});

test('the same text is no edit', async (context) => {
  const source = 'const a = 1;\n';
  const { view, handle, told } = await mount(context, source);
  let replaced;
  await act(async () => {
    replaced = handle.current.applyFormatted(source);
  });
  assert.equal(replaced, false);
  assert.deepEqual(told, []);
  assert.equal(editor.undo(view), false, 'nothing to undo');
});

test('a change of indentation width reaches the owner byte for byte', async (context) => {
  const before = 'if (a) {\n    b();\n}\nlet c=1\n';
  const after = 'if (a) {\n  b();\n}\nlet c = 1;\n';
  const { handle, told } = await mount(context, before);
  let replaced;
  await act(async () => {
    replaced = handle.current.applyFormatted(after);
  });
  assert.equal(replaced, true);
  assert.equal(told.at(-1), after, 'the four-space indent became two spaces, as Prettier wrote it');
});
