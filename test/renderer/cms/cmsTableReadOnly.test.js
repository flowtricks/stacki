// Goal: a read-only CMS source's table takes every editing affordance away and keeps every reading one. No cell
// editor opens (Enter, typing, double-click), a switch does not flip, Delete clears nothing, a paste is refused with
// one toast, New item and Set field are gone; selection, copy, search and the view bar still work. The header shows a
// quiet Read-only marker whose tooltip says why in one sentence, and Refresh, whose tooltip says what a refresh
// does; a local source's Refresh says there is nothing to refresh, a web source's failed refresh turns stale and
// toasts. An errored source (its parser throws) marks the marker. The same table with edit access still edits.
// Method: CmsTable is bundled with esbuild and mounted in jsdom on the fixed adapter in helpers/readOnlyTableHost.tsx,
// which records every call that would change the source; toasts are read through helpers/toastCapture.
// A choice cell's dropdown chevron is asserted here too: present on editable choice cells (empty ones included), absent elsewhere.
const { toastMessages, toastNotices } = require('../../helpers/toastCapture');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/cms-table-read-only.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  entryPoints: [repoPath('test/helpers/readOnlyTableHost.tsx')],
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
window.avb = {};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { readOnlyTable } = require(output);

const settle = () => act(async () => undefined);
const grid = () => document.querySelector('.cms-table-scroller');
// A cell editor in the grid: a text box or text area (row boxes are checkboxes). Asserted as a boolean, never as an
// element: a failing assert would print a whole jsdom node.
const editorOpen = () => grid().querySelector('input:not([type="checkbox"]), textarea') !== null;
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

const READ = (kind, reason = 'Code in this site builds these rows.') => ({
  kind: 'read',
  reason,
  errored: false,
  refresh: { projectPath: '/project', collection: 'team', kind },
});

async function mount(access) {
  globalThis.stackiCapturedToasts = [];
  const host = { calls: [] };
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(readOnlyTable(access, host)));
  await waitFor({
    what: 'the CMS table',
    read: async () => {
      await settle();
      return grid() !== null && grid().querySelectorAll('.cms-table-row:not(.cms-table-head)').length;
    },
    until: (rows) => rows === 3,
  });
  return { root, host };
}

test('a read-only table opens no editor, writes nothing and offers no New item or Set field', async () => {
  const { root, host } = await mount(READ('code-loader'));
  try {
    assert.equal(document.querySelector('.cms-table-view.is-read-only') !== null, true, 'the table is marked read-only');
    assert.equal(document.querySelector('.cms-table-new') === null, true, 'no New item');
    assert.equal(document.querySelector('.cms-table-open') === null, true, 'no open-item button on the title');
    await choose(0, 1);
    await press('Enter');
    assert.equal(editorOpen(), false, 'Enter opens no editor');
    await press('7');
    assert.equal(editorOpen(), false, 'typing opens no editor');
    await act(async () => cellAt(0, 1).dispatchEvent(new window.MouseEvent('dblclick', { bubbles: true })));
    assert.equal(editorOpen(), false, 'a double click opens no editor');
    // The switch column: Space and a click do not flip it.
    await choose(0, 2);
    await press(' ');
    await act(async () => cellAt(0, 2).dispatchEvent(new window.MouseEvent('click', { bubbles: true })));
    // Delete clears nothing.
    await press('Delete');
    await press('Backspace');
    // Enter on the title column opens no item either: the item editor would offer edits.
    await choose(1, 0);
    await press('Enter');
    // A paste is refused once, in words.
    const { event } = clipboard('paste', '9\tFALSE');
    await act(async () => grid().dispatchEvent(event));
    assert.equal(event.defaultPrevented, true);
    assert.match(toastMessages(), /This collection is read-only\./);
    assert.deepEqual(host.calls, [], 'nothing that changes the source was called');
    // Choosing rows still works, and offers no Set field.
    const box = document.querySelector('.cms-table-row:not(.cms-table-head) input[type="checkbox"]');
    assert.equal(box !== null, true, 'each row has its box');
    await act(async () => box.click());
    assert.equal(document.querySelector('.cms-table-bulk') !== null, true, 'rows can still be chosen');
    assert.equal(
      [...document.querySelectorAll('.cms-table-bulk button')].some((button) => /Set/.test(button.textContent)),
      false,
      'no Set field',
    );
    assert.deepEqual(host.calls, [], 'choosing rows changes nothing');
  } finally {
    await act(async () => root.unmount());
  }
});

test('selection, copy and search keep working on a read-only table', async () => {
  const { root, host } = await mount(READ('code-loader'));
  try {
    await choose(0, 0);
    await press('ArrowDown', { shiftKey: true });
    await press('ArrowRight', { shiftKey: true });
    const copy = clipboard('copy', '');
    await act(async () => grid().dispatchEvent(copy.event));
    assert.equal(copy.data.text, 'Anna\t1\nBen\t2', 'a copied block is tab-separated');
    const search = document.querySelector('.cms-table-search input');
    await act(async () => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, 'zed');
      search.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await settle();
    assert.equal(grid().querySelectorAll('.cms-table-row:not(.cms-table-head)').length, 1, 'search narrows the rows');
    assert.ok(document.querySelector('.cms-view-bar, [aria-label="View options"]'), 'the view bar is there');
    assert.deepEqual(host.calls, []);
  } finally {
    await act(async () => root.unmount());
  }
});

test('the Read-only marker says why; a local Refresh has nothing to refresh', async () => {
  const reason = 'Your site reads this file differently from Stacki, so editing is off to keep every row safe.';
  const { root } = await mount(READ('csv-file', reason));
  try {
    const marker = document.querySelector('.cms-source-read-only');
    assert.ok(marker, 'the marker is shown');
    assert.equal(marker.getAttribute('data-tooltip'), reason, 'its tooltip is the reason');
    assert.equal(marker.textContent, 'Read-only');
    assert.equal(marker.classList.contains('is-errored'), false);
    const refresh = document.querySelector('.cms-source-refresh');
    assert.equal(refresh.getAttribute('data-tooltip'), 'These rows are in your site’s files.');
    await act(async () => refresh.click());
    await waitFor({ what: 'the refresh toast', read: async () => (await settle(), toastMessages()), until: (text) => /Nothing to refresh/.test(text) });
    assert.equal(toastNotices()[0].kind, 'info');
    assert.equal(document.querySelectorAll('.cms-table-view p').length, 0, 'no paragraph is appended');
  } finally {
    await act(async () => root.unmount());
  }
});

test('a web source’s failed refresh turns stale with a toast; an errored source marks the marker', async () => {
  // A web kind whose driver has not landed yet: its refresh fails and the table keeps its rows.
  const { root } = await mount({ ...READ('sheet-link', 'These rows come from the web. Change them where they live.'), errored: true });
  try {
    assert.ok(document.querySelector('.cms-source-read-only.is-errored'), 'the errored state is marked');
    const refresh = document.querySelector('.cms-source-refresh');
    assert.equal(refresh.getAttribute('data-tooltip'), 'Not fetched yet');
    await act(async () => refresh.click());
    await waitFor({ what: 'the stale state', read: async () => (await settle(), refresh.className), until: (name) => name.includes('is-stale') });
    assert.equal(refresh.getAttribute('data-tooltip'), 'Couldn’t update. Showing the last rows.');
    assert.equal(toastNotices()[0].kind, 'error');
  } finally {
    await act(async () => root.unmount());
  }
});

test('an API source’s Refresh is off where the window has no channel for it (Studio), and says so', async () => {
  const { root } = await mount(READ('rest-api', 'These rows come from the web. Change them where they live.'));
  try {
    const refresh = document.querySelector('.cms-source-refresh');
    // A disabled button takes no pointer, so its tooltip sits on the wrapper around it, never in its own title.
    const anchor = refresh.closest('.tip-anchor');
    const tip = document.getElementById(anchor?.getAttribute('aria-describedby') ?? '')?.textContent;
    assert.equal(tip, 'Not fetched yet. Works in Stacki Desktop');
    assert.equal(refresh.getAttribute('data-tooltip') === null, true);
    assert.equal(refresh.disabled, true);
    assert.equal(document.querySelector('button[aria-label="Source options"]') === null, true, 'no Edit connection or Remove without the channel');
  } finally {
    await act(async () => root.unmount());
  }
});

test('the same table with edit access still edits and offers New item', async () => {
  const { root, host } = await mount({ kind: 'edit' });
  try {
    assert.equal(document.querySelector('.cms-table-view.is-read-only') === null, true);
    assert.equal(document.querySelector('.cms-source-read-only') === null, true);
    assert.ok(document.querySelector('.cms-table-new'), 'New item is offered');
    await choose(0, 2);
    await press(' ');
    assert.deepEqual(host.calls, ['apply:1'], 'Space flips a switch');
    await choose(0, 1);
    await press('Enter');
    assert.equal(editorOpen(), true, 'Enter opens the cell');
  } finally {
    await act(async () => root.unmount());
  }
});

// A choice cell hints that it is a dropdown with a chevron, only where the cell can be edited. Column 3 is the choice
// column (Moss, empty, Clay); columns 0 to 2 are text, number and switch.
const chevronAt = (row, column) => cellAt(row, column).querySelector('.cms-table-choice-chevron') !== null;

test('an editable table shows a chevron on every choice cell, empty ones included, and on no other cell', async () => {
  const { root } = await mount({ kind: 'edit' });
  try {
    assert.deepEqual(
      [0, 1, 2].map((row) => chevronAt(row, 3)),
      [true, true, true],
    );
    assert.deepEqual(
      [0, 1, 2].map((row) => chevronAt(row, 1)),
      [false, false, false],
      'a number cell has none',
    );
    assert.deepEqual(
      [0, 1, 2].map((row) => chevronAt(row, 2)),
      [false, false, false],
      'a switch cell has none',
    );
    assert.equal(chevronAt(0, 0), false, 'the title cell has none');
    await act(async () => {
      cellAt(0, 3)
        .querySelector('.cms-table-choice-chevron')
        .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.ok(document.querySelector('.cms-grid-choice'), 'a click on the chevron opens the same picker');
  } finally {
    await act(async () => root.unmount());
  }
});

test('a read-only table shows no chevron on its choice cells', async () => {
  const { root } = await mount(READ('code-loader'));
  try {
    assert.deepEqual(
      [0, 1, 2].map((row) => chevronAt(row, 3)),
      [false, false, false],
    );
  } finally {
    await act(async () => root.unmount());
  }
});
