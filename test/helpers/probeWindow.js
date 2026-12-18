// Opens an Electron probe's window at a size every runner grants, and fails loudly when one does not.
//
// Why: GitHub's Windows runner has a 1024x768 screen, and Windows clamps a window to its screen, hidden or not. A
// probe that asked for 1200x800 got a 1008px wide page there, while macOS and Linux granted the whole request; a test
// that wrote its expectation from the request (componentCanvasHugChromium's "natural" width) then failed every night
// on Windows alone, and nothing on a developer's Mac could show it. Two checks close that gap:
//
// - A request larger than PROBE_SCREEN, the content a 1024x768 Windows screen grants with room to spare, is refused
//   on every platform, before any window opens. This is the check that runs on macOS: it fails at the first local run,
//   not on the first Windows night. A larger request was never honoured on Windows, so refusing it removes nothing.
// - The content size granted is compared with the one asked for, and a difference is thrown with both sizes. This
//   catches a runner whose screen is smaller still, or a window manager that shrinks a window for its own reasons.
//
// A probe that needs a page wider or taller than PROBE_SCREEN emulates it with Chromium's device metrics override
// (componentCanvasFitChromium does), and a probe that only needs "the page's width" reads window.innerWidth in the page
// rather than repeating a number from the test.
//
// Runs inside the probe's Electron main process: the probe requires it by absolute path, as it does capturePage.js.

const PROBE_SCREEN = Object.freeze({
  // GitHub's windows-latest screen is 1024x768. Windows keeps a window's outer size to the screen: a 1200px request
  // came back 1008px of content (8px of frame each side), and the title bar and frame take about 39px of height. These
  // limits stay under both, so no runner clamps a window this helper opened.
  contentWidthPxMax: 1000,
  contentHeightPxMax: 700,
});

/**
 * Why a probe window of `requested` content size (asked for) and `granted` (what the platform gave) cannot hold the
 * probe's checks, or undefined when it can. Pure, so its message is the same wherever it is raised.
 */
function probeWindowSizeProblem(requested, granted) {
  const asked = `${String(requested.width)}x${String(requested.height)}`;
  if (requested.width > PROBE_SCREEN.contentWidthPxMax || requested.height > PROBE_SCREEN.contentHeightPxMax) {
    return (
      `a ${asked} probe window does not fit the ${String(PROBE_SCREEN.contentWidthPxMax)}x${String(PROBE_SCREEN.contentHeightPxMax)} ` +
      `content GitHub's 1024x768 Windows screen grants, so Windows would clamp it; ask for less, emulate a larger page with ` +
      `Emulation.setDeviceMetricsOverride, or derive sizes from window.innerWidth/innerHeight in the page`
    );
  }
  if (granted === undefined) {
    return undefined;
  }
  if (granted.width === requested.width) {
    if (granted.height === requested.height) {
      return undefined;
    }
  }
  return (
    `the probe window was clamped to ${String(granted.width)}x${String(granted.height)} from the ${asked} it asked for, by a ` +
    `screen smaller than the probe assumes; derive sizes from window.innerWidth/innerHeight in the page`
  );
}

/**
 * A new BrowserWindow whose content is exactly `options.width` x `options.height`, or a thrown error that says why it
 * cannot be. Every other option is passed to BrowserWindow as given; the size is always the content size.
 */
function openProbeWindow(BrowserWindow, options) {
  if (typeof BrowserWindow !== 'function') {
    throw new Error('Assertion failed: openProbeWindow takes Electron BrowserWindow');
  }
  if (!Number.isSafeInteger(options.width) || options.width <= 0) {
    throw new Error('Assertion failed: openProbeWindow needs a whole, positive width');
  }
  if (!Number.isSafeInteger(options.height) || options.height <= 0) {
    throw new Error('Assertion failed: openProbeWindow needs a whole, positive height');
  }
  const requested = { width: options.width, height: options.height };
  const refused = probeWindowSizeProblem(requested, undefined);
  if (refused !== undefined) {
    throw new Error(refused);
  }
  const win = new BrowserWindow({ ...options, useContentSize: true });
  const [width, height] = win.getContentSize();
  const clamped = probeWindowSizeProblem(requested, { width, height });
  if (clamped !== undefined) {
    win.destroy();
    throw new Error(clamped);
  }
  return win;
}

module.exports = { PROBE_SCREEN, openProbeWindow, probeWindowSizeProblem };
