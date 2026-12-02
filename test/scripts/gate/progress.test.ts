// Goal: a long gate phase prints a line that is honest about how far it is and how long is left,
// so a silent phase is distinguishable from a hung one. A wrong rate or ETA is worse than none.
// Methodology: pin the exact line for the first tick, a half-done phase and a finished phase; pin
// the duration formatter's rounding; break each guard alone and pin its message.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDuration, progressLine } from '#dist/scripts/gate/progress.js';

test('progressLine names the phase, the count, the rate and the ETA', () => {
  assert.equal(progressLine({ label: 'test suites', done: 0, total: 7, elapsedMs: 20_000 }), '[gate] test suites: 0/7 in 0:20');
  assert.equal(progressLine({ label: 'test suites', done: 3, total: 7, elapsedMs: 60_000 }), '[gate] test suites: 3/7 in 1:00, 0.05/s, ETA 1:20');
  assert.equal(progressLine({ label: 'static checks', done: 7, total: 7, elapsedMs: 45_000 }), '[gate] static checks: 7/7 in 0:45, 0.16/s, ETA 0:00');
});

test('formatDuration rounds to whole seconds and pads the seconds', () => {
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(59.4), '0:59');
  assert.equal(formatDuration(59.6), '1:00');
  assert.equal(formatDuration(600), '10:00');
});

test('a progress line that cannot be honest is refused', () => {
  assert.throws(() => progressLine({ label: 'x', done: 0, total: 0, elapsedMs: 1 }), /total is at least one/);
  assert.throws(() => progressLine({ label: 'x', done: 2, total: 1, elapsedMs: 1 }), /within total/);
  assert.throws(() => progressLine({ label: 'x', done: -1, total: 1, elapsedMs: 1 }), /non-negative/);
  assert.throws(() => progressLine({ label: 'x', done: 0.5, total: 1, elapsedMs: 1 }), /integer/);
  assert.throws(() => progressLine({ label: 'x', done: 1, total: 1, elapsedMs: -1 }), /elapsed is non-negative/);
  assert.throws(() => formatDuration(Number.NaN), /seconds is finite/);
  assert.throws(() => formatDuration(-1), /seconds is non-negative/);
});
