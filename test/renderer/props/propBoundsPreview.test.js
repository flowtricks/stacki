// Goal: two promises the instance Settings panel makes about a component's props.
// A number prop with a declared range (`@min 0 @max 1`) never writes a value
// outside it: typing past either end is held in the field and clamped when it is
// committed (blur or Enter), and the steppers and arrow keys stop at the bounds.
// A union prop's dropdown previews each option on the canvas while it is hovered
// and writes nothing; leaving the options or pressing Escape puts the page back;
// a click commits with exactly one source write.
// Method: the real PropsPanel, bundled with esbuild and mounted in jsdom, its
// onSetProp recording every write and re-rendering with it, as the app does. The
// preview is Desktop's own (desktopPropPreview.ts), its canvas messages recorded
// and its settle timer run by a fake clock, so each case reads what the canvas was
// told and what the source was given. The pure helpers the number field uses are
// pinned directly, negative space included: a partial number, a value off the
// step, and a draft that is no number at all.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/prop-bounds-preview');
fs.mkdirSync(directory, { recursive: true });
const entry = path.join(directory, 'entry.js');
fs.writeFileSync(
  entry,
  [
    `export { default as PropsPanel } from ${JSON.stringify(repoPath('src/features/props/PropsPanel.tsx'))};`,
    `export { PropPreviewContext } from ${JSON.stringify(repoPath('src/features/props/propPreviewContext.ts'))};`,
    `export { numberTyped, numberCommitted, numberStepped } from ${JSON.stringify(repoPath('src/features/props/propFieldModel.ts'))};`,
    `export { createDesktopPropPreview, propPreviewInstance, DESKTOP_PROP_LIVE_SETTLE_MS } from ${JSON.stringify(repoPath('src/app/shell/desktopPropPreview.ts'))};`,
  ].join('\n'),
);
const output = path.join(directory, 'bundle.cjs');
buildSync({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window']) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
global.ResizeObserver = dom.window.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
dom.window.Range.prototype.getBoundingClientRect = () => new dom.window.DOMRect();
dom.window.Range.prototype.getClientRects = () => [];
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const ux = require(output);
require('../../helpers/popupDom.js').installPopupDOM(dom.window);

const root = createRoot(document.getElementById('root'));
const noop = () => {};
const BASE = {
  slotOptions: [],
  takesSlotText: false,
  tagOptions: [],
  projectClasses: [],
  layouts: [],
  bindContext: {},
  allowAttrs: false,
  onSetProps: noop,
  onRenameProp: noop,
  onSetText: noop,
  onSetContent: noop,
  onSetInline: noop,
  onOpenCode: noop,
  onSetComment: noop,
};

const INTENSITY = { name: 'intensity', type: 'number', optional: true, default: 0.55, min: 0, max: 1, step: 0.05 };
const VARIANTS = ['inherit', 'display', 'h1', 'h2', 'h3', 'large', 'main', 'small'];
const VARIANT = { name: 'variant', type: 'enum', optional: true, options: VARIANTS };

// One mounted panel: its values, the writes it made, and a way to re-render.
function mount(schema, initial = {}, preview = undefined) {
  const panel = { values: { ...initial }, writes: [], render: noop };
  panel.render = () =>
    root.render(
      React.createElement(
        ux.PropPreviewContext.Provider,
        { value: preview },
        React.createElement(ux.PropsPanel, {
          ...BASE,
          schema,
          valuePolicy: 'instance',
          node: { id: 'n0', kind: 'component', name: 'Heading', props: panel.values, children: undefined },
          onSetProp: (name, value, immediate) => {
            panel.writes.push({ name, value, immediate });
            const next = { ...panel.values };
            if (value === undefined) {
              delete next[name];
            } else {
              next[name] = value;
            }
            panel.values = next;
            panel.render();
          },
        }),
      ),
    );
  act(panel.render);
  return panel;
}
const unmount = () => act(() => root.render(React.createElement(React.Fragment)));

function field(name) {
  const found = [...document.querySelectorAll('.prop-label')].find((item) => item.firstChild?.textContent === name || item.textContent === name);
  assert.ok(found, `a label for ${name}`);
  return found.closest('.props-field');
}
function typeInto(input, text) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  act(() => {
    setter.call(input, text);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}
const key = (element, name, extra = {}) =>
  act(() => element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...extra })));
const blur = (input) => act(() => input.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })));
const values = (panel, name) => panel.writes.filter((write) => write.name === name).map((write) => write.value?.value);

test('the number helpers hold what the range rejects and clamp it on commit', () => {
  assert.deepEqual(ux.numberTyped(INTENSITY, ''), { kind: 'clear' });
  assert.deepEqual(ux.numberTyped(INTENSITY, '0.5'), { kind: 'write', text: '0.5' });
  assert.deepEqual(ux.numberTyped(INTENSITY, '1.1'), { kind: 'hold', text: '1.1' }, 'past max is held');
  assert.deepEqual(ux.numberTyped(INTENSITY, '-0.2'), { kind: 'hold', text: '-0.2' }, 'past min is held');
  assert.deepEqual(ux.numberTyped(INTENSITY, '-'), { kind: 'hold', text: '-' }, 'a partial number is held');
  assert.deepEqual(ux.numberTyped(INTENSITY, '0.33'), { kind: 'hold', text: '0.33' }, 'off the step is held');
  assert.deepEqual(ux.numberTyped({ name: 'n', type: 'number' }, '1e9'), { kind: 'write', text: '1e9' }, 'an unbounded field writes what is typed');
  assert.equal(ux.numberCommitted(INTENSITY, '1.1'), '1');
  assert.equal(ux.numberCommitted(INTENSITY, '-4'), '0');
  assert.equal(ux.numberCommitted(INTENSITY, '0.33'), '0.35', 'rounded onto the step');
  assert.equal(ux.numberCommitted(INTENSITY, 'abc'), undefined, 'no number: the source value stays');
  assert.equal(ux.numberStepped(INTENSITY, 1, 1, { shiftKey: false, altKey: false }), '1', 'a step stops at max');
  assert.equal(ux.numberStepped(INTENSITY, 0, -1, { shiftKey: true, altKey: false }), '0', 'a big step stops at min');
  assert.equal(ux.numberStepped(INTENSITY, 0.5, 1, { shiftKey: false, altKey: false }), '0.55', 'the field moves by its own step');
  const exclusive = { name: 'n', type: 'number', min: 0, minExclusive: true, max: 10 };
  assert.ok(Number(ux.numberCommitted(exclusive, '0')) > 0, 'an exclusive bound is never reached');
});

test('typing past max or min writes nothing out of range, and commit clamps', () => {
  const panel = mount([INTENSITY], { intensity: { type: 'expr', value: '0.5' } });
  const input = field('intensity').querySelector('input');
  assert.match(input.getAttribute('data-tooltip'), /Accepts 0–1, steps of 0.05/, 'the range is in the tooltip');
  typeInto(input, '1.1');
  assert.equal(input.value, '1.1', 'what is typed stays visible');
  assert.deepEqual(values(panel, 'intensity'), [], 'nothing past max reaches the source');
  key(input, 'Enter');
  assert.deepEqual(panel.writes.at(-1), { name: 'intensity', value: { type: 'expr', value: '1' }, immediate: true }, 'Enter clamps to max');
  assert.equal(input.value, '1');
  typeInto(input, '-3');
  assert.equal(values(panel, 'intensity').length, 1, 'past min is held too');
  blur(input);
  assert.deepEqual(panel.writes.at(-1)?.value, { type: 'expr', value: '0' }, 'blur clamps to min');
  typeInto(input, '0.25');
  assert.deepEqual(panel.writes.at(-1)?.value, { type: 'expr', value: '0.25' }, 'an accepted number is written as typed');
  typeInto(input, 'oops');
  blur(input);
  assert.deepEqual(panel.values.intensity, { type: 'expr', value: '0.25' }, 'a draft that is no number reverts');
  assert.equal(input.value, '0.25');
  for (const write of panel.writes) {
    const number = Number(write.value?.value);
    assert.ok(number >= 0 && number <= 1, `every write is inside the range (${write.value?.value})`);
  }
  unmount();
});

test('the steppers and arrow keys stop at the bounds', () => {
  const panel = mount([INTENSITY], { intensity: { type: 'expr', value: '0.95' } });
  const input = field('intensity').querySelector('input');
  key(input, 'ArrowUp');
  assert.deepEqual(panel.values.intensity, { type: 'expr', value: '1' });
  key(input, 'ArrowUp', { shiftKey: true });
  assert.deepEqual(panel.values.intensity, { type: 'expr', value: '1' }, 'ArrowUp at max stays at max');
  act(() => field('intensity').querySelector('button[aria-label="Increase"]').click());
  assert.deepEqual(panel.values.intensity, { type: 'expr', value: '1' }, 'the stepper at max stays at max');
  act(() =>
    field('intensity')
      .querySelector('button[aria-label="Decrease"]')
      .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, shiftKey: true })),
  );
  assert.deepEqual(panel.values.intensity, { type: 'expr', value: '0.5' }, 'Shift steps by ten of its steps');
  typeInto(input, '7');
  key(input, 'ArrowDown');
  assert.deepEqual(panel.values.intensity, { type: 'expr', value: '1' }, 'a step from an out-of-range draft lands inside');
  assert.ok(
    panel.writes.every((write) => Number(write.value?.value) <= 1),
    'no step wrote past max',
  );
  unmount();
});

// A fake clock for the preview's settle timer: scheduled runs wait until `tick`. Hovers are sent at once.
function previewHarness() {
  const sent = [];
  const queue = [];
  const preview = ux.createDesktopPropPreview(
    { component: 'src/components/typography/Heading.astro', target: '3' },
    {
      send: (message) => sent.push(message),
      schedule: (delayMs, run) => {
        assert.equal(delayMs, ux.DESKTOP_PROP_LIVE_SETTLE_MS);
        const job = { run, live: true };
        queue.push(job);
        return () => {
          job.live = false;
        };
      },
    },
  );
  const tick = () => {
    for (const job of queue.splice(0)) {
      if (job.live) {
        job.run();
      }
    }
  };
  return { preview, sent, tick };
}
const option = (label) => [...document.querySelectorAll('.dd-option')].find((row) => row.querySelector('.dd-option-label')?.textContent === label);
// React reads enter and leave from mouseover and mouseout, as a browser sends them.
const pointerInto = () => new dom.window.MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body });
const pointerOutOf = () => new dom.window.MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body });
const hover = async (label) => {
  await act(async () => option(label).dispatchEvent(pointerInto()));
  // Dropdown waits one frame before it previews (Dropdown.tsx, useDropdownActions).
  await act(async () => new Promise((resolve) => dom.window.requestAnimationFrame(() => resolve())));
};

test('hovering an option previews it on the canvas, and leaving reverts, with no write', async () => {
  const { preview, sent, tick } = previewHarness();
  const panel = mount([VARIANT], { variant: { type: 'string', value: 'h2' } }, preview);
  const trigger = field('variant').querySelector('.dd-trigger');
  await act(async () => trigger.dispatchEvent(pointerInto()));
  await act(async () => trigger.click());
  assert.equal(sent[0].type, 'avb:variant-prefetch', 'opening the list asks the canvas to render every option ahead');
  assert.deepEqual(
    sent[0].overrides.map((override) => override.value),
    VARIANTS,
  );
  await hover('display');
  await hover('h1');
  assert.deepEqual(
    sent.slice(1).map((message) => message.override.value),
    ['display', 'h1'],
    'each hover is sent at once, without a debounce: the canvas keeps one render on its way',
  );
  await act(async () => document.querySelector('.dd-list').dispatchEvent(pointerOutOf()));
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' }, 'moving off the options reverts the canvas');
  await hover('large');
  assert.equal(sent.at(-2).override.value, 'large', 'the hovered option is asked for first');
  assert.equal(sent.filter((message) => message.type === 'avb:variant-prefetch').length, 2, 'coming back to the list renders the options ahead again');
  key(trigger, 'Escape');
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' }, 'Escape reverts the canvas');
  assert.deepEqual(panel.writes, [], 'a preview never writes to the source');
  assert.deepEqual(panel.values.variant, { type: 'string', value: 'h2' });
  unmount();
  preview.dispose();
});

test('clicking a previewed option commits it with exactly one source write', async () => {
  const { preview, sent, tick } = previewHarness();
  const panel = mount([VARIANT], { variant: { type: 'string', value: 'h2' } }, preview);
  const trigger = field('variant').querySelector('.dd-trigger');
  await act(async () => trigger.dispatchEvent(pointerInto()));
  await act(async () => trigger.click());
  await hover('display');
  assert.equal(sent.at(-1).override.value, 'display');
  await act(async () => option('display').click());
  assert.deepEqual(panel.writes, [{ name: 'variant', value: { type: 'string', value: 'display' }, immediate: true }], 'one write: the pick');
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-commit' }, 'the canvas keeps the preview for the write to replace');
  assert.equal(sent.filter((message) => message.type === 'avb:variant-cancel').length, 0, 'a commit is not undone');
  unmount();
  preview.dispose();
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-commit' }, 'nothing is left to clean up after a commit');
});

test('a click with no hover first still shows the picked option, then commits it, with one write', async () => {
  const { preview, sent, tick } = previewHarness();
  const panel = mount([VARIANT], { variant: { type: 'string', value: 'h2' } }, preview);
  const trigger = field('variant').querySelector('.dd-trigger');
  await act(async () => trigger.dispatchEvent(pointerInto()));
  await act(async () => trigger.click());
  await act(async () => option('display').click());
  assert.deepEqual(
    sent.map((message) => message.type).filter((type) => type !== 'avb:variant-prefetch'),
    ['avb:variant', 'avb:variant-commit'],
    'show then commit, in that order: the canvas goes from the old value straight to the picked one',
  );
  assert.equal(sent.find((message) => message.type === 'avb:variant').override.value, 'display');
  assert.equal(panel.writes.length, 1, 'one write');
  unmount();
  preview.dispose();
});

test('a picked option already on show is asked for once, and picking A then B then C holds each in turn', async () => {
  const { preview, sent } = previewHarness();
  const show = (value) => {
    preview.prepare('variant', VARIANTS);
    preview.hover(value);
  };
  show('h1');
  preview.commit();
  show('h2');
  preview.commit();
  show('h3');
  preview.commit();
  assert.deepEqual(
    sent.map((message) => (message.type === 'avb:variant' ? message.override.value : message.type)),
    ['h1', 'avb:variant-commit', 'h2', 'avb:variant-commit', 'h3', 'avb:variant-commit'],
    'never a cancel, never a value but the picked one',
  );
  preview.dispose();
  assert.equal(sent.length, 6, 'nothing is left to clean up after a commit');
});

test('a preview always cleans up, and an instance outside the project has none', () => {
  const { preview, sent } = previewHarness();
  preview.prepare('variant', VARIANTS);
  preview.open();
  preview.dispose();
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' }, 'renders made ahead are dropped with the panel');
  preview.hover('h3');
  preview.dispose();
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' }, 'a shown preview is reverted when its panel goes');
  preview.hover('constructor');
  assert.equal(ux.propPreviewInstance('/p/node_modules/x/Card.astro', '/p', '3'), undefined, 'a package component is not marked');
  assert.equal(ux.propPreviewInstance('/p/src/components/Card.astro', '/p', undefined), undefined, 'no marker path, no preview');
  assert.deepEqual(ux.propPreviewInstance('/p/src/components/Card.astro', '/p/', 'src/pages/x.astro|2'), {
    component: 'src/components/Card.astro',
    target: 'src/pages/x.astro|2',
  });
});

// A nudged number showed on the canvas only after its save and render, about two seconds
// into a run of arrow keys. Each value now shows at once, and the preview ends when the
// edits pause, so an undo is never hidden behind an override.
test('a live value shows at once, replaces the last, and settles after a pause', () => {
  const sent = [];
  const timers = [];
  const preview = ux.createDesktopPropPreview(
    { component: 'src/components/Heading.astro', target: '0.1' },
    {
      send: (message) => sent.push(message),
      schedule: (delayMs, run) => {
        const timer = { delayMs, run, live: true };
        timers.push(timer);
        return () => {
          timer.live = false;
        };
      },
    },
  );
  preview.live('maxWidth', 6);
  preview.live('maxWidth', 5);
  assert.deepEqual(
    sent.map((message) => message.override.value),
    [6, 5],
  );
  const running = timers.filter((timer) => timer.live);
  assert.equal(running.length, 1, 'only the last value waits to settle');
  assert.equal(running[0].delayMs, ux.DESKTOP_PROP_LIVE_SETTLE_MS);
  running[0].run();
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' });
});

// A panel can be replaced with its list open, and no close runs then.
test('a list that goes away while previewing puts the canvas back', async () => {
  const { preview, sent, tick } = previewHarness();
  mount([VARIANT], { variant: { type: 'string', value: 'h2' } }, preview);
  await act(async () => field('variant').querySelector('.dd-trigger').click());
  await hover('h1');
  assert.equal(sent.at(-1).override.value, 'h1');
  unmount();
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' });
  preview.dispose();
});

// The owner's case: a Heading whose `size` is a union of numbers (0 to 6), set to 2.
const SIZE = { name: 'size', type: 'enum', optional: true, numeric: true, options: ['0', '1', '2', '3', '4', '5', '6'] };

test('a numeric union previews the number it names; the current value and a run across every option ask once at most', async () => {
  const { preview, sent, tick } = previewHarness();
  const panel = mount([SIZE], { size: { type: 'expr', value: '2' } }, preview);
  const trigger = field('size').querySelector('.dd-trigger');
  await act(async () => trigger.dispatchEvent(pointerInto()));
  await act(async () => trigger.click());
  const shown = () => sent.filter((message) => message.type === 'avb:variant');
  await hover('2');
  assert.deepEqual(shown(), [], 'hovering the value already written asks for nothing');
  for (const label of ['0', '1', '3', '4', '5', '6']) {
    await hover(label);
  }
  assert.deepEqual(
    shown().map((message) => message.override.value),
    [0, 1, 3, 4, 5, 6],
    'each option crossed is told to the canvas, as a number; it renders only the latest',
  );
  assert.deepEqual(shown().at(-1).override, { component: 'src/components/typography/Heading.astro', target: '3', prop: 'size', value: 6 });
  key(trigger, 'Escape');
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-cancel' }, 'Escape reverts the canvas');
  assert.deepEqual(panel.writes, [], 'no write, so no undo entry');
  await act(async () => trigger.click());
  await hover('0');
  await act(async () => option('0').click());
  assert.deepEqual(panel.writes, [{ name: 'size', value: { type: 'expr', value: '0' }, immediate: true }], 'the pick is the one write');
  assert.deepEqual(sent.at(-1), { type: 'avb:variant-commit' });
  unmount();
  preview.dispose();
});
