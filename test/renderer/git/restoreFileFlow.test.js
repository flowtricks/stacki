// Goal: "Discard changes" and "Put it back" ask once, in the app's own dialog, naming the file; only a yes puts the file
// back; the discard goes to the last commit (`HEAD`), the restore to the commit's hash; the discard says it cannot be
// undone; the host's pending edit is settled before the write and its files are read again after it; and every failure
// (a transport error, a version without the file, a failed re-read) is a toast and never a success.
//
// Method: the real flow and ConfirmHost, bundled with esbuild and mounted in jsdom over a fake `window.avb.gitRestoreFile`
// whose reply goes through the real boundary parser. The dialog is answered by its own buttons, as a person would.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom.js');
const { waitFor } = require('../../helpers/waitFor.js');

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
installPopupDOM(dom.window);
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
global.HTMLElement = dom.window.HTMLElement;
global.Element = dom.window.Element;
global.Node = dom.window.Node;
// Popups animate and settle on their own timers, so the test polls the page as a person watches it instead of wrapping in act.
global.IS_REACT_ACT_ENVIRONMENT = false;
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;

const calls = [];
const bridge = { reply: { ok: true }, fail: undefined };
dom.window.avb = {
  platform: 'darwin',
  gitRestoreFile: async (payload) => {
    calls.push(payload);
    if (bridge.fail !== undefined) {
      throw new Error(bridge.fail);
    }
    return structuredClone(bridge.reply);
  },
};

const React = require('react');
const { createRoot } = require('react-dom/client');

let modules;
test.before(async () => {
  const outfile = repoPath('node_modules/.stacki-test/restore-file-flow.cjs');
  fs.mkdirSync(path.dirname(outfile), { recursive: true });
  await esbuild.build({
    stdin: {
      contents: `
        export { discardFileChanges, restoreFileFromCommit } from './src/features/git/restoreFileFlow';
        export { ConfirmHost } from './src/ui/ConfirmDialog';
        export { ENGLISH_TRANSLATE } from './shared/properties/i18n/englishTranslator';`,
      resolveDir: ROOT,
      loader: 'ts',
    },
    bundle: true,
    outfile,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    loader: { '.css': 'empty', '.svg': 'text' },
    external: ['react', 'react-dom'],
    logLevel: 'silent',
  });
  modules = require(outfile);
});

const buttons = () => [...document.querySelectorAll('.confirm-dialog button')];
const dialogText = () => document.querySelector('.confirm-dialog')?.textContent ?? '';
const press = async (label) => {
  const button = buttons().find((candidate) => candidate.textContent === label);
  assert.ok(button, `a "${label}" button in ${dialogText()}`);
  button.click();
};

async function scenario(run) {
  calls.length = 0;
  bridge.reply = { ok: true };
  bridge.fail = undefined;
  const root = createRoot(document.getElementById('root'));
  // Mounting is the one step wrapped in act: the host registers itself in an effect, and the first question needs it there.
  global.IS_REACT_ACT_ENVIRONMENT = true;
  await React.act(async () => root.render(React.createElement(modules.ConfirmHost)));
  global.IS_REACT_ACT_ENVIRONMENT = false;
  const toasts = [];
  const order = [];
  const host = {
    projectPath: '/site',
    translate: modules.ENGLISH_TRANSLATE,
    showToast: (message, kind) => toasts.push([kind, message]),
    prepare: async () => {
      order.push('prepare');
    },
    refresh: async () => {
      order.push('refresh');
    },
    failRefresh: false,
  };
  try {
    await run({ host, toasts, order });
  } finally {
    root.unmount();
  }
}

const asking = async (work) => {
  // The last answer's dialog stays through its exit motion; the next question is the one found only once that is gone.
  await waitFor({ what: 'no dialog is left', read: () => document.querySelector('.confirm-dialog') === null, until: (gone) => gone });
  const flow = work();
  await waitFor({ what: 'the dialog opens', read: () => document.querySelector('.confirm-dialog') !== null, until: (open) => open });
  // Boxed: returning the promise itself would make the caller wait for the whole flow, which waits for the answer.
  return { flow };
};

test('Discard names the file, says it cannot be undone, and goes to the last commit only on a yes', async () => {
  await scenario(async ({ host, toasts, order }) => {
    const { flow } = await asking(() => modules.discardFileChanges(host, { path: 'src/pages/index.astro' }));
    assert.match(dialogText(), /Discard changes to index\.astro\?/);
    assert.match(dialogText(), /can’t be undone/);
    // Every edit is saved as it is made, so "saved" would misname what comes back: it is the last commit.
    assert.match(dialogText(), /how it was in the last commit\./);
    assert.doesNotMatch(dialogText(), /saved/);
    assert.equal(document.querySelector('.confirm-dialog .danger')?.textContent, 'Discard changes', 'a destructive answer is drawn as one');
    assert.equal(calls.length, 0, 'nothing is written while the question is open');
    await press('Discard changes');
    await flow;
    assert.deepEqual(
      calls.map((call) => [call.ref, call.path]),
      [['HEAD', 'src/pages/index.astro']],
    );
    assert.deepEqual(order, ['prepare', 'refresh'], 'the pending edit is settled first, the files are read again after');
    assert.deepEqual(toasts, [['success', 'Changes to index.astro discarded']]);
  });
});

test('Cancel writes nothing and says nothing', async () => {
  await scenario(async ({ host, toasts, order }) => {
    const { flow } = await asking(() => modules.discardFileChanges(host, { path: 'src/pages/index.astro' }));
    await press('Cancel');
    await flow;
    assert.equal(calls.length, 0);
    assert.deepEqual(order, []);
    assert.deepEqual(toasts, []);
  });
});

test('Put it back goes to the commit’s hash, and where Undo cannot bring the file back it says so', async () => {
  await scenario(async ({ host, toasts }) => {
    const commit = { hash: 'a'.repeat(40), subject: 'Add the hero' };
    const { flow: final } = await asking(() => modules.restoreFileFromCommit(host, { commit, path: 'src/pages/index.astro', name: 'Home', undo: 'final' }));
    assert.match(dialogText(), /Put Home back\?/);
    assert.match(dialogText(), /“Add the hero”/);
    assert.match(dialogText(), /can’t be undone/);
    await press('Put it back');
    await final;
    assert.deepEqual(
      calls.map((call) => call.ref),
      ['a'.repeat(40)],
    );
    assert.deepEqual(toasts, [['success', 'Home is back to how it was']]);

    const { flow: undoable } = await asking(() =>
      modules.restoreFileFromCommit(host, { commit, path: 'src/pages/index.astro', name: 'Home', undo: 'undoable' }),
    );
    assert.doesNotMatch(dialogText(), /can’t be undone/, 'Desktop keeps the step in its own history, so it does not say that');
    await press('Cancel');
    await undoable;
  });
});

test('a version without the file, a transport failure and a failed re-read are toasts, never a success', async () => {
  await scenario(async ({ host, toasts }) => {
    bridge.reply = { ok: false, missing: true, message: 'That version doesn’t have this file — it was added later.' };
    let { flow } = await asking(() => modules.discardFileChanges(host, { path: 'src/new.astro' }));
    await press('Discard changes');
    await flow;
    assert.deepEqual(
      toasts.map(([kind]) => kind),
      ['error'],
    );
    assert.match(toasts[0][1], /added later/);

    bridge.fail = 'Your role (Client) cannot do this in this project. Ask an admin for access.';
    ({ flow } = await asking(() => modules.discardFileChanges(host, { path: 'src/pages/index.astro' })));
    await press('Discard changes');
    await flow;
    assert.deepEqual(
      toasts.map(([kind]) => kind),
      ['error', 'error'],
    );
    assert.match(toasts[1][1], /Your role \(Client\)/);

    bridge.fail = undefined;
    bridge.reply = { ok: true };
    const failing = { ...host, refresh: async () => Promise.reject(new Error('Reading the project failed')) };
    ({ flow } = await asking(() => modules.discardFileChanges(failing, { path: 'src/pages/index.astro' })));
    await press('Discard changes');
    await flow;
    assert.deepEqual(
      toasts.map(([kind]) => kind),
      ['error', 'error', 'error'],
    );
    assert.match(toasts[2][1], /Reading the project failed/);
  });
});
