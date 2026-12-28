// Goal: a person sets the canvas height apart from its width, so 100vh measures a visitor's screen and not their own
// tall monitor. The height holds on Desktop, on every breakpoint and after a restart; it never changes the device or
// the width the page is laid out at (so no style lands on another breakpoint); a height taller than the pane scales
// the frame to fit; clearing the field or pressing Fit fills the window again; unusable input changes nothing.
// Method: the pure geometry is asked directly. The real PreviewSizeControls and SizedFrame, on the real
// usePreviewSizing, are mounted in jsdom over a tall pane (1200 by 2480, the monitor this was reported on) and driven
// through the height field as a person does. A restart is a fresh mount on the same storage.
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
    width: 'calc(calc(100% - 18px) * 0.5)',
    minWidth: 'calc(min(100%, 992px) * 0.5)',
    maxWidth: 'calc(1279px * 0.5)',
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

async function mountCanvas(context, options = {}) {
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
  Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => PANE.width });
  Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => PANE.height });
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const handle = {};
  function Canvas() {
    const [device, setDevice] = React.useState('desktop');
    const dimensions = height.usePreviewDimensions();
    const sizing = height.usePreviewSizing(device, dimensions, height.BREAKPOINT_DEFAULTS, { deviceShortcuts: true, desktopFramePx: 1440 }, setDevice);
    handle.device = device;
    handle.sizing = sizing;
    const controls = {
      width: sizing.viewport.width,
      height: sizing.viewport.height,
      chosenHeight: sizing.customHeight,
      scale: sizing.viewport.scale,
      onWidth: sizing.setWidth,
      onHeight: sizing.setHeight,
      onFit: sizing.fit,
    };
    return React.createElement(
      'div',
      { ref: sizing.wrapRef },
      React.createElement(height.PreviewSizeControls, controls),
      React.createElement(height.SizedFrame, { sizing }),
    );
  }
  let root;
  const mount = async () => {
    root = createRoot(window.document.getElementById('root'));
    await act(async () => root.render(React.createElement(Canvas)));
  };
  await mount();
  context.after(async () => {
    await act(async () => root.unmount());
    window.close();
  });
  const field = () => window.document.querySelector('.preview-height-field input');
  const setValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  return {
    field,
    frame: () => window.document.querySelector('.frame-sized'),
    state: () => ({
      device: handle.device,
      width: handle.sizing.viewport.width,
      height: handle.sizing.viewport.height,
      chosen: handle.sizing.customHeight,
    }),
    pick: (device) => act(async () => handle.sizing.pickDevice(device)),
    pressFit: () => act(async () => window.document.querySelector('.preview-size-controls button').click()),
    type: async (text) => {
      await act(async () => field().focus());
      await act(async () => {
        setValue.call(field(), text);
        field().dispatchEvent(new window.Event('input', { bubbles: true }));
      });
      await act(async () => field().blur());
    },
    restart: async () => {
      await act(async () => root.unmount());
      await mount();
    },
  };
}
