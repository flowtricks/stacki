// Goal: the preview frame never draws a placeholder page. Opening a page, the supervisor restarting the server, an
// automatic restart that moves the server, switching pages and a server on its way never put a skeleton, a spinner, a
// line of loading text or a cover over the frame; the page last drawn stays on show until its replacement has painted
// (docs/ui-loading.md, "The canvas: never a placeholder page"). Preview mode's frame keeps its page across a supervised
// reload the same way, and a design-mode frame with no picture yet is its plain page background.
// Methodology: mount the real PreviewPane, the real PreviewModeFrame and the real DesignFrameTile in JSDOM from one
// bundle (so the supervision bus they read is the one the test publishes to), deliver the frame's own `avb:canvas-ready`
// and load events by hand, and after every step look for any placeholder markup inside the canvas and check which
// document is visible.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/frame-no-skeleton');
fs.mkdirSync(directory, { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { default as PreviewPane } from './src/features/preview/PreviewPane.tsx';",
      "export { publishSupervision, publishSupervisedReload } from './src/features/preview/previewSupervisorBus.ts';",
      "export { PreviewModeFrame } from './src/app/shell/PreviewModeFrame.tsx';",
      "export { DesignFrameTile } from './src/app/designMode/DesignFrameTile.tsx';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'jsx',
  },
  outfile: path.join(directory, 'frame.js'),
  bundle: true,
  format: 'cjs',
  platform: 'node',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

// One drawn frame, then one task: whatever the pane schedules for its next frame (a reveal, a cover) has run before
// the test looks. It waits on the frame itself (pretendToBeVisual runs requestAnimationFrame), not on a duration.
const settle = () => new Promise((resolve) => window.requestAnimationFrame(() => setTimeout(resolve, 0)));

/** Anything that would stand in for the page: a skeleton shape, a spinner, a cover or a loading status. */
const PLACEHOLDER = [
  '.ui-skeleton',
  '.preview-cover',
  '.preview-cover-skeleton',
  '.component-canvas-cover',
  '.dm-skeleton',
  '.spinner',
  '.mini-spinner',
  '.preview-placeholder',
  '[aria-busy="true"]',
  '[role="status"]',
].join(', ');

function installDOM() {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLIFrameElement', 'Element', 'Node']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  global.KeyboardEvent = dom.window.KeyboardEvent;
  global.CustomEvent = dom.window.CustomEvent;
  global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
  global.cancelAnimationFrame = clearTimeout;
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
  global.IS_REACT_ACT_ENVIRONMENT = true;
  return dom;
}

function paneProps() {
  return {
    devUrl: 'http://localhost:4321',
    route: '/',
    devStatus: 'on',
    device: 'desktop',
    crumbs: [],
    onEditRoute() {},
    onDevice() {},
    judgeEvent: async () => ({ tag: 'current' }),
    onCanvasNotice() {},
    guideSubject: 'page',
  };
}

function mount() {
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const bundle = require(path.join(directory, 'frame.js'));
  const root = createRoot(document.getElementById('root'));
  const act = (action) =>
    React.act(async () => {
      action();
      await settle();
    });
  return { React, bundle, root, act };
}

function assertNoPlaceholder(step) {
  const found = [...document.querySelectorAll(PLACEHOLDER)].map((element) => element.className || element.tagName);
  assert.deepEqual(found, [], `${step}: no placeholder stands in for the page`);
}

// The one document on show: visible, not hidden for loading.
function visibleFrames() {
  return [...document.querySelectorAll('iframe')].filter((frame) => frame.style.visibility !== 'hidden');
}

test('opening a page, restarting the preview and switching pages never draw a skeleton over the frame', async () => {
  const dom = installDOM();
  const { React, bundle, root, act } = mount();
  const props = paneProps();
  const render = (patch) =>
    act(() => {
      Object.assign(props, patch);
      root.render(React.createElement(bundle.PreviewPane, props));
    });
  const ready = (frame) =>
    act(() => window.dispatchEvent(new window.MessageEvent('message', { source: frame.contentWindow, data: { type: 'avb:canvas-ready' } })));
  const current = () => document.querySelector('iframe[title="Site preview"]');
  try {
    // A server on its way: the canvas's own background, nothing else.
    await render({ devStatus: 'starting', devUrl: undefined });
    assert.equal(document.querySelector('iframe') === null, true);
    assertNoPlaceholder('starting');
    assert.doesNotMatch(document.body.textContent, /Starting|Loading/);

    // A first load: the frame is there at once and shows itself when it has painted, with no fade.
    await render({ devStatus: 'on', devUrl: 'http://localhost:4321' });
    const first = current();
    assert.ok(first);
    assertNoPlaceholder('first load');
    await ready(first);
    assert.deepEqual(visibleFrames(), [first]);
    assert.equal(first.style.opacity, '', 'The page is revealed at once, never faded in');
    assert.equal(first.style.transition, '');

    // The supervisor restarting a server that stopped answering: the page last drawn stays, uncovered.
    await act(() => bundle.publishSupervision({ kind: 'restarting' }));
    assertNoPlaceholder('supervisor restarting');
    assert.deepEqual(visibleFrames(), [first], 'The page last drawn stays on show while the server restarts');

    // The server back on another port, as main's restart notice reports it: a new document behind the old one.
    await act(() => {
      bundle.publishSupervision({ kind: 'ok' });
      bundle.publishSupervisedReload();
    });
    await render({ devUrl: 'http://localhost:4322', refreshKey: 1 });
    const restarted = current();
    assert.notEqual(restarted, first);
    assertNoPlaceholder('restarted, not painted');
    assert.deepEqual(visibleFrames(), [first], 'The previous page remains until the new one paints');
    assert.equal(restarted.style.visibility, 'hidden');
    await ready(restarted);
    assert.equal(first.isConnected, false, 'The old document goes once the new one has painted');
    assert.deepEqual(visibleFrames(), [restarted]);
    assertNoPlaceholder('restarted, painted');

    // Another page: the same hand-over.
    await render({ route: '/about' });
    const about = current();
    assert.notEqual(about, restarted);
    assertNoPlaceholder('switching pages');
    assert.deepEqual(visibleFrames(), [restarted], 'The previous page remains until the new one paints');
    await ready(about);
    assert.deepEqual(visibleFrames(), [about]);
    assertNoPlaceholder('switched');

    // A preview that stopped for good is not a loading state: it says so and offers Restart (PreviewCover.tsx).
    await act(() => bundle.publishSupervision({ kind: 'stopped' }));
    assert.ok(document.querySelector('[data-preview-cover="stopped"]'));
    assert.equal(document.querySelector('.ui-skeleton') === null, true, 'The stopped screen draws no placeholder page either');
    await act(() => bundle.publishSupervision({ kind: 'ok' }));
  } finally {
    await act(() => root.unmount());
    dom.window.close();
  }
});

test('preview mode keeps its page on show across a supervised reload until the new one loads', async () => {
  const dom = installDOM();
  const { React, bundle, root, act } = mount();
  const frameRef = React.createRef();
  const render = (reloads, source) => act(() => root.render(React.createElement(bundle.PreviewModeFrame, { reloads, source, title: 'Preview', frameRef })));
  try {
    await render(0, 'http://localhost:4321/');
    const first = frameRef.current;
    assert.ok(first);
    assert.deepEqual(visibleFrames(), [first]);
    // A new address for the same document navigates it in place.
    await render(0, 'http://localhost:4321/about');
    assert.equal(frameRef.current, first);
    assert.equal(document.querySelectorAll('iframe').length, 1);

    await render(1, 'http://localhost:4322/about');
    const next = frameRef.current;
    assert.notEqual(next, first, 'A reload is a new document');
    assert.equal(document.querySelectorAll('iframe').length, 2, 'At most the page on show and its replacement');
    assert.deepEqual(visibleFrames(), [first], 'The page on show stays until the new one loads');
    assert.equal(first.style.pointerEvents, 'none', 'The kept page takes no clicks');
    assert.equal(first.getAttribute('aria-hidden'), 'true');
    assertNoPlaceholder('preview mode reloading');

    await act(() => next.dispatchEvent(new window.Event('load')));
    assert.equal(first.isConnected, false);
    assert.deepEqual(visibleFrames(), [next]);
    assert.equal(document.querySelectorAll('iframe').length, 1);
  } finally {
    await act(() => root.unmount());
    dom.window.close();
  }
});

test('preview mode asserts its reload count', async () => {
  const dom = installDOM();
  const { React, bundle, root, act } = mount();
  const frameRef = React.createRef();
  const errors = console.error;
  console.error = () => {};
  try {
    await assert.rejects(
      async () =>
        act(() => root.render(React.createElement(bundle.PreviewModeFrame, { reloads: -1, source: 'http://localhost:4321/', title: 'Preview', frameRef }))),
      /The reload count never goes below zero/,
    );
  } finally {
    console.error = errors;
    await act(() => root.unmount());
    dom.window.close();
  }
});

test('a design-mode frame with no picture yet is its plain page background', async () => {
  const dom = installDOM();
  const { React, bundle, root, act } = mount();
  const frame = { id: 'frame-1', name: 'Home', changedFiles: 0, widthPx: 1280 };
  try {
    await act(() =>
      root.render(
        React.createElement(bundle.DesignFrameTile, {
          frame,
          snapshot: undefined,
          zoom: 1,
          at: { x: 0, y: 0 },
          mark: 'none',
          renaming: false,
          onRenamed() {},
          onRename() {},
        }),
      ),
    );
    const body = document.querySelector('.dm-body');
    assert.ok(body, 'The frame is drawn at once');
    assert.equal(body.querySelector('iframe, .dm-document') === null, true);
    assertNoPlaceholder('design frame without a picture');
  } finally {
    await act(() => root.unmount());
    dom.window.close();
  }
});
