// Goal: after a restart, each canvas frame is brought back to where it was scrolled (src/features/preview/server/
// placeRestore.ts), and the help is bounded: it ends when the page is there, when the person acts or scrolls the other
// way, after `attemptsMax` requests, or after `timeMsMax` whatever happens.
// Method: the pure core with a scripted frame. The frame "reports" positions; the core's requests are recorded; time is
// a fake timer the test fires.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule.js');

const { createPlaceRestore, PLACE_RESTORE_LIMITS: LIMITS } = loadRenderer('src/features/preview/server/placeRestore.ts');

function frame(targetTopPx) {
  const posted = [];
  const ends = [];
  let timeout;
  const restore = createPlaceRestore({
    targetTopPx,
    post: (topPx) => posted.push(topPx),
    onEnd: (end) => ends.push(end),
    timers: {
      setTimeout: (callback) => {
        timeout = callback;
        return 1;
      },
      clearTimeout: () => {
        timeout = undefined;
      },
    },
  });
  return { restore, posted, ends, fireTimeout: () => timeout?.() };
}

test('a page that loads at the top is asked back, and once there it is left alone', () => {
  const { restore, posted, ends } = frame(1_200);
  restore.heard(0);
  assert.deepEqual(posted, [1_200]);
  restore.heard(600); // Still growing: only half as tall as needed.
  assert.deepEqual(posted, [1_200, 1_200]);
  restore.heard(1_199);
  assert.deepEqual(ends, ['restored']);
  restore.heard(0);
  assert.equal(posted.length, 2, 'nothing after it is back');
});

test('the person scrolling the other way, or acting in the app, ends it', () => {
  const away = frame(1_200);
  away.restore.heard(0);
  away.restore.heard(800);
  away.restore.heard(200);
  assert.deepEqual(away.ends, ['interrupted']);
  const pressed = frame(1_200);
  pressed.restore.heard(0);
  pressed.restore.interacted();
  pressed.restore.heard(0);
  assert.deepEqual(pressed.ends, ['interrupted']);
  assert.deepEqual(pressed.posted, [1_200]);
});

test('bounded: a page that never gets tall enough is given up after the request limit or the time limit', () => {
  const short = frame(5_000);
  for (let report = 0; report < LIMITS.attemptsMax + 10; report++) {
    short.restore.heard(900);
  }
  assert.equal(short.posted.length, LIMITS.attemptsMax);
  assert.deepEqual(short.ends, ['gave-up']);
  const silent = frame(5_000);
  silent.fireTimeout();
  assert.deepEqual(silent.ends, ['gave-up']);
  silent.restore.heard(0);
  assert.deepEqual(silent.posted, [], 'nothing after giving up');
});

test('a place that is not a place is a programmer error', () => {
  assert.throws(() => frame(Number.NaN), /Assertion failed: createPlaceRestore: the place is a number/);
  assert.throws(() => frame(-1), /Assertion failed: createPlaceRestore: the place is not above the page/);
});
