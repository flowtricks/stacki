// Goal: a person sets the canvas height apart from its width, so 100vh measures a visitor's screen and not their own
// tall monitor. The height holds on Desktop, on every breakpoint and after a restart; it never changes the device or
// the width the page is laid out at (so no style lands on another breakpoint); a height taller than the pane scales
// the frame to fit; clearing the field, its clear button or Fit fills the window again; unusable input changes nothing.
// A dragged height is a look at one project: it is never stored. A drag follows the pointer at the scale it began at, with
// no jump at either end, and one that reaches the pane's end fills it. The component canvas has no height to choose.
// Method: the pure geometry is asked directly. The real PreviewSizeControls and SizedFrame, on the real
// usePreviewSizing, are mounted in jsdom over a tall pane (1200 by 2480, the monitor this was reported on) or a low one,
// and driven through the height field and the handles as a person does. jsdom lays nothing out, so a frame's offset size
// is its inline pixel size, or the pane's where it fills. A restart is a fresh mount on the same storage.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/canvas-height');
fs.mkdirSync(directory, { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { PreviewSizeControls } from './src/features/preview/PreviewSizeControls.tsx';",
      "export { SizedFrame } from './src/features/preview/SizedFrame.tsx';",
      "export { usePreviewSizing, usePreviewDimensions } from './src/features/preview/usePreviewSizing.ts';",
      "export { fluidFrameStyle, parsePreviewHeight, previewViewport } from './src/features/preview/previewViewport.ts';",
      "export { BREAKPOINT_DEFAULTS } from './shared/properties/projectBreakpoints.ts';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'jsx',
  },
  outfile: path.join(directory, 'height.js'),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const height = require(path.join(directory, 'height.js'));

const PANE = { width: 1200, height: 2480 };
const LOW_PANE = { width: 1200, height: 600 };
const STORAGE_KEY = 'stacki.preview.canvasHeight';

test('a height is whole pixels inside the limits; anything else is refused', () => {
  assert.equal(height.parsePreviewHeight('160'), 160);
  assert.equal(height.parsePreviewHeight(' 900 '), 900);
  assert.equal(height.parsePreviewHeight('7680'), 7680);
  for (const refused of ['', '159', '7681', '-900', '900.5', '9e2', '90000', '900px', 'tall']) {
    assert.equal(height.parsePreviewHeight(refused), undefined, `refused: ${refused}`);
  }
});

test('the frame keeps the chosen height and scales to fit the side that is short of room', () => {
  // Without a height, a page wider than the pane is taller than the monitor itself: the reported bug.
  assert.ok(height.previewViewport(1600, PANE, undefined).height > PANE.height);
  // With one, the width alone decides the scale.
  const wide = height.previewViewport(1600, PANE, 900);
  assert.deepEqual([wide.width, wide.height, wide.scale], [1600, 900, (1200 - 24) / 1600]);
  // Taller than the pane: the height decides it, on a framed and on a filling canvas.
  const low = { width: 1200, height: 600 };
  const framed = height.previewViewport(390, low, 844);
  assert.deepEqual([framed.width, framed.height, framed.scale], [390, 844, (600 - 32) / 844]);
  const filling = height.previewViewport(undefined, low, 1200);
  assert.deepEqual([filling.height, filling.scale], [1200, 0.5]);
  assert.equal(filling.width, height.previewViewport(undefined, low, undefined).width, 'the page keeps its layout width');
  // Never scaled up, and an unmeasured pane is not a pane 0px tall.
  assert.equal(height.previewViewport(undefined, PANE, 300).scale, 1);
  assert.equal(height.previewViewport(undefined, { width: 0, height: 0 }, 900).scale, 1);
});

test('the overlay layer of a scaled filling frame is scaled with it', () => {
  const bounds = { widthPxMin: 992, widthPxMax: 1279 };
  assert.deepEqual(height.fluidFrameStyle(bounds), { width: 'calc(100% - 18px)', minWidth: 'min(100%, 992px)', maxWidth: '1279px' });
  assert.deepEqual(height.fluidFrameStyle(bounds, 0.5), {
    width: 'calc(50% - 9px)',
    minWidth: 'min(50%, 496px)',
    maxWidth: '639.5px',
  });
  assert.throws(() => height.fluidFrameStyle(bounds, 0), /the scale is positive/);
});

test('a typed height holds on every device and after a restart, until it is cleared or Fit is pressed', async (context) => {
  const canvas = await mountCanvas(context);
  assert.deepEqual(canvas.state(), { device: 'desktop', width: 1182, height: 2480, chosen: undefined });
  assert.equal(canvas.frame().style.height, '100%');
  assert.equal(canvas.field().value, '2480', 'the field shows the height in use');

  await canvas.type('900');
  assert.deepEqual(canvas.state(), { device: 'desktop', width: 1182, height: 900, chosen: 900 }, 'Desktop stays Desktop, at its own width');
  assert.equal(canvas.frame().style.height, '900px');

  await canvas.pick('phone');
  assert.equal(canvas.state().height, 900);
  await canvas.pick('desktop');
  assert.deepEqual(canvas.state(), { device: 'desktop', width: 1182, height: 900, chosen: 900 }, 'back on Desktop, still 900');

  await canvas.type('12');
  assert.equal(canvas.state().chosen, 900, 'an unusable entry is dropped');
  assert.equal(canvas.field().value, '900');

  await canvas.restart();
  assert.equal(canvas.state().chosen, 900, 'the height is remembered');

  await canvas.type('');
  assert.equal(canvas.state().chosen, undefined);
  assert.equal(canvas.frame().style.height, '100%');
  assert.equal(canvas.field().value, '2480');
  await canvas.type('');
  assert.equal(canvas.field().value, '2480', 'clearing a height that was never chosen puts the field back');

  await canvas.type('800');
  await canvas.pressFit();
  assert.deepEqual(canvas.state(), { device: 'desktop', width: 1182, height: 2480, chosen: undefined });
  await canvas.restart();
  assert.equal(canvas.state().chosen, undefined, 'a cleared height stays cleared');
});

test('a stored height that is not one is no choice', async (context) => {
  const canvas = await mountCanvas(context, { stored: '{"height":900}' });
  assert.equal(canvas.state().chosen, undefined);
  assert.equal(canvas.frame().style.height, '100%');
});

test('the bar shows a chosen height with a button that gives it up, and always the size in whole digits', async (context) => {
  const canvas = await mountCanvas(context);
  assert.equal(canvas.clearButton(), undefined, 'nothing to undo while the canvas fills the window');
  await canvas.type('900');
  assert.ok(canvas.clearButton().getAttribute('aria-label').length > 0, 'the icon button is named');
  await canvas.type('0900');
  assert.equal(canvas.field().value, '900', 'an entry equal to the height in use is written back');
  await canvas.press(canvas.clearButton());
  assert.deepEqual(canvas.state(), { device: 'desktop', width: 1182, height: 2480, chosen: undefined });
  assert.equal(canvas.clearButton(), undefined);
  assert.equal(canvas.stored(), undefined);
});

test('a dragged height is a look at this project: another project, or a restart, goes back to the typed one', async (context) => {
  const canvas = await mountCanvas(context);
  await canvas.type('900');
  await canvas.drag('s', { y: -200 });
  assert.equal(canvas.state().chosen, 700);
  assert.equal(canvas.stored(), '900', 'the drag stores nothing');
  await canvas.openProject('/other');
  assert.equal(canvas.state().chosen, 900);
  await canvas.openProject('/site');
  assert.equal(canvas.state().chosen, 700);
  await canvas.restart();
  assert.equal(canvas.state().chosen, 900);
});

test('a height dragged out to the end of the pane fills it, and goes on filling it', async (context) => {
  const canvas = await mountCanvas(context);
  await canvas.drag('s', { y: -1 });
  assert.equal(canvas.state().chosen, 2479, 'the first pixel moves the frame by one');
  await canvas.drag('s', { y: 500 });
  assert.equal(canvas.state().chosen, undefined);
  assert.equal(canvas.frame().style.height, '100%');
  // From a frame that already filled: React sees no change, and the frame must not keep the drag's own pixels.
  await canvas.drag('s', { y: 40 });
  assert.equal(canvas.frame().style.height, '100%');
  // A framed width fills the pane less its gutter.
  await canvas.pick('phone');
  await canvas.drag('s', { y: -100 });
  assert.equal(canvas.state().chosen, 2480 - 32 - 100);
  await canvas.drag('s', { y: 100 });
  assert.equal(canvas.state().chosen, undefined);
  assert.equal(canvas.frame().style.height, '2448px');
});

test('a page taller than the pane keeps its scale through a height drag, and fits again at the next choice', async (context) => {
  const canvas = await mountCanvas(context, { pane: LOW_PANE });
  await canvas.type('1200');
  assert.equal(canvas.scale(), 0.5);
  await canvas.drag('s', { y: -1 });
  assert.equal(canvas.state().chosen, 1198, 'one screen pixel is two page pixels, with no jump to start');
  await canvas.drag('s', { y: -99 });
  assert.deepEqual([canvas.state().chosen, canvas.scale()], [1000, 0.5], 'the frame stays where it was let go');
  await canvas.drag('s', { y: 400 });
  assert.equal(canvas.state().chosen, 1200, 'no further than the pane at that scale');
  await canvas.drag('s', { y: -100 });
  await canvas.type('960');
  assert.equal(canvas.scale(), 0.625, 'a typed height fits the pane');
  await canvas.drag('s', { y: -100 });
  assert.deepEqual([canvas.state().chosen, canvas.scale()], [800, 0.625]);
  await canvas.pick('desktop');
  assert.equal(canvas.scale(), 0.75, 'a picked device fits the pane');
});

test('a side drag of a height-bound page follows the pointer at the scale it is drawn at', async (context) => {
  const canvas = await mountCanvas(context, { pane: LOW_PANE });
  await canvas.type('1200');
  await canvas.drag('e', { x: -71 });
  const scale = (600 - 32) / 1200;
  assert.deepEqual([canvas.state().device, canvas.state().width], ['custom', Math.round(1182 - (2 * 71) / scale)]);
  assert.equal(canvas.scale(), scale);
  // After a height drag the held scale holds through a width drag too.
  await canvas.drag('s', { y: -100 });
  assert.equal(canvas.scale(), scale);
  await canvas.drag('e', { x: -20 });
  assert.equal(canvas.scale(), scale);
});

test('a dragged height is whole pixels and never past the limit, at any scale', async (context) => {
  const canvas = await mountCanvas(context);
  await canvas.typeWidth('1601');
  await canvas.type('900');
  await canvas.drag('s', { y: 777 });
  assert.ok(Number.isSafeInteger(canvas.state().chosen), `whole pixels: ${canvas.state().chosen}`);
  await canvas.typeWidth('7680');
  await canvas.drag('s', { y: 5000 });
  assert.equal(canvas.state().chosen, 7680);
});

test('a chosen height passes over the component canvas and the all-breakpoints view, and comes back after them', async (context) => {
  const canvas = await mountCanvas(context);
  await canvas.type('900');
  await canvas.showPageHeight('pane');
  assert.deepEqual(canvas.state(), { device: 'desktop', width: 1182, height: 2480, chosen: undefined });
  assert.equal(canvas.field(), undefined, 'no field for a height that does not apply');
  assert.equal(canvas.handle('s'), undefined, 'nor a handle');
  await canvas.pressFit();
  assert.equal(canvas.stored(), '900', 'Fit there gives up no height it does not show');
  await canvas.showPageHeight('chosen');
  assert.equal(canvas.state().chosen, 900);
  await canvas.pick('canvas');
  await canvas.pick('desktop');
  assert.equal(canvas.state().chosen, 900);
});

test('without storage a height lasts as long as the window', async (context) => {
  const canvas = await mountCanvas(context, { storage: 'refused' });
  await canvas.type('900');
  assert.equal(canvas.state().chosen, 900);
  await canvas.press(canvas.clearButton());
  assert.equal(canvas.state().chosen, undefined);
});

async function mountCanvas(context, options = {}) {
  const pane = options.pane ?? PANE;
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  const { window } = dom;
  if (options.stored !== undefined) {
    window.localStorage.setItem(STORAGE_KEY, options.stored);
  }
  class Observer {
    observe() {}
    disconnect() {}
  }
  const globals = { window, document: window.document, localStorage: window.localStorage, HTMLElement: window.HTMLElement, ResizeObserver: Observer };
  for (const [name, value] of Object.entries({ ...globals, IS_REACT_ACT_ENVIRONMENT: true })) {
    Object.defineProperty(global, name, { value, configurable: true, writable: true });
  }
  global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  global.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  if (options.storage === 'refused') {
    Object.defineProperty(global, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('storage is refused here');
      },
    });
  }
  const layout = (name, read) => Object.defineProperty(window.HTMLElement.prototype, name, { configurable: true, get: read });
  const inline = (length, filled) => (length.endsWith('px') && !length.startsWith('calc') ? Math.round(Number.parseFloat(length)) : filled);
  layout('clientWidth', () => pane.width);
  layout('clientHeight', () => pane.height);
  layout('offsetWidth', function () {
    return inline(this.style.width, pane.width - 18);
  });
  layout('offsetHeight', function () {
    return inline(this.style.height, pane.height);
  });
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const handle = {};
  const shown = { projectKey: '/site', pageHeight: 'chosen' };
  function Canvas() {
    const [device, setDevice] = React.useState('desktop');
    const dimensions = height.usePreviewDimensions(shown.projectKey);
    const room = { deviceShortcuts: true, desktopFramePx: 1440, pageHeight: shown.pageHeight };
    const sizing = height.usePreviewSizing(device, dimensions, height.BREAKPOINT_DEFAULTS, room, setDevice);
    handle.device = device;
    handle.sizing = sizing;
    return React.createElement(
      'div',
      { ref: sizing.wrapRef },
      React.createElement(height.PreviewSizeControls, sizing.controls),
      React.createElement(height.SizedFrame, { sizing }),
    );
  }
  let root;
  const render = () => act(async () => root.render(React.createElement(Canvas)));
  const mount = async () => {
    root = createRoot(window.document.getElementById('root'));
    await render();
  };
  await mount();
  context.after(async () => {
    await act(async () => root.unmount());
    window.close();
  });
  const find = (selector) => window.document.querySelector(selector) ?? undefined;
  const field = () => find('.preview-height-field input');
  const typeInto = async (input, text) => {
    await act(async () => input().focus());
    await act(async () => {
      setValue.call(input(), text);
      input().dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    await act(async () => input().blur());
  };
  const press = (button) => act(async () => button.click());
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  return {
    field,
    frame: () => window.document.querySelector('.frame-sized'),
    state: () => ({
      device: handle.device,
      width: handle.sizing.viewport.width,
      height: handle.sizing.viewport.height,
      chosen: handle.sizing.controls.chosenHeight,
    }),
    pick: (device) => act(async () => handle.sizing.pickDevice(device)),
    scale: () => handle.sizing.viewport.scale,
    stored: () => window.localStorage.getItem(STORAGE_KEY) ?? undefined,
    clearButton: () => find('.preview-height-clear'),
    handle: (edge) => find(`.rz-${edge}`),
    press,
    pressFit: () => press(find('.preview-fit')),
    openProject: async (projectKey) => {
      shown.projectKey = projectKey;
      await render();
    },
    showPageHeight: async (pageHeight) => {
      shown.pageHeight = pageHeight;
      await render();
    },
    // A press on a handle, one move and a release, in screen pixels.
    drag: async (edge, by) => {
      const from = { x: 600, y: 300 };
      const to = { x: from.x + (by.x ?? 0), y: from.y + (by.y ?? 0) };
      const pointer = (type, at) => new window.MouseEvent(type, { bubbles: true, button: 0, clientX: at.x, clientY: at.y });
      await act(async () => find(`.rz-${edge}`).dispatchEvent(pointer('pointerdown', from)));
      await act(async () => window.dispatchEvent(pointer('pointerup', to)));
    },
    type: (text) => typeInto(field, text),
    typeWidth: (text) => typeInto(() => find('.preview-width-field input'), text),
    restart: async () => {
      await act(async () => root.unmount());
      await mount();
    },
  };
}
