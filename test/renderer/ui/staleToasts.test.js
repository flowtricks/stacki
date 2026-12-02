// Goal: a toast that is no longer true leaves by itself (owner rule). The bug: "Binding removed" with Undo stayed up after
// ⌘Z had already taken the change back, its Undo dead. Pinned here: an undo by any route (the Desktop undo every route
// funnels into, the toast's own Undo button) takes a history-bound toast down; a redo never brings it back; a later
// unrelated edit takes it down, while its own edit, landing before or after it is shown, does not; another document or,
// for a field's toast, another selection takes it down; toasts with no binding stay; a newer toast under the same key
// replaces the older, and withdrawing a key clears it; the stack stays at TOAST_LIMIT.
// Method: the pure rules (toastRelevance.ts, toastNotice.ts) with valid tickets and invalid ones (counts that run
// backwards must crash with the pinned message); then the real toast owner, ToastStack, the field notices
// (codeCleared.ts) and Desktop's own history hooks (useHistoryPush, useUndoRedo in appHistory.ts), bundled with esbuild
// and mounted in jsdom.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources');
const { waitFor } = require('../../helpers/waitFor.js');

const WORDS = {
  'props.bindingRemoved.notice': 'Binding removed',
  'props.bindingRemoved.undo': 'Undo',
  'props.codeCleared.notice': 'Code cleared. Undo to restore.',
  'props.codeCleared.restore': 'Restore code',
};
const translate = (key) => WORDS[key] ?? key;

async function load() {
  const directory = repoPath('node_modules/.stacki-test/stale-toasts');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'test.cjs');
  await esbuild.build({
    stdin: {
      resolveDir: repoPath('src'),
      loader: 'tsx',
      contents: `
    export { reportActionToast, dismissToastKey, useErrorToasts } from './ui/errorNotices';
    export { noteToastEvent, toastBindingStale, toastTicket } from './ui/toastRelevance';
    export { placeToast, toastsAfterSignal, TOAST_LIMIT } from './ui/toastNotice';
    export { useToastStack } from './features/notifications/useToastStack';
    export { ToastStack } from './features/notifications/ToastStack';
    export { reportBindingRemoved, reportCodeCleared } from './features/props/codeCleared';
    export { useHistoryPush, useUndoRedo } from './app/state/appHistory';
  `,
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  return { directory, api: require(outfile) };
}

const ticketAt = (edits, steps = 0, documents = 0, selections = 0) => ({ edits, steps, documents, selections });

test('the rules: what makes a bound toast stale, and placement by words, key and limit', async () => {
  const { directory, api } = await load();
  try {
    const { toastBindingStale, placeToast, toastsAfterSignal, TOAST_LIMIT } = api;
    const field = { ticket: ticketAt(3, 2, 1, 4), editsOwn: 1, selection: 'dismiss' };
    assert.equal(toastBindingStale(field, ticketAt(3, 2, 1, 4)), false, 'Nothing happened yet');
    assert.equal(toastBindingStale(field, ticketAt(4, 2, 1, 4)), false, 'Its own edit is what it explains');
    assert.equal(toastBindingStale(field, ticketAt(5, 2, 1, 4)), true, 'A later edit makes its Undo act on something else');
    assert.equal(toastBindingStale(field, ticketAt(4, 3, 1, 4)), true, 'An undo, by any route');
    assert.equal(toastBindingStale(field, ticketAt(3, 3, 1, 4)), true, 'An undo before its own edit landed');
    assert.equal(toastBindingStale(field, ticketAt(4, 2, 2, 4)), true, 'Another document');
    assert.equal(toastBindingStale(field, ticketAt(4, 2, 1, 5)), true, 'Another selection, for a field');
    const page = { ...field, selection: 'keep' };
    assert.equal(toastBindingStale(page, ticketAt(4, 2, 1, 9)), false, 'A page-wide toast keeps through selections');
    const recorded = { ...page, editsOwn: 0 };
    assert.equal(toastBindingStale(recorded, ticketAt(4, 2, 1, 4)), true, 'With its edit already recorded, any edit is newer');
    // Counts never run backwards: a ticket from the future is a programmer error, not a stale toast.
    assert.throws(() => toastBindingStale(field, ticketAt(2, 2, 1, 4)), /toastBindingStale: edits only grow/);
    assert.throws(() => toastBindingStale(field, ticketAt(3, 1, 1, 4)), /toastBindingStale: steps only grow/);

    const now = { now: ticketAt(3, 2, 1, 4) };
    const notice = (id, extra = {}) => ({ id, message: `Message ${id}`, kind: 'info', ...extra });
    let stack = [];
    for (let index = 0; index < TOAST_LIMIT + 3; index += 1) {
      stack = placeToast(stack, notice(`n${index}`), now);
    }
    assert.equal(stack.length, TOAST_LIMIT, 'The stack is bounded');
    assert.equal(stack[0].id, `n${TOAST_LIMIT + 2}`, 'Newest first');
    const saving = placeToast([], notice('fail', { key: 'save', kind: 'error' }), now);
    const saved = placeToast(saving, notice('ok', { key: 'save' }), now);
    assert.deepEqual(
      saved.map((item) => item.id),
      ['ok'],
      'A newer toast of the same key replaces the old one',
    );
    const other = placeToast(saved, notice('other', { key: 'preview' }), now);
    assert.equal(other.length, 2, 'Another key stacks');
    const repeated = placeToast(other, { ...notice('again'), message: 'Message other' }, now);
    assert.deepEqual(
      repeated.map((item) => item.id),
      ['again', 'ok'],
      'The same words replace, as before',
    );
    const stale = placeToast(other, notice('late', { binding: { ...field, ticket: ticketAt(3, 1, 1, 4) } }), now);
    assert.equal(stale, other, 'A toast already stale is never shown');
    assert.equal(toastsAfterSignal(other, { kind: 'event' }, now), other, 'An event that ends nothing changes nothing');
    assert.deepEqual(
      toastsAfterSignal(other, { kind: 'key', key: 'save' }, now).map((item) => item.id),
      ['other'],
      'Withdrawing a key clears only its toasts',
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the Binding removed toast leaves on undo by any route, never comes back, and only its own edit keeps it', async () => {
  const { directory, api } = await load();
  const dom = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { useToastStack, useErrorToasts, ToastStack, useHistoryPush, useUndoRedo } = api;
  const { reportActionToast, reportBindingRemoved, reportCodeCleared, noteToastEvent, toastTicket, dismissToastKey } = api;
  // Desktop's history as the hooks hold it; each command is one step that undoes and redoes nothing on disk.
  const historyRef = { current: { past: [], future: [], lastPush: 0, lastKey: undefined } };
  const pageStateRef = { current: { pageState: undefined, currentPage: undefined } };
  let desktop;
  function App() {
    const stack = useToastStack();
    useErrorToasts(stack.push, stack.dismiss);
    const lifecycle = { historyRef, showToast: () => undefined };
    const pushes = useHistoryPush({ pageStateRef }, lifecycle);
    const steps = useUndoRedo({ propertySave: { saving: { current: false } } }, { setHistoryTick: () => undefined }, lifecycle, {
      stepEdits: async () => undefined,
    });
    desktop = { ...pushes, ...steps };
    return React.createElement(ToastStack, { notices: stack.notices, dismiss: stack.dismiss });
  }
  const command = (label) => ({ label, undo: async () => undefined, redo: async () => undefined });
  const messages = () => [...document.querySelectorAll('.toast-slot:not([data-hidden="true"]) .toast-message')].map((node) => node.textContent);
  const root = createRoot(document.getElementById('root'));
  try {
    // Before the owner mounts: a bound toast that goes stale in the queue is never shown; an unbound one is.
    const early = toastTicket();
    reportActionToast('Pasted 2 elements', 'info', [], { binding: { ticket: early, editsOwn: 0, selection: 'keep' } });
    reportActionToast('Copied', 'success', []);
    noteToastEvent('undo');
    await act(() => root.render(React.createElement(App)));
    assert.deepEqual(messages(), ['Copied'], 'The early queue drops what went stale');

    // The bug: remove a binding (one step), then ⌘Z. Every undo route calls Desktop's undo().
    let restored = 0;
    let ticket = toastTicket();
    await act(() => desktop.pushCommand(command('Binding')));
    await act(() => reportBindingRemoved(translate, ticket, () => (restored += 1)));
    assert.deepEqual(messages(), ['Binding removed', 'Copied']);
    await act(() => desktop.undo());
    assert.deepEqual(messages(), ['Copied'], 'Undo took the binding back, so its toast left; the unrelated toast stays');
    await act(() => desktop.redo());
    assert.deepEqual(messages(), ['Copied'], 'Redo does not resurrect it');
    assert.equal(restored, 0, 'Nothing ran the dead Undo');

    // The toast's own Undo button closes it and runs its action once.
    ticket = toastTicket();
    await act(() => desktop.pushCommand(command('Binding again')));
    await act(() => reportBindingRemoved(translate, ticket, () => (restored += 1)));
    await act(() => document.querySelector('.toast-recovery').click());
    // The toast plays its exit before it leaves the DOM: wait on it leaving (hidden slots included), not on that duration.
    await waitFor({
      what: 'the closed binding toast to leave the stack',
      read: async () => {
        await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
        return [...document.querySelectorAll('.toast-message')].map((node) => node.textContent);
      },
      until: (all) => !all.includes('Binding removed'),
    });
    assert.equal(restored, 1, 'The Undo button ran once');
    assert.deepEqual(messages(), ['Copied'], 'The Undo button closed it');

    // Its own edit may land after the toast (an answer from main): still one edit, so it stays. A second, unrelated edit
    // means its Undo would act on that newer one, so it goes.
    ticket = toastTicket();
    await act(() => reportBindingRemoved(translate, ticket, () => (restored += 1)));
    await act(() => desktop.pushCommand(command('Its own edit, answered late')));
    assert.deepEqual(messages(), ['Binding removed', 'Copied'], 'Its own edit keeps it');
    await act(() => desktop.pushCommand(command('An unrelated edit')));
    assert.deepEqual(messages(), ['Copied'], 'A later edit takes it down');

    // Another selection ends a field's toast; another page ends every bound toast; neither touches the unbound one.
    ticket = toastTicket();
    await act(() => desktop.pushCommand(command('Code cleared')));
    await act(() => reportCodeCleared(translate, ticket, () => undefined));
    assert.deepEqual(messages(), ['Code cleared. Undo to restore.', 'Copied']);
    await act(() => noteToastEvent('selection'));
    assert.deepEqual(messages(), ['Copied'], 'Another selection: the field is gone from view');
    ticket = toastTicket();
    await act(() => desktop.pushCommand(command('Pasted')));
    await act(() => reportActionToast('Pasted 1 element', 'info', [], { binding: { ticket, editsOwn: 1, selection: 'keep' } }));
    await act(() => noteToastEvent('selection'));
    assert.deepEqual(messages(), ['Pasted 1 element', 'Copied'], 'A page-wide toast keeps through a selection');
    await act(() => noteToastEvent('document'));
    assert.deepEqual(messages(), ['Copied'], 'Another page or project');

    // Superseding: the newer of a key replaces the older instead of stacking; withdrawing the key clears it.
    await act(() => reportActionToast('Could not save', 'error', [], { key: 'page-save' }));
    await act(() => reportActionToast('Could not save: disk full', 'error', [], { key: 'page-save' }));
    assert.deepEqual(messages(), ['Could not save: disk full', 'Copied'], 'Replaced, not stacked');
    await act(() => dismissToastKey('page-save'));
    assert.deepEqual(messages(), ['Copied'], 'Saved since: the failure is withdrawn');
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
