// Goal: `data-tooltip` is the one way the app shows hover text (AGENTS.md "Tooltips"), so GlobalTooltip must behave like
// the app's other tips: nothing before the usual rest, the app's own dark tip after it (with the tooltip role, on the body,
// described by the control), at once on keyboard focus, gone on leave, press and Escape, and none for a blank
// (`data-tooltip=""`) or for anything a blank wraps (TipAnchor draws its own). A disabled button still shows its tip, which
// is why no swap from `title` needed a wrapper.
// Method: mount the real GlobalTooltip in jsdom and dispatch the pointer and focus events the browser sends on the
// document. getBoundingClientRect is jsdom's zero box, which is enough: placement is fitTooltip's, tested on its own.
// The rest is driven, not waited for: once GlobalTooltip is mounted the test takes over `setTimeout` (node:test's mock
// timers) and moves the clock past the product's own TOOLTIP_DELAY_MS, so a loaded runner cannot show the tip late.
const assert = require('node:assert/strict');
const { test, afterEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/global-tooltip');
fs.mkdirSync(directory, { recursive: true });
const bundle = path.join(directory, 'globalTooltip.cjs');
buildSync({
  stdin: {
    contents: "export { default as GlobalTooltip, tipFor } from './src/ui/GlobalTooltip'; export { TOOLTIP_DELAY_MS } from './src/ui/delayedTooltip';",
    resolveDir: repoPath('.'),
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
});

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
global.Node = dom.window.Node;
global.Element = dom.window.Element;
global.HTMLElement = dom.window.HTMLElement;
global.MutationObserver = dom.window.MutationObserver;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = require('react');
const { GlobalTooltip, tipFor, TOOLTIP_DELAY_MS } = require(bundle);

const mounted = [];
afterEach(async () => {
  while (mounted.length > 0) {
    const { root, container } = mounted.pop();
    await act(async () => root.unmount());
    container.remove();
  }
  dom.window.document.body.innerHTML = '';
});

async function mount(markup) {
  const host = dom.window.document.createElement('div');
  host.innerHTML = markup;
  dom.window.document.body.append(host);
  const container = dom.window.document.createElement('div');
  dom.window.document.body.append(container);
  const root = createRoot(container);
  mounted.push({ root, container });
  mounted.push({ root: { unmount: () => host.remove() }, container: host });
  await act(async () => root.render(React.createElement(GlobalTooltip)));
  return host;
}

const tips = () => [...dom.window.document.querySelectorAll('[role="tooltip"]')];
// Takes over the clock once GlobalTooltip is mounted (mounting keeps real timers), then moves it past the rest.
const driveClock = (context) => context.mock.timers.enable({ apis: ['setTimeout'] });
const rest = (context) => act(async () => context.mock.timers.tick(TOOLTIP_DELAY_MS + 50));
// One task boundary, for the MutationObserver that notices a removed control; no clock is involved.
const nextTask = () => act(async () => new Promise((resolve) => setImmediate(resolve)));
const over = (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true })));
const out = (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('mouseout', { bubbles: true })));

test('a resting pointer shows the app tip after the delay, and leaving hides it', async (context) => {
  const host = await mount('<button id="b" aria-label="Expand" data-tooltip="Expand"><svg></svg></button>');
  driveClock(context);
  const button = host.querySelector('#b');
  await over(button);
  assert.equal(tips().length, 0, 'not before the rest');
  await rest(context);
  const [tip] = tips();
  assert.ok(tip, 'the tip is shown');
  assert.equal(tip.textContent, 'Expand');
  assert.ok(tip.classList.contains('rail-tooltip'), 'the app’s own dark tip');
  assert.equal(tip.parentElement, dom.window.document.body, 'drawn on the body');
  assert.equal(button.getAttribute('aria-describedby'), tip.id, 'the control is described by its tip while it shows');
  await out(button);
  assert.equal(tips().length, 0, 'gone on leave');
  assert.equal(button.hasAttribute('aria-describedby'), false, 'the description is put back');
});

test('a disabled button and a child of the control show the control’s tip', async (context) => {
  const host = await mount('<button id="b" disabled data-tooltip="Nothing to pull"><span id="inner">Pull</span></button>');
  driveClock(context);
  await over(host.querySelector('#inner'));
  await rest(context);
  assert.equal(tips()[0]?.textContent, 'Nothing to pull');
});

test('a blank tip shows nothing, and neither does anything it wraps', async (context) => {
  const host = await mount('<span data-tooltip="Row"><span id="anchor" data-tooltip=""><button id="inner" data-tooltip="Inner">x</button></span></span>');
  driveClock(context);
  assert.equal(tipFor(host.querySelector('#anchor')), undefined, 'the blank itself');
  assert.equal(tipFor(host.querySelector('#inner')), undefined, 'a control the blank wraps');
  await over(host.querySelector('#inner'));
  await rest(context);
  assert.equal(tips().length, 0);
});

test('pressing and Escape hide the tip; leaving before the rest shows nothing', async (context) => {
  const host = await mount('<button id="b" data-tooltip="Close">x</button>');
  driveClock(context);
  const button = host.querySelector('#b');
  await over(button);
  await out(button);
  await rest(context);
  assert.equal(tips().length, 0, 'left before the rest');
  await over(button);
  await rest(context);
  assert.equal(tips().length, 1);
  await act(async () => button.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(tips().length, 0, 'Escape');
  await over(dom.window.document.body);
  await over(button);
  await rest(context);
  await act(async () => button.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true })));
  assert.equal(tips().length, 0, 'a press');
});

test('keyboard focus shows the tip at once; a control removed from the page takes its tip with it', async () => {
  const host = await mount('<button id="b" data-tooltip="Settings">x</button>');
  const button = host.querySelector('#b');
  const matches = dom.window.Element.prototype.matches;
  // A focus in `jsdom` has no keyboard modality: treat this one as a keyboard focus.
  dom.window.Element.prototype.matches = function stubbed(selector) {
    return selector === ':focus-visible' ? this === button : matches.call(this, selector);
  };
  try {
    await act(async () => button.focus());
  } finally {
    dom.window.Element.prototype.matches = matches;
  }
  assert.equal(tips()[0]?.textContent, 'Settings', 'no wait on keyboard focus');
  await act(async () => button.remove());
  await nextTask();
  assert.equal(tips().length, 0, 'gone with its control');
});

test('a very long tip is cut at the bound, and a missing or blank one is no tip', () => {
  const element = dom.window.document.createElement('span');
  element.dataset.tooltip = 'x'.repeat(5000);
  dom.window.document.body.append(element);
  assert.equal(tipFor(element)?.text.length, 1000);
  element.dataset.tooltip = '   ';
  assert.equal(tipFor(element), undefined);
  assert.equal(tipFor(dom.window.document.body), undefined);
  assert.equal(tipFor(undefined), undefined);
});
