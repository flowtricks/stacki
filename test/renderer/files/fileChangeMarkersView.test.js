// Goal: the Files editor marks every change since the last commit as soon as the file opens, whether the committed
// text arrives before the editor exists or after it, and not only the edits typed afterwards; a click on a marker
// opens the panel and Escape closes it; a committed text that is taken away removes every marker. Revert is safe to
// press by mistake: for every kind of change (modified, added at the top, middle and end, deleted at the top, middle
// and end) it puts back exactly the committed lines, one undo takes the whole revert back, one redo applies it again,
// and the markers follow each step. Undo works by both ways the app delivers it: the keyboard shortcut CodeMirror
// binds, and the browser's own undo, which the app's Edit menu sends (webContents.undo, a `historyUndo` input event).
// A revert typed straight after other text is its own undo step, and focus is back in the editor once it is done.
// Method: the real extension (fileChangeMarkers.ts) bundled with esbuild and mounted in a CodeMirror view in jsdom, as
// codeChips.test.js mounts its own, beside the history extension and keymap the app's editors carry (basicSetup).
// The view's text already differs from the committed one when it is made, as a file with uncommitted work does; the
// test waits (test/helpers/waitFor.js) until the gutter draws its markers or the panel is published.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
// Node has a `navigator` of its own, a getter that ignores plain assignment, and CodeMirror reads the platform from it
// to decide what `Mod` means: ⌘ on a Mac, Ctrl elsewhere. Pinning a Mac makes ⌘Z and ⇧⌘Z mean the same on every runner.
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
  'InputEvent',
  'Event',
  'Window',
]) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
dom.window.Range.prototype.getClientRects = () => [];
dom.window.Range.prototype.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0 });

let markers;
before(async () => {
  const output = repoPath('node_modules/.stacki-test/file-change-markers.cjs');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  await build({
    stdin: {
      contents: `
        export { createFileChangeBridge } from './src/features/files/fileChangeMarkers';
        export { EditorView, keymap } from '@codemirror/view';
        export { EditorState } from '@codemirror/state';
        export { history, historyKeymap } from '@codemirror/commands';
      `,
      resolveDir: ROOT,
      loader: 'ts',
    },
    outfile: output,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  markers = require(output);
});

const lines = (...each) => each.join('\n');
const COMMITTED = lines('<div>', '  <p maxWidth={44}>One</p>', '  <p maxWidth={44}>Two</p>', '</div>', '');
const CURRENT = lines('<div>', '  <p maxWidth={45}>One</p>', '  <p maxWidth={45}>Two</p>', '  <p>New</p>', '</div>', '');

/** An editor as the app makes one: undo history and its keys, then the change markers. */
function mount(context, bridge, text) {
  const parent = document.createElement('div');
  document.body.append(parent);
  const extensions = [markers.history(), markers.keymap.of(markers.historyKeymap), bridge.extension];
  const view = new markers.EditorView({ parent, state: markers.EditorState.create({ doc: text, extensions }) });
  context.after(() => {
    view.destroy();
    parent.remove();
  });
  return view;
}

const drawn = (view) => [...view.dom.querySelectorAll('.cm-file-change')].map((element) => element.className.replace('cm-file-change ', ''));

/** Waits until the gutter draws `count` markers: the bridge compares in a later task, never in the call itself. */
const markersDrawn = (view, count) => waitFor({ what: `${count} change markers`, read: () => drawn(view), until: (found) => found.length === count });

const panelPublished = (bridge) => waitFor({ what: 'the published panel', read: () => bridge.panel(), until: (published) => published !== undefined });
const panelClosed = (bridge) => waitFor({ what: 'the closed panel', read: () => bridge.panel(), until: (published) => published === undefined });

/** Clicks the gutter on `line` and waits for the panel. */
async function openChangeAt(view, bridge, line) {
  const gutter = view.dom.querySelector('.cm-file-changes');
  assert.ok(gutter, 'the change gutter is drawn');
  // Nothing is laid out in jsdom, so a marker's own box is empty: the click goes to the gutter itself, which then
  // reads its height, aimed at the line by the editor's own height map.
  const block = view.lineBlockAt(view.state.doc.line(line).from);
  const clientY = view.documentTop + block.top + Math.floor(block.height / 2);
  gutter.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, button: 0, clientY }));
  return panelPublished(bridge);
}

/** The browser's own undo or redo, as the app's Edit menu delivers it to a focused editor. */
function nativeHistory(view, inputType) {
  view.contentDOM.dispatchEvent(new dom.window.InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true }));
}

/** ⌘Z or ⇧⌘Z, the keys a person presses on a Mac; CodeMirror's keymap reads `Mod` as ⌘ in this view too. */
function shortcut(view, { shift }) {
  view.contentDOM.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: shift, bubbles: true, cancelable: true }));
}

const text = (view) => view.state.doc.toString();

test('uncommitted work is marked as soon as the committed text arrives, with nothing typed', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const view = mount(context, bridge, CURRENT);
  bridge.setCommitted(COMMITTED);
  assert.deepEqual(await markersDrawn(view, 3), [
    'cm-file-change-modified cm-file-change-line',
    'cm-file-change-modified cm-file-change-line',
    'cm-file-change-modified cm-file-change-line',
  ]);
});

test('a committed text read before the editor exists marks the editor when it is made', async (context) => {
  const bridge = markers.createFileChangeBridge();
  bridge.setCommitted(COMMITTED);
  const view = mount(context, bridge, CURRENT);
  assert.equal((await markersDrawn(view, 3)).length, 3);
});

test('a click on a marker opens the panel under its change, and Escape closes it', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const view = mount(context, bridge, CURRENT);
  bridge.setCommitted(COMMITTED);
  await markersDrawn(view, 3);
  const panel = await openChangeAt(view, bridge, 2);
  assert.equal(panel.kind, 'modified');
  assert.deepEqual(
    panel.rows.filter((row) => row.kind !== 'context').map((row) => [row.kind, row.text.trim()]),
    [
      ['deleted', '<p maxWidth={44}>One</p>'],
      ['deleted', '<p maxWidth={44}>Two</p>'],
      ['added', '<p maxWidth={45}>One</p>'],
      ['added', '<p maxWidth={45}>Two</p>'],
      ['added', '<p>New</p>'],
    ],
  );
  assert.ok(view.dom.contains(panel.host), 'the panel sits in the editor');
  view.contentDOM.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await panelClosed(bridge);
});

test('taking the committed text away removes every marker', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const view = mount(context, bridge, CURRENT);
  bridge.setCommitted(COMMITTED);
  await markersDrawn(view, 3);
  bridge.setCommitted(undefined);
  assert.deepEqual(await markersDrawn(view, 0), []);
});

// One change of each kind against the same committed text. `line` is where its marker is clicked; `count` is how many
// markers it draws (a deletion draws one wedge).
const BASE = lines('a', 'b', 'c', 'd', 'e', '');
const KINDS = [
  { name: 'modified lines', current: lines('a', 'B', 'C', 'd', 'e', ''), line: 2, kind: 'modified', count: 2 },
  { name: 'lines added at the top', current: lines('new 1', 'new 2', 'a', 'b', 'c', 'd', 'e', ''), line: 1, kind: 'added', count: 2 },
  { name: 'a line added in the middle', current: lines('a', 'b', 'new', 'c', 'd', 'e', ''), line: 3, kind: 'added', count: 1 },
  { name: 'a line added at the end', current: lines('a', 'b', 'c', 'd', 'e', 'new', ''), line: 6, kind: 'added', count: 1 },
  { name: 'lines deleted from the top', current: lines('c', 'd', 'e', ''), line: 1, kind: 'deleted', count: 1 },
  { name: 'lines deleted from the middle', current: lines('a', 'd', 'e', ''), line: 1, kind: 'deleted', count: 1 },
  { name: 'lines deleted from the end', current: lines('a', 'b', 'c', ''), line: 3, kind: 'deleted', count: 1 },
];

for (const each of KINDS) {
  test(`${each.name}: revert puts back the committed lines, undo takes it back, redo applies it again`, async (context) => {
    const bridge = markers.createFileChangeBridge();
    const view = mount(context, bridge, each.current);
    bridge.setCommitted(BASE);
    await markersDrawn(view, each.count);
    const panel = await openChangeAt(view, bridge, each.line);
    assert.equal(panel.kind, each.kind);

    panel.revert();
    assert.equal(text(view), BASE, 'revert gives back exactly the committed text');
    await panelClosed(bridge);
    await markersDrawn(view, 0);

    nativeHistory(view, 'historyUndo');
    assert.equal(text(view), each.current, 'one undo takes the whole revert back');
    await markersDrawn(view, each.count);

    nativeHistory(view, 'historyRedo');
    assert.equal(text(view), BASE, 'one redo applies the revert again');
    await markersDrawn(view, 0);
  });
}

test('the keyboard shortcuts undo and redo a revert as the menu does', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const view = mount(context, bridge, CURRENT);
  bridge.setCommitted(COMMITTED);
  await markersDrawn(view, 3);
  (await openChangeAt(view, bridge, 2)).revert();
  assert.equal(text(view), COMMITTED);
  shortcut(view, { shift: false });
  assert.equal(text(view), CURRENT, '⌘Z takes the revert back');
  shortcut(view, { shift: true });
  assert.equal(text(view), COMMITTED, '⇧⌘Z applies it again');
  shortcut(view, { shift: false });
  assert.equal(text(view), CURRENT, 'and ⌘Z takes it back once more');
  await markersDrawn(view, 3);
});

test('a revert right after typing is its own undo step: undo takes back the revert and keeps the typing', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const current = lines('a', 'B', 'c', 'd', 'e', '');
  const view = mount(context, bridge, current);
  bridge.setCommitted(BASE);
  await markersDrawn(view, 1);
  const panel = await openChangeAt(view, bridge, 2);
  // Typed on line 5, an instant before the revert (well inside the history's grouping delay), and two unchanged lines
  // away from the change, so the typing is a change of its own.
  view.dispatch({ changes: { from: view.state.doc.line(5).to, insert: ' typed' }, userEvent: 'input.type' });
  const typed = text(view);
  panel.revert();
  assert.equal(text(view), lines('a', 'b', 'c', 'd', 'e typed', ''), 'the revert leaves the typing alone');
  nativeHistory(view, 'historyUndo');
  assert.equal(text(view), typed, 'the first undo takes back only the revert');
  nativeHistory(view, 'historyUndo');
  assert.equal(text(view), current, 'the second undo takes back the typing');
});

test('typing on a line touching a change makes it part of that change, so the revert takes it back too', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const current = lines('a', 'B', 'c', 'd', 'e', '');
  const view = mount(context, bridge, current);
  bridge.setCommitted(BASE);
  await markersDrawn(view, 1);
  const panel = await openChangeAt(view, bridge, 2);
  // The panel was opened before the typing: the revert compares again first, so it acts on the lines as they are now.
  view.dispatch({ changes: { from: view.state.doc.line(3).to, insert: ' typed' }, userEvent: 'input.type' });
  panel.revert();
  assert.equal(text(view), BASE, 'lines 2 and 3 are one change now, and both come back');
  nativeHistory(view, 'historyUndo');
  assert.equal(text(view), lines('a', 'B', 'c typed', 'd', 'e', ''), 'undo gives back both, typing included');
});

test('with two changes, reverting one and undoing it never touches the other', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const current = lines('A', 'b', 'c', 'd', 'E', '');
  const view = mount(context, bridge, current);
  bridge.setCommitted(BASE);
  await markersDrawn(view, 2);
  const panel = await openChangeAt(view, bridge, 5);
  assert.equal(panel.index, 1);
  assert.equal(panel.count, 2);
  panel.revert();
  assert.equal(text(view), lines('A', 'b', 'c', 'd', 'e', ''), 'only the second change is reverted');
  await markersDrawn(view, 1);
  nativeHistory(view, 'historyUndo');
  assert.equal(text(view), current);
  await markersDrawn(view, 2);
});

test('after a revert, focus is back in the editor, where the menu’s undo is sent', async (context) => {
  const bridge = markers.createFileChangeBridge();
  const view = mount(context, bridge, CURRENT);
  bridge.setCommitted(COMMITTED);
  await markersDrawn(view, 3);
  const panel = await openChangeAt(view, bridge, 2);
  const outside = document.createElement('button');
  document.body.append(outside);
  context.after(() => outside.remove());
  outside.focus();
  assert.equal(document.activeElement, outside, 'focus starts outside the editor, as after a click on a panel button');
  panel.revert();
  assert.equal(view.hasFocus, true, 'the revert hands focus back to the editor');
});
