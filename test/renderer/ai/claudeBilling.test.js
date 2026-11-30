// Goal: the AI panel's opt-in to Claude API billing is explicit, reversible and quiet. Settings shows "Claude billing"
// as a custom dropdown that reads "Subscription (default)"; choosing "API key (pay per use)" opens a masked key field,
// and only after the key and the confirmation dialog's own button does a request that turns it on leave the window,
// carrying the acknowledgement. Cancelling the key field or the confirmation sends nothing and keeps nothing. While it
// is on, a chip reading "API key: billed per use" sits in the panel header and one click returns to the subscription;
// "Remove key" asks first and forgets the key. Every refusal is a toast, never a line added to the page.
// Negative space: no request is sent for a pasted value that is not shaped like a key, the typed key is masked and is
// gone from the page once the dialogs close, no `enable` goes out without a confirmation, and nothing the window shows
// holds the key. Where the computer cannot keep secrets the dropdown is disabled.
// Method: the real components (the setting, the chip and the shared confirmation host) bundled with esbuild and mounted
// in jsdom over a fake `ai:billing` that follows the main process's rules; clicks and typing are real DOM events and the
// DOM text and the recorded requests are read back. Every key is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { toastMessages } = require('../../helpers/toastCapture');
const { waitForSteady } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/claude-billing.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const bundled = esbuild.build({
  stdin: {
    contents: [
      "export { ClaudeBillingSetting } from './src/features/ai/ClaudeBillingSetting';",
      "export { BillingChip } from './src/features/ai/BillingChip';",
      "export { ConfirmHost } from './src/ui/ConfirmDialog';",
    ].join('\n'),
    resolveDir: repoPath('package.json').replace(/package\.json$/, ''),
    loader: 'ts',
  },
  outfile: output,
  inject: [repoPath('test/helpers/toastCaptureEntry.js')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
require('../../helpers/popupDom').installPopupDOM(dom.window);
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'localStorage', 'KeyboardEvent', 'Event', 'MouseEvent']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
dom.window.HTMLElement.prototype.scrollTo = () => undefined;
dom.window.HTMLElement.prototype.scrollIntoView = () => undefined;

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

const KEY = 'sk-ant-api03-the-persons-own-made-up-key';
const ACKNOWLEDGEMENT = 'billed-per-token';
let ui;
let root;
/** The renderer's whole view of the main process: requests recorded, and the rules the real store follows. */
let main;

function fakeMain(initial) {
  const requests = [];
  const world = { state: initial };
  const bridge = async (request) => {
    requests.push(JSON.parse(JSON.stringify(request)));
    switch (request.kind) {
      case 'read':
        return { ok: true, value: world.state };
      case 'enable': {
        if (request.acknowledgement !== ACKNOWLEDGEMENT) {
          throw new Error('the main process refuses an enable without the confirmation');
        }
        if (request.key === undefined && world.state.key !== 'saved') {
          return { ok: false, error: 'no-key' };
        }
        world.state = { kind: 'api-key' };
        return { ok: true, value: world.state };
      }
      case 'disable':
        world.state = { kind: 'subscription', key: 'saved' };
        return { ok: true, value: world.state };
      case 'remove':
        world.state = { kind: 'subscription', key: 'none' };
        return { ok: true, value: world.state };
      default:
        throw new Error('unknown request');
    }
  };
  return { requests, world, bridge };
}

test.before(async () => {
  await bundled;
  ui = require(output);
});
test.afterEach(async () => {
  if (root !== undefined) {
    const mounted = root;
    root = undefined;
    await act(async () => mounted.unmount());
  }
  globalThis.stackiCapturedToasts = [];
});

const click = (element) => act(async () => element.click());
// Quiet means the requests sent and the page both stopped changing; waited for by state, never by a fixed pause.
const settle = async () => {
  await act(async () => undefined);
  await waitForSteady({
    what: 'the window and the fake main process stopped changing',
    read: () => JSON.stringify([main.requests, document.body.innerHTML]),
    until: () => true,
  });
};
const button = (label, scope = document) =>
  [...scope.querySelectorAll('button')].find((item) => item.textContent.trim() === label || item.getAttribute('aria-label') === label);
const type = (input, value) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
const submit = (form) => act(async () => form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })));
const keyDialog = () => [...document.querySelectorAll('.modal')].find((dialog) => dialog.querySelector('input[type="password"]'));
const confirmDialog = () => [...document.querySelectorAll('.confirm-dialog')].find((dialog) => !dialog.querySelector('input[type="password"]'));

async function mount(initial) {
  // Each mount is a new run of the window: the module's own copy of the choice starts unread.
  delete require.cache[output];
  ui = require(output);
  main = fakeMain(initial);
  window.avb = { aiBilling: main.bridge };
  globalThis.stackiCapturedToasts = [];
  root = createRoot(document.getElementById('root'));
  await act(async () =>
    root.render(
      React.createElement(
        React.Fragment,
        undefined,
        React.createElement(ui.BillingChip),
        React.createElement(ui.ClaudeBillingSetting, { ariaLabel: 'Claude billing' }),
        React.createElement(ui.ConfirmHost),
      ),
    ),
  );
  await settle();
}
async function choose(name) {
  await click(document.querySelector('button[aria-label="Claude billing"]'));
  const option = [...document.querySelectorAll('.dd-option')].find((entry) => entry.querySelector('.dd-option-label')?.textContent === name);
  assert.ok(option, `the dropdown offers ${name}`);
  await click(option);
  await settle();
}
const sentEnables = () => main.requests.filter((request) => request.kind === 'enable');
const trigger = () => document.querySelector('button[aria-label="Claude billing"]');

test('the default reads Subscription, shows no chip, and sends only a read', async () => {
  await mount({ kind: 'subscription', key: 'none' });
  assert.match(trigger().textContent, /Subscription \(default\)/);
  assert.equal(document.querySelector('.ai-billing-chip') ?? undefined, undefined, 'no reminder while the subscription pays');
  assert.equal(button('Remove key') ?? undefined, undefined, 'no key, nothing to remove');
  assert.deepEqual(main.requests, [{ kind: 'read' }]);
});

test('choosing the API key asks for the key in a masked field; cancelling it keeps nothing and sends nothing', async () => {
  await mount({ kind: 'subscription', key: 'none' });
  await choose('API key (pay per use)');
  const dialog = keyDialog();
  assert.ok(dialog, 'a key field opens');
  const field = dialog.querySelector('input[type="password"]');
  assert.equal(field.getAttribute('autocomplete'), 'off');
  await type(field, KEY);
  await click(button('Cancel', dialog));
  await settle();
  assert.equal(keyDialog() ?? undefined, undefined);
  assert.equal(confirmDialog() ?? undefined, undefined, 'no confirmation was reached');
  assert.deepEqual(sentEnables(), []);
  assert.match(trigger().textContent, /Subscription/);
  assert.equal(document.body.textContent.includes(KEY), false, 'the typed key is gone with the dialog');
});

test('a value that is not a key is refused as a toast before anything is asked, and nothing is sent', async () => {
  await mount({ kind: 'subscription', key: 'none' });
  await choose('API key (pay per use)');
  const dialog = keyDialog();
  assert.equal(button('Continue', dialog).disabled, true, 'nothing typed yet');
  await type(dialog.querySelector('input'), 'sk-ant-oat01-' + 'a'.repeat(40));
  await submit(dialog.querySelector('form'));
  await settle();
  assert.match(toastMessages(), /does not look like an Anthropic API key/);
  assert.equal(confirmDialog() ?? undefined, undefined, 'no confirmation for a bad key');
  assert.deepEqual(sentEnables(), []);
  assert.ok(keyDialog(), 'the field stays so the person can fix it');
});

test('after the key, a confirmation says what it costs; its Cancel changes nothing, its action button turns it on', async () => {
  await mount({ kind: 'subscription', key: 'none' });
  await choose('API key (pay per use)');
  await type(keyDialog().querySelector('input'), `  ${KEY}\n`);
  await click(button('Continue', keyDialog()));
  await settle();
  const asked = confirmDialog();
  assert.ok(asked, 'the confirmation opens');
  assert.match(asked.textContent, /billed per token to your Anthropic API account/);
  assert.match(asked.textContent, /add up quickly/);
  assert.ok(button('Cancel', asked), 'a clear Cancel');
  assert.ok(button('Bill my API key', asked), 'a button that names the action');
  assert.equal(asked.textContent.includes(KEY), false, 'the confirmation never shows the key');
  await click(button('Cancel', asked));
  await settle();
  assert.deepEqual(sentEnables(), [], 'cancelling sent nothing');
  assert.match(trigger().textContent, /Subscription/);

  // Again, confirmed this time.
  await choose('API key (pay per use)');
  await type(keyDialog().querySelector('input'), KEY);
  await click(button('Continue', keyDialog()));
  await settle();
  await click(button('Bill my API key', confirmDialog()));
  await settle();
  assert.deepEqual(sentEnables(), [{ kind: 'enable', acknowledgement: ACKNOWLEDGEMENT, key: KEY }]);
  assert.match(trigger().textContent, /API key \(pay per use\)/);
  assert.equal(document.querySelector('.ai-billing-chip').textContent, 'API key: billed per use');
  assert.equal(document.body.textContent.includes(KEY), false, 'the key is nowhere in the window once it is sent');
  assert.equal(document.querySelectorAll('input[type="password"]').length, 0);
});

test('the chip is one click back to the subscription, and the key stays saved', async () => {
  await mount({ kind: 'api-key' });
  const chip = document.querySelector('.ai-billing-chip');
  assert.ok(chip, 'the reminder shows while the key bills');
  assert.match(chip.getAttribute('aria-label'), /Click to switch back to your subscription/);
  await click(chip);
  await settle();
  assert.deepEqual(
    main.requests.filter((request) => request.kind !== 'read'),
    [{ kind: 'disable' }],
  );
  assert.equal(document.querySelector('.ai-billing-chip') ?? undefined, undefined);
  assert.match(trigger().textContent, /Subscription/);
  assert.ok(button('Remove key'), 'the key is still saved, so it can be removed');
  // With a key saved, choosing the API key again goes straight to the confirmation, never asking for the key twice.
  await choose('API key (pay per use)');
  assert.equal(keyDialog() ?? undefined, undefined);
  assert.ok(confirmDialog(), 'the confirmation still stands in the way');
  await click(button('Bill my API key', confirmDialog()));
  await settle();
  assert.deepEqual(sentEnables(), [{ kind: 'enable', acknowledgement: ACKNOWLEDGEMENT }], 'the saved key is used, none is sent');
});

test('Remove key asks first; Cancel keeps it, the action forgets it and says so as a toast', async () => {
  await mount({ kind: 'api-key' });
  await click(button('Remove key'));
  await settle();
  const asked = confirmDialog();
  assert.ok(asked);
  assert.match(asked.textContent, /Remove the saved API key\?/);
  await click(button('Cancel', asked));
  await settle();
  assert.equal(
    main.requests.some((request) => request.kind === 'remove'),
    false,
  );
  await click(button('Remove key'));
  await settle();
  await click(button('Remove key', confirmDialog()));
  await settle();
  assert.equal(main.requests.filter((request) => request.kind === 'remove').length, 1);
  assert.deepEqual(main.world.state, { kind: 'subscription', key: 'none' });
  assert.equal(document.querySelector('.ai-billing-chip') ?? undefined, undefined);
  assert.match(toastMessages(), /back on your subscription/);
});

test('where the computer cannot keep secrets the choice is disabled and nothing can be turned on', async () => {
  await mount({ kind: 'unavailable' });
  assert.equal(trigger().disabled, true);
  assert.deepEqual(main.requests, [{ kind: 'read' }]);
});
