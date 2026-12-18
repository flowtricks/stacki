// Goal: a probe's window (test/helpers/probeWindow.js) is refused on every platform when it would not fit GitHub's
// 1024x768 Windows screen, and fails loudly when a runner grants less than was asked, so a probe can never again write
// its expectation from a size Windows silently clamped (componentCanvasHugChromium, 1200px asked, 1008px drawn).
// Method: the pure size check is driven at, just past and well past each limit, and with granted sizes that match or
// differ; openProbeWindow is driven with a stand-in BrowserWindow that grants a chosen content size and records what
// it was given. Every message is pinned, because the message is the guard's whole value to the next reader.

const test = require('node:test');
const assert = require('node:assert/strict');
const { PROBE_SCREEN, openProbeWindow, probeWindowSizeProblem } = require('../../helpers/probeWindow.js');

const FIT = { width: PROBE_SCREEN.contentWidthPxMax, height: PROBE_SCREEN.contentHeightPxMax };

const tooLarge = (width, height) =>
  `a ${width}x${height} probe window does not fit the 1000x700 content GitHub's 1024x768 Windows screen grants, so Windows would clamp it; ` +
  `ask for less, emulate a larger page with Emulation.setDeviceMetricsOverride, or derive sizes from window.innerWidth/innerHeight in the page`;

const clamped = (granted, asked) =>
  `the probe window was clamped to ${granted} from the ${asked} it asked for, by a screen smaller than the probe assumes; ` +
  `derive sizes from window.innerWidth/innerHeight in the page`;

/** A stand-in BrowserWindow class that grants `granted` content (or what was asked) and records each window. */
const standInWindow = (granted) => {
  const made = [];
  class StandIn {
    constructor(options) {
      this.options = options;
      this.destroyed = false;
      made.push(this);
    }
    getContentSize() {
      return granted === undefined ? [this.options.width, this.options.height] : [granted.width, granted.height];
    }
    destroy() {
      this.destroyed = true;
    }
  }
  return { StandIn, made };
};

test('the limits stay under what a 1024x768 Windows screen grants (1008px of content seen)', () => {
  assert.ok(PROBE_SCREEN.contentWidthPxMax <= 1008);
  assert.ok(PROBE_SCREEN.contentHeightPxMax < 768);
});

test('a window that fits, granted in full, has no problem', () => {
  assert.equal(probeWindowSizeProblem(FIT, undefined), undefined);
  assert.equal(probeWindowSizeProblem(FIT, FIT), undefined);
  assert.equal(probeWindowSizeProblem({ width: 400, height: 300 }, { width: 400, height: 300 }), undefined);
});

test('a window one pixel too wide, or too tall, or both, is refused before any window opens', () => {
  assert.equal(probeWindowSizeProblem({ width: 1001, height: 700 }, undefined), tooLarge(1001, 700));
  assert.equal(probeWindowSizeProblem({ width: 1000, height: 701 }, undefined), tooLarge(1000, 701));
  assert.equal(probeWindowSizeProblem({ width: 1200, height: 800 }, undefined), tooLarge(1200, 800));
  // Refused even where the platform granted it in full: macOS does, and that is how the bug hid.
  assert.equal(probeWindowSizeProblem({ width: 1200, height: 800 }, { width: 1200, height: 800 }), tooLarge(1200, 800));
});

test('a granted size that differs from the one asked for, in either side, is a clamp', () => {
  assert.equal(probeWindowSizeProblem(FIT, { width: 992, height: 700 }), clamped('992x700', '1000x700'));
  assert.equal(probeWindowSizeProblem(FIT, { width: 1000, height: 690 }), clamped('1000x690', '1000x700'));
  assert.equal(probeWindowSizeProblem({ width: 800, height: 600 }, { width: 640, height: 480 }), clamped('640x480', '800x600'));
});

test('openProbeWindow opens a fitting window at its content size, passing the other options through', () => {
  const { StandIn, made } = standInWindow(undefined);
  const win = openProbeWindow(StandIn, { show: false, width: 1000, height: 700, useContentSize: false, webPreferences: { backgroundThrottling: false } });
  assert.equal(win, made[0]);
  assert.deepEqual(win.options, { show: false, width: 1000, height: 700, useContentSize: true, webPreferences: { backgroundThrottling: false } });
  assert.equal(win.destroyed, false);
});

test('openProbeWindow refuses a window too large for the screen, and opens none', () => {
  const { StandIn, made } = standInWindow(undefined);
  assert.throws(() => openProbeWindow(StandIn, { width: 1200, height: 800 }), { message: tooLarge(1200, 800) });
  assert.throws(() => openProbeWindow(StandIn, { width: 1000, height: 701 }), { message: tooLarge(1000, 701) });
  assert.equal(made.length, 0);
});

test('openProbeWindow throws on a clamped window and destroys it', () => {
  const { StandIn, made } = standInWindow({ width: 1000, height: 650 });
  assert.throws(() => openProbeWindow(StandIn, { width: 1000, height: 700 }), { message: clamped('1000x650', '1000x700') });
  assert.equal(made.length, 1);
  assert.equal(made[0].destroyed, true);
});

test('openProbeWindow asserts its own inputs', () => {
  const { StandIn } = standInWindow(undefined);
  assert.throws(() => openProbeWindow(undefined, FIT), { message: 'Assertion failed: openProbeWindow takes Electron BrowserWindow' });
  assert.throws(() => openProbeWindow(StandIn, { width: 0, height: 700 }), { message: 'Assertion failed: openProbeWindow needs a whole, positive width' });
  assert.throws(() => openProbeWindow(StandIn, { width: 999.5, height: 700 }), { message: 'Assertion failed: openProbeWindow needs a whole, positive width' });
  assert.throws(() => openProbeWindow(StandIn, { width: 1000, height: -1 }), { message: 'Assertion failed: openProbeWindow needs a whole, positive height' });
});
