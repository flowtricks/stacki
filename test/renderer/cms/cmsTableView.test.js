// Goal: a project data collection shown as a table edits through the
// collection view's own writer, so the table can never race or split a write:
// typing into a cell saves through the column's parser; a pasted block is one
// write and one undo step however many cells it fills, refuses the values its
// cells cannot take with one toast, and never writes over code; a copied block
// is tab-separated text a spreadsheet reads; and a failed write keeps the
// edit on screen and says so.
// Method: the full CMS view is mounted in jsdom against deferred IPC, as
// cmsView.test.js does, with the viewer's view choice set to the table. Keys,
// clipboard events and writes are driven by hand; the writer's own save delay
// is waited on by polling for the write it sends, never a fixed pause.
const { toastMessages } = require('../../helpers/toastCapture');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/cms-table-view.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  entryPoints: [repoPath('src/features/cms/CmsView.tsx')],
  outfile: output,
  inject: [repoPath('test/helpers/toastCaptureEntry.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
for (const name of [
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'Element',
  'Node',
  'localStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
]) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const View = require(output).default;
// Flushes React's pending work so a poll reads what the screen shows now.
const settle = () => act(async () => undefined);
// Waits for the writer's delayed save to reach the IPC stand-in.
const waitForWrites = (state, count) =>
  waitFor({
    what: `${count} CMS write(s)`,
    read: async () => {
      await settle();
      return state.writes.length;
    },
    until: (length) => length >= count,
  });

const ITEMS = [
  { title: 'One', price: 1, live: true, slug: 'one' },
  { title: 'Two', price: 2, live: false, slug: 'two' },
  { title: 'Three', price: 3, live: true, slug: 'three' },
];

async function mount() {
  localStorage.setItem('stacki:cms-items-view', 'table');
  const root = createRoot(document.getElementById('root'));
  const writes = [];
  const commands = [];
  const errors = [];
  window.avb = {
    readCms: async () => ({ data: structuredClone(ITEMS) }),
    cmsMeta: async () => ({ meta: {} }),
    writeCms: (payload) => new Promise((resolve, reject) => writes.push({ payload, resolve, reject })),
    onCmsChanged: () => () => undefined,
    listAssets: async () => ({ entries: [], missing: false }),
    onAssetsChanged: () => () => undefined,
  };
  await act(async () =>
    root.render(
      React.createElement(View, {
        project: { path: '/project' },
        rel: 'products.json',
        onRecordUndo: (command) => commands.push(command),
        showToast: (message) => errors.push(message),
      }),
    ),
  );
  await waitFor({
    what: 'the CMS table',
    read: async () => {
      await settle();
      return document.querySelector('.cms-table-scroller') !== null;
    },
    until: (shown) => shown,
  });
  return { root, writes, commands, errors };
}

const grid = () => document.querySelector('.cms-table-scroller');
const headers = () => [...document.querySelectorAll('.cms-table-head [role="columnheader"]')].map((cell) => cell.textContent.trim());
const cellAt = (row, column) => grid().querySelectorAll('.cms-table-row:not(.cms-table-head)')[row].querySelectorAll('.cms-table-cell')[column];
const press = (key, extra = {}) =>
  act(async () => {
    grid().dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }));
  });
const choose = (row, column) =>
  act(async () => {
    cellAt(row, column).dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
  });
function clipboard(type, text) {
  const event = new window.Event(type, { bubbles: true, cancelable: true });
  const data = { text };
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => data.text, setData: (_kind, value) => (data.text = value) } });
  return { event, data };
}

test('the table pins the title, shows every field, and types into a cell through its parser', async () => {
  const state = await mount();
  try {
    assert.ok(grid(), 'the table is shown');
    assert.deepEqual(headers(), ['', 'Title', 'Price', 'Live', 'Slug']);
    assert.equal(grid().getAttribute('role'), 'grid');
    assert.equal(cellAt(0, 0).textContent, 'One');
    // Price of the first item: Enter opens the cell, Enter saves it and moves down.
    await choose(0, 1);
    await press('Enter');
    const input = cellAt(0, 1).querySelector('input');
    assert.ok(input, 'Enter opens the cell for typing');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, '12.5');
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    assert.equal(cellAt(0, 1).textContent, '12.5');
    assert.ok(cellAt(1, 1).classList.contains('is-active'), 'Enter moved down');
    // A typo is refused with its reason, and the cell keeps its value.
    await press('Enter');
    const second = cellAt(1, 1).querySelector('input');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(second, 'two');
      second.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => second.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    assert.equal(cellAt(1, 1).textContent, '2');
    assert.match(toastMessages(), /cms.table.notSaved|wasn’t saved/);
    await waitForWrites(state, 1);
    assert.equal(state.writes.length, 1);
    assert.equal(state.writes[0].payload.data[0].price, 12.5);
    assert.deepEqual(state.writes[0].payload.data[1], ITEMS[1], 'an untouched item is written as it was read');
    await act(async () => state.writes[0].resolve({ ok: true }));
    assert.equal(state.commands.length, 1);
  } finally {
    await act(async () => state.root.unmount());
  }
});

test('a pasted block is one write and one undo step, and refused values are counted once', async () => {
  const state = await mount();
  try {
    await choose(0, 1);
    // Price and Live for the first two items; "maybe" is no switch value.
    const { event } = clipboard('paste', '10\tFALSE\n20\tmaybe\n');
    await act(async () => grid().dispatchEvent(event));
    assert.equal(cellAt(0, 1).textContent, '10');
    assert.equal(cellAt(1, 1).textContent, '20');
    assert.match(toastMessages(), /1 value wasn’t pasted|pasteRefused/);
    // A second paste in the same burst: the titles of the last two items.
    await choose(1, 0);
    const titles = clipboard('paste', 'Deux\nTrois');
    await act(async () => grid().dispatchEvent(titles.event));
    await waitForWrites(state, 1);
    assert.equal(state.writes.length, 1, 'both pastes in one burst are one write');
    const written = state.writes[0].payload.data;
    assert.equal(written[0].price, 10);
    assert.equal(written[0].live, false);
    assert.equal(written[1].price, 20);
    assert.equal(written[1].live, false, 'the refused value left the item as it was');
    assert.equal(written[1].title, 'Deux');
    assert.deepEqual(written[2], { ...ITEMS[2], title: 'Trois' });
    assert.deepEqual(Object.keys(written[2]), Object.keys(ITEMS[2]), 'keys keep their order');
    await act(async () => state.writes[0].resolve({ ok: true }));
    assert.equal(state.commands.length, 1, 'one undo step');
  } finally {
    await act(async () => state.root.unmount());
  }
});

test('a copied block is tab-separated text; a failed write keeps the edit and says so', async () => {
  const state = await mount();
  try {
    await choose(0, 0);
    await press('ArrowDown', { shiftKey: true });
    await press('ArrowRight', { shiftKey: true });
    await press('ArrowRight', { shiftKey: true });
    const { event, data } = clipboard('copy', '');
    await act(async () => grid().dispatchEvent(event));
    assert.equal(data.text, 'One\t1\tTRUE\nTwo\t2\tFALSE');
    await choose(2, 3);
    const paste = clipboard('paste', 'one');
    await act(async () => grid().dispatchEvent(paste.event));
    assert.match(toastMessages(), /already has this value|duplicate/, 'a slug another item holds is refused');
    await press(' ');
    assert.equal(state.writes.length, 0);
    await choose(1, 2);
    await press(' ');
    await waitForWrites(state, 1);
    assert.equal(state.writes.length, 1);
    await act(async () => state.writes[0].reject(new Error('Disk full')));
    assert.match(state.errors.join('\n'), /Disk full/);
    assert.equal(cellAt(1, 2).querySelector('.cms-table-switch').classList.contains('is-on'), true, 'the edit stays on screen');
  } finally {
    await act(async () => state.root.unmount());
  }
});
