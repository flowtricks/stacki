// Goal: a page edit redraws only the Navigator rows whose node changed (the edited node and its ancestors), never
// the rest of a large page; a change to what every row draws from (the selection, a fold) still reaches the rows it
// affects, and only there; and a row that did not redraw still acts on the current page when pressed.
// Method: the real StructurePanel bundled with esbuild and mounted in jsdom over a page of many sections, with the
// row's status badge (NodeStatus.tsx, drawn once per row render) replaced by a stub that counts renders by node id.
// An edit is a new tree built the way a gesture builds one (the edited node and its ancestors new, the rest shared).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/navigator-row-redraws.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const STATUS_STUB = 'export default function NodeStatus({ node }) { globalThis.__rowRenders.push(node.id); return null; }';
// Plugins need the asynchronous build: the test waits for it.
const building = esbuild.build({
  entryPoints: [repoPath('src/features/structure/StructurePanel.tsx')],
  outfile: output,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
  plugins: [
    {
      name: 'count-rows',
      setup(build) {
        build.onLoad({ filter: /NodeStatus\.tsx$/ }, () => ({ contents: STATUS_STUB, loader: 'jsx' }));
      },
    },
  ],
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
global.CSS = { escape: (value) => value };
global.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
global.cancelAnimationFrame = (handle) => clearTimeout(handle);
dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
global.__rowRenders = [];

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
let StructurePanel;

const SECTIONS = 200;
const element = (id, name, children, props = {}) => ({ id, kind: 'element', name, props, children });
const section = (index) => element(`s${index}`, 'section', [element(`s${index}h`, 'h2', []), element(`s${index}p`, 'p', [])]);
const page = (sections) => ({ nodes: [element('main', 'main', sections)], imports: [] });

const container = dom.window.document.getElementById('root');
const root = createRoot(container);
const selections = [];
async function show(model, selectedId) {
  await act(async () => {
    root.render(
      React.createElement(StructurePanel, {
        pageState: { editable: true, model, source: '' },
        layouts: [],
        currentLayoutName: '',
        selectedId,
        // A fresh closure on every render, as the app's adapter hands it: the row must reach the latest one.
        onSelect: (id) => selections.push({ id, model }),
        onDropComponent: () => {},
        onMoveNode: () => {},
        onRemoveNode: () => {},
        onCopyNode: () => {},
        onDuplicateNode: () => {},
        onPasteNode: () => {},
        onChangeLayout: () => {},
        onCodeChange: () => {},
        onOpenCodePanel: () => {},
        hasClipboard: false,
      }),
    );
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
}
const rendersDuring = async (run) => {
  global.__rowRenders = [];
  await run();
  return [...global.__rowRenders];
};

test('an edit redraws the edited row and its ancestors, not the page', async () => {
  await building;
  StructurePanel = require(output).default;
  const sections = Array.from({ length: SECTIONS }, (_value, index) => section(index));
  const before = page(sections);
  const first = await rendersDuring(() => show(before, undefined));
  assert.ok(first.length >= SECTIONS, `every row draws once at first (${first.length})`);

  // A prop of one heading changes: that heading, its section and the main element are new; the rest are shared.
  const edited = sections.map((entry, index) =>
    index === 120 ? { ...entry, children: [{ ...entry.children[0], props: { id: { type: 'string', value: 'x' } } }, entry.children[1]] } : entry,
  );
  const after = page(edited);
  const redrawn = await rendersDuring(() => show(after, undefined));
  // The sections start folded, so the heading itself has no row: the drawn rows on its path are main and s120.
  assert.deepEqual([...new Set(redrawn)].sort(), ['main', 's120'], 'only the edited path redraws');

  // A deleted section: its parent redraws (its list changed); no other section does.
  const removed = page(edited.filter((_entry, index) => index !== 5));
  const afterDelete = await rendersDuring(() => show(removed, undefined));
  assert.deepEqual([...new Set(afterDelete)], ['main'], 'a delete redraws the parent row alone');

  // A row that did not redraw acts on the page as it is now.
  const row = container.querySelector('.structure-node[data-node-id="s150"]');
  assert.ok(row, 'the row is drawn');
  await act(async () => {
    row.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  });
  assert.equal(selections.at(-1)?.id, 's150', 'the press selects the row');
  assert.equal(selections.at(-1)?.model, removed, 'through the handler of the latest render');

  // A selection reaches the rows it changes, and only those: each row reads it for itself (navigatorSelection.ts).
  const selected = await rendersDuring(() => show(removed, 's150'));
  assert.deepEqual([...new Set(selected)], ['s150'], 'the newly selected row redraws, alone');
  assert.ok(container.querySelector('.structure-node.selected[data-node-id="s150"]'), 'and shows as selected');
  const moved = await rendersDuring(() => show(removed, 's151'));
  assert.deepEqual([...new Set(moved)].sort(), ['s150', 's151'], 'moving the selection redraws the two rows it moved between');
  assert.equal(container.querySelector('.structure-node.selected[data-node-id="s150"]') === null, true, 'the old row is no longer selected');
});
