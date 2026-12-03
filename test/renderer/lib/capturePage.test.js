// Goal: a probe's screenshot (test/helpers/capturePage.js) survives the compositor's transient `UnknownVizError`,
// which stopped richToolbarChromium's whole probe on macOS CI (run 47043071168), and nothing else is hidden: another
// error is thrown at once, a refusal that never clears is thrown after the stated attempts, and each retry first asks
// the page for a fresh frame.
// Method: a stand-in webContents that refuses on chosen attempts, as Electron does, and records what was asked of it.

const test = require('node:test');
const assert = require('node:assert/strict');
const { CAPTURE_LIMITS, capturePageRetrying, isTransientCaptureError } = require('../../helpers/capturePage.js');

/** A stand-in webContents whose capture attempts answer from `answers` in order: an Error is thrown, anything else returned. */
const standIn = (answers, options = { offscreen: true }) => {
  const calls = [];
  return {
    calls,
    isOffscreen: () => options.offscreen,
    invalidate: () => calls.push('invalidate'),
    executeJavaScript: async () => calls.push('frame'),
    capturePage: async (...args) => {
      calls.push(['capture', ...args]);
      const answer = answers.shift();
      if (answer instanceof Error) {
        throw answer;
      }
      return answer;
    },
  };
};

const RECT = { x: 0, y: 0, width: 452, height: 300 };

test('a capture that works the first time is returned as is', async () => {
  const contents = standIn(['image']);
  assert.equal(await capturePageRetrying(contents, RECT), 'image');
  assert.deepEqual(contents.calls, [['capture', RECT]]);
});

test('a transient refusal is retried after a fresh frame, with the same rectangle', async () => {
  const contents = standIn([new Error('UnknownVizError'), 'image']);
  assert.equal(await capturePageRetrying(contents, RECT), 'image');
  assert.deepEqual(contents.calls, [['capture', RECT], 'invalidate', 'frame', ['capture', RECT]]);
});

test('a window drawn on screen is not invalidated, only given its frames', async () => {
  const contents = standIn([new Error('UnknownVizError'), 'image'], { offscreen: false });
  assert.equal(await capturePageRetrying(contents), 'image');
  assert.deepEqual(contents.calls, [['capture'], 'frame', ['capture']]);
});

test('any other error is thrown at once, never retried', async () => {
  const contents = standIn([new Error('Current display surface not available for capture'), 'image']);
  await assert.rejects(capturePageRetrying(contents, RECT), { message: 'Current display surface not available for capture' });
  assert.equal(contents.calls.length, 1);
});

test('a refusal that never clears is thrown after the stated attempts', async () => {
  const contents = standIn(Array.from({ length: CAPTURE_LIMITS.attemptsMax + 2 }, () => new Error('UnknownVizError')));
  await assert.rejects(capturePageRetrying(contents, RECT), { message: 'UnknownVizError' });
  assert.equal(contents.calls.filter((call) => Array.isArray(call)).length, CAPTURE_LIMITS.attemptsMax);
  assert.ok(CAPTURE_LIMITS.attemptsMax >= 2, 'at least one retry');
  assert.ok(CAPTURE_LIMITS.attemptsMax <= 5, 'a stated, small bound');
});

test('only the compositor refusal reads as transient, and a missing webContents is a programmer error', async () => {
  assert.equal(isTransientCaptureError(new Error('UnknownVizError')), true);
  assert.equal(isTransientCaptureError('UnknownVizError'), true);
  assert.equal(isTransientCaptureError(new Error('Failed to capture')), false);
  assert.equal(isTransientCaptureError(undefined), false);
  await assert.rejects(capturePageRetrying(undefined), { message: 'Assertion failed: capturePageRetrying needs a webContents' });
});
