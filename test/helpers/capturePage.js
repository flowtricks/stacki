// Screenshots from an Electron probe's hidden window, past the compositor's transient refusal.
//
// Why: `webContents.capturePage` asks the compositor for a copy of the last frame it drew. A hidden or offscreen
// window draws only when something changes, and on a loaded runner the copy is sometimes refused with
// `UnknownVizError` even after the page has settled (Ubuntu CI, release 0.1.91; macOS CI, run 47043071168, where
// one refused screenshot stopped richToolbarChromium's whole probe). Desktop's own thumbnails retry that error
// (electron/project/thumbs.ts); a probe does the same here: it asks the page for a fresh frame (an offscreen
// window is invalidated, then two animation frames pass) and copies again. Only that error is retried, at most
// CAPTURE_LIMITS.attemptsMax times in all; any other error, or the last refusal, is thrown as it came.

const CAPTURE_LIMITS = Object.freeze({
  // Three attempts: the product's one retry has held for every cold capture seen; a third covers a frame that was
  // itself still in flight when the retry asked for it.
  attemptsMax: 3,
});

const TRANSIENT_CAPTURE_ERROR = 'UnknownVizError';

const isTransientCaptureError = (error) => String(error && error.message !== undefined ? error.message : error).includes(TRANSIENT_CAPTURE_ERROR);

/** Waits until the page has drawn a new frame: invalidated when it renders offscreen, then two animation frames. */
async function freshFrame(contents) {
  if (typeof contents.isOffscreen === 'function' && contents.isOffscreen()) {
    contents.invalidate();
  }
  await contents.executeJavaScript('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
}

/** `contents.capturePage(...args)`, retried on the compositor's transient refusal; a stand-in contents replays it in a test. */
async function capturePageRetrying(contents, ...args) {
  if (contents === null || typeof contents !== 'object' || typeof contents.capturePage !== 'function') {
    throw new Error('Assertion failed: capturePageRetrying needs a webContents');
  }
  let refusal;
  for (let attempt = 1; attempt <= CAPTURE_LIMITS.attemptsMax; attempt += 1) {
    if (attempt > 1) {
      await freshFrame(contents);
    }
    try {
      return await contents.capturePage(...args);
    } catch (error) {
      if (!isTransientCaptureError(error)) {
        throw error;
      }
      refusal = error;
    }
  }
  throw refusal;
}

module.exports = { CAPTURE_LIMITS, TRANSIENT_CAPTURE_ERROR, capturePageRetrying, freshFrame, isTransientCaptureError };
