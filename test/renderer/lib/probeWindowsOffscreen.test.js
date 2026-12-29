// Goal: the Chromium probes that wait on many frames keep rendering offscreen. A window that is only hidden gets about
// one frame a second under Linux's Xvfb, so those probes crawled on Linux CI and the slowest sat a fraction of their
// 240 s kill away: cmsTableRichCellsChromium was killed there (round one of the 1.4.24 Check). Offscreen rendering
// keeps its own 60 Hz frame clock on every platform. Measured in the Ubuntu 24.04 + Xvfb image with four CPUs, hidden
// then offscreen: assetViewsChromium 75 s to 4 s, rolesDetailChromium 69 s to 4 s, assetGridLayoutChromium 54 s to 5 s,
// dictationSettingsChromium 25 s to 3 s, each passing both ways and on macOS. The scheduled full suite (run
// 47518432764) then lost two more on Linux and Windows: robotsEditorChromium was killed at 120 s (17 s offscreen in
// the image), and cmsTableGeometryChromium read a scroll before the frame that delivers its event.
// The component canvas probes wait on hundreds of frames each: run 52430575436 drew about five a second for them on Linux
// and Windows, 88 s and 95 s for componentCanvasPageWidthChromium's 400 frames with a kill at 120 s.
// The nine after them took 5 to 16 times as long there as on macOS in three nights, appUiKitConfirm 63 s of its 120 s.
// Method: read each listed suite's source and require offscreen rendering on every hidden window its probe opens, so
// a later edit that drops it fails here, in a second, instead of slowing Linux CI toward the kill.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { repoPath } = require('../../helpers/sources.js');

const OFFSCREEN_PROBES = [
  'test/renderer/cms/cmsTableRichCellsChromium.test.js',
  'test/renderer/assets/assetViewsChromium.test.js',
  'test/renderer/app/rolesDetailChromium.test.js',
  'test/renderer/assets/assetGridLayoutChromium.test.js',
  'test/renderer/app/dictationSettingsChromium.test.js',
  'test/renderer/robots/robotsEditorChromium.test.js',
  'test/renderer/cms/cmsTableGeometryChromium.test.js',
  'test/renderer/preview/componentCanvasHugChromium.test.js',
  'test/renderer/preview/componentCanvasPageWidthChromium.test.js',
  'test/renderer/preview/componentCanvasFitChromium.test.js',
  'test/renderer/preview/componentCanvasResizeChromium.test.js',
  'test/electron/preload/canvasDragChromium.test.js',
  'test/renderer/apps/appUiKitConfirm.test.js',
  'test/renderer/git/commitReminderChromium.test.js',
  'test/renderer/props/richChipSelection.test.js',
  'test/renderer/style/cssCodeScroll.test.js',
  'test/renderer/preview/canvasEditingTagChromium.test.js',
  'test/renderer/configOptions/configHostingChromium.test.js',
  'test/renderer/fonts/fontsScreen.test.js',
  'test/renderer/configOptions/configOptionsScreen.test.js',
];

// Opened directly, or at a size every runner grants (test/helpers/probeWindow.js).
const HIDDEN_WINDOW = /(?:new BrowserWindow\(|openProbeWindow\(BrowserWindow, )\{ show: false,[^\n]*/g;
const WINDOWS_MAX = 10;

test('every hidden window these probes open renders offscreen', () => {
  for (const file of OFFSCREEN_PROBES) {
    const windows = fs.readFileSync(repoPath(file), 'utf8').match(HIDDEN_WINDOW) ?? [];
    assert.ok(windows.length > 0, `${file} opens a hidden window`);
    assert.ok(windows.length <= WINDOWS_MAX, `${file}: the windows are bounded`);
    for (const line of windows) {
      assert.match(line, /offscreen: true/, `${file}: ${line.slice(0, 120)}`);
    }
  }
});

test('the check reads a window that is only hidden as one, so it can fail', () => {
  const line = 'new BrowserWindow({ show: false, width: 640, webPreferences: { backgroundThrottling: false } });';
  assert.equal(line.match(HIDDEN_WINDOW)?.length, 1);
  assert.doesNotMatch(line, /offscreen: true/);
});
