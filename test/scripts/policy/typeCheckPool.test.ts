// Goal: pin the scheduler that runs the seven type programs (dx-plan.md A2):
// bounded concurrency, every program run when none fails, and no program
// started after the first failure. The compilers themselves are exercised by
// every `check:changed`; this file pins the part a failure would hide.
// Method: the scheduler takes the work as a callback, so a test can count what
// is in flight and make a chosen item fail without a compiler or a build.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runPool } from '../../../scripts/policy/typeCheckPool.mts';
import { POLICY_LIMITS } from '../../../scripts/policy/limits.mts';

test('every item runs, and no more than the concurrency are in flight', async () => {
  const items = [1, 2, 3, 4, 5, 6, 7];
  let active = 0;
  let maximum = 0;
  const pooled = await runPool(
    items,
    POLICY_LIMITS.typeCheckConcurrency,
    async (item) => {
      active += 1;
      maximum = Math.max(maximum, active);
      // A task boundary, not a pause: the scan is right to count a timed sleep.
      await new Promise((resolve) => setImmediate(resolve));
      active -= 1;
      return item;
    },
    () => false,
  );
  assert.equal(pooled.failure, undefined);
  assert.deepEqual([...pooled.results].sort(), items);
  assert.equal(maximum, POLICY_LIMITS.typeCheckConcurrency);
});

test('the first failure stops new work and is the one reported', async () => {
  const started: number[] = [];
  const pooled = await runPool(
    [1, 2, 3, 4],
    1,
    async (item) => {
      started.push(item);
      return { item, ok: item !== 2 };
    },
    (result) => !result.ok,
  );
  assert.deepEqual(started, [1, 2]);
  assert.deepEqual(pooled.failure, { item: 2, ok: false });
  assert.equal(pooled.results.length, 2);
});

test('the scheduler refuses an empty list, a zero concurrency, and one above the bound', async () => {
  const run = async (item: number): Promise<number> => item;
  await assert.rejects(
    runPool([], 1, run, () => false),
    /Assertion failed: runPool: there is work to do/,
  );
  await assert.rejects(
    runPool([1], 0, run, () => false),
    /Assertion failed: runPool: the concurrency is positive/,
  );
  await assert.rejects(
    runPool([1], POLICY_LIMITS.typeCheckConcurrency + 1, run, () => false),
    /Assertion failed: runPool: the concurrency is bounded/,
  );
});
