// Goal: the shared bounded wait (test/helpers/waitFor.js) that renderer and Electron
// tests use in place of fixed sleeps returns as soon as the awaited state holds, never
// polls past its bound, reports the last observed state when it gives up, and refuses
// options that would make it unbounded or its failure message useless.
// Method: synchronous and asynchronous reads over a counter, with small bounds and a
// 1 ms interval so the file runs in milliseconds; failure messages are pinned. waitForSteady's
// slow runner is simulated with a clock each read moves on, as a slow executeJavaScript would.

const test = require('node:test');
const assert = require('node:assert/strict');
const { MOTION_SETTLED_EXPRESSION, WAIT_LIMITS, pollUntil, waitFor, waitForSteady } = require('../../helpers/waitFor.js');

const counter = () => {
  let count = 0;
  return () => {
    count += 1;
    return count;
  };
};

test('pollUntil returns at the first poll that holds, with the polls it took', async () => {
  const read = counter();
  const outcome = await pollUntil({ what: 'three', read, until: (value) => value === 3, pollIntervalMs: 1 });
  assert.deepEqual(outcome, { kind: 'reached', value: 3, pollCount: 3 });
});

test('pollUntil awaits an asynchronous read, as an executeJavaScript round trip is', async () => {
  const read = counter();
  const outcome = await pollUntil({ what: 'two', read: async () => read(), until: (value) => value === 2, pollIntervalMs: 1 });
  assert.equal(outcome.kind, 'reached');
  assert.equal(outcome.value, 2);
});

test('pollUntil stops at its bound and keeps the last value it saw', async () => {
  const read = counter();
  const outcome = await pollUntil({ what: 'never', read, until: () => false, pollCountMax: 4, pollIntervalMs: 1 });
  assert.deepEqual(outcome, { kind: 'timedOut', value: 4, pollCount: 4 });
});

test('a state that holds on the last allowed poll is reached, not timed out', async () => {
  const read = counter();
  const outcome = await pollUntil({ what: 'the last', read, until: (value) => value === 4, pollCountMax: 4, pollIntervalMs: 1 });
  assert.equal(outcome.kind, 'reached');
});

test('waitFor returns the value, or throws naming what it waited for and what it saw', async () => {
  assert.equal(await waitFor({ what: 'one', read: () => 1, until: (value) => value === 1 }), 1);
  await assert.rejects(waitFor({ what: 'the menu open', read: () => ({ rows: 0 }), until: () => false, pollCountMax: 2, pollIntervalMs: 1 }), {
    message: 'waitFor: the menu open did not hold after 2 polls (~2 ms); last observed: {"rows":0}',
  });
});

test('options that would leave a wait unbounded or unexplained are refused', async () => {
  await assert.rejects(waitFor({ read: () => 1, until: () => true }), {
    message: 'Assertion failed: waitFor needs `what`, the state it waits for, for its failure message',
  });
  await assert.rejects(pollUntil({ what: 'x', until: () => true }), { message: 'Assertion failed: waitFor(x) needs a `read` function' });
  await assert.rejects(pollUntil({ what: 'x', read: () => 1 }), { message: 'Assertion failed: waitFor(x) needs an `until` predicate' });
  await assert.rejects(pollUntil({ what: 'x', read: () => 1, until: () => true, pollCountMax: Infinity }), {
    message: 'Assertion failed: waitFor(x) pollCountMax must be a positive integer',
  });
  await assert.rejects(pollUntil({ what: 'x', read: () => 1, until: () => true, pollIntervalMs: 0 }), {
    message: 'Assertion failed: waitFor(x) pollIntervalMs must be a positive integer',
  });
});

test('the default bound is stated and finite', () => {
  assert.ok(Number.isSafeInteger(WAIT_LIMITS.pollCountMax));
  assert.ok(WAIT_LIMITS.pollCountMax * WAIT_LIMITS.pollIntervalMs <= 10_000, 'a default wait ends within ten seconds');
  assert.ok(MOTION_SETTLED_EXPRESSION.includes('data-popup-phase'), 'the motion check covers a popup opening');
});

test('waitForSteady returns a value only once it has held, unchanged, for the steady count', async () => {
  // 1, 2, 3, then 3 forever: steady from the third read on, so the sixth poll is the third equal one.
  const read = counter();
  const value = await waitForSteady({
    what: 'three, steady',
    read: () => Math.min(read(), 3),
    until: (seen) => seen >= 3,
    steadyPollCount: 3,
    pollIntervalMs: 1,
  });
  assert.equal(value, 3);
});

test('waitForSteady never takes a value that is overwritten: a late change starts the count again', async () => {
  // The panel race this exists for: the last value lands, then an older queued one is written over it.
  const sequence = ['0.4', '0.5', '0.5', '0.4', '0.4', '0.4', '0.4'];
  let index = 0;
  const read = () => sequence[Math.min(index++, sequence.length - 1)];
  await assert.rejects(
    // A clock that stands still: only the poll count can make this steady, so the real clock's jitter cannot.
    waitForSteady({
      what: 'the last value steady',
      read,
      until: (seen) => seen === '0.5',
      steadyPollCount: 3,
      pollCountMax: 7,
      pollIntervalMs: 1,
      now: () => 0,
    }),
    { message: 'waitForSteady: the last value steady did not hold steady for 3 polls within 7 polls (~7 ms); last observed: "0.4"' },
  );
  await assert.rejects(waitForSteady({ what: 'x', read: () => 1, until: () => true, steadyPollCount: 1 }), {
    message: 'Assertion failed: waitForSteady(x) steadyPollCount must be an integer of at least 2',
  });
});

test('waitForSteady compares all of a value: a change past what a message quotes is still a change', async () => {
  // A page's state starts with hundreds of the same chips; only its end says that the view has moved on.
  const same = 'x'.repeat(5000);
  const ends = ['top', 'top', 'line', 'line', 'line'];
  let index = 0;
  const value = await waitForSteady({
    what: 'the long state steady',
    read: () => ({ same, end: ends[Math.min(index++, ends.length - 1)] }),
    until: () => true,
    steadyPollCount: 3,
    pollIntervalMs: 1,
    now: () => 0,
  });
  assert.equal(value.end, 'line');
});

/** A read whose every call takes `readMs` on a simulated clock, answering `at(time)`; the clock is the `now` to pass. */
const slowReads = (readMs, at) => {
  let clockMs = 0;
  let reads = 0;
  return {
    read: () => {
      clockMs += readMs;
      reads += 1;
      return at(clockMs);
    },
    now: () => clockMs,
    reads: () => reads,
  };
};

test('on a slow runner a state meant to last 1.6 s is still seen steady: quiet is time, not only polls', async () => {
  // Each read takes 400 ms, as an executeJavaScript round trip did on a loaded macOS runner; a reveal band shows from
  // 400 ms to 2000 ms. Six polls would take 2.4 s and never see it steady; two equal polls 400 ms apart pass the
  // 250 ms a fast machine's six polls take.
  const runner = slowReads(400, (clockMs) => (clockMs < 2000 ? 'band' : 'none'));
  const value = await waitForSteady({ what: 'the band', read: runner.read, until: (seen) => seen === 'band', now: runner.now, pollIntervalMs: 50 });
  assert.equal(value, 'band');
  assert.equal(runner.reads(), 2, 'two equal polls a steady span apart');
});

test('on a fast runner the steady span is still the full poll count', async () => {
  // Reads that take no time: the clock moves only by the pauses, which this simulated clock does not see, so the
  // poll count alone decides, as before.
  const runner = slowReads(0, () => 'open');
  assert.equal(await waitForSteady({ what: 'open', read: runner.read, until: () => true, now: runner.now, pollIntervalMs: 1 }), 'open');
  assert.equal(runner.reads(), WAIT_LIMITS.steadyPollCount);
});

test('on a slow runner a change between two polls still starts the span again', async () => {
  // The values a, b, b: never two equal polls until the third, however long each poll took.
  const values = ['a', 'b', 'b'];
  const runner = slowReads(400, () => values.shift() ?? 'b');
  assert.equal(await waitForSteady({ what: 'b', read: runner.read, until: () => true, now: runner.now }), 'b');
  assert.equal(runner.reads(), 3);
  await assert.rejects(waitForSteady({ what: 'x', read: () => 1, until: () => true, now: 'soon' }), {
    message: 'Assertion failed: waitForSteady(x) `now` must be a clock function',
  });
});
