// Goal: an open editor learns that GitHub has new commits without publishing: on open, on the timer while visible,
// and at once when the person comes back to it, yet coming back and forth never floods the server with checks.
// Method: the schedule (features/github/syncCheckSchedule.ts) runs with a hand-moved clock, a visibility flag and a
// check that counts its calls and can be held open, so overlap, the resume gap and hidden tabs are all exercised.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SyncCheckSchedule, SYNC_CHECK_LIMITS } from '../src/features/github/syncCheckSchedule';

function harness() {
  let nowMs = 1_000_000;
  let hidden = false;
  let checks = 0;
  let hold: Promise<void> | undefined;
  const schedule = new SyncCheckSchedule({ nowMs: () => nowMs, hidden: () => hidden }, async () => {
    checks++;
    await hold;
  });
  return {
    schedule,
    checks: () => checks,
    advance: (ms: number) => {
      nowMs += ms;
    },
    hide: (value: boolean) => {
      hidden = value;
    },
    holdOpen: () => {
      let release: () => void = () => undefined;
      hold = new Promise((resolve) => {
        release = resolve;
      });
      return () => {
        hold = undefined;
        release();
      };
    },
  };
}

test('opening the editor and each timer tick check while visible', async () => {
  const run = harness();
  await run.schedule.tick();
  run.advance(SYNC_CHECK_LIMITS.intervalMs);
  await run.schedule.tick();
  assert.equal(run.checks(), 2);
});

test('a hidden editor never checks, on the timer or on resume', async () => {
  const run = harness();
  run.hide(true);
  await run.schedule.tick();
  await run.schedule.resumed();
  assert.equal(run.checks(), 0);
});

test('coming back after the gap checks at once', async () => {
  const run = harness();
  await run.schedule.tick();
  run.advance(SYNC_CHECK_LIMITS.resumeGapMsMin);
  await run.schedule.resumed();
  assert.equal(run.checks(), 2);
});

test('coming back within the gap does not check again', async () => {
  const run = harness();
  await run.schedule.tick();
  run.advance(SYNC_CHECK_LIMITS.resumeGapMsMin - 1);
  await run.schedule.resumed();
  await run.schedule.resumed();
  assert.equal(run.checks(), 1);
});

test('the first resume with no check yet checks', async () => {
  const run = harness();
  await run.schedule.resumed();
  assert.equal(run.checks(), 1);
});

test('a check never starts while another runs', async () => {
  const run = harness();
  const release = run.holdOpen();
  const first = run.schedule.tick();
  run.advance(SYNC_CHECK_LIMITS.intervalMs);
  await run.schedule.tick();
  await run.schedule.resumed();
  assert.equal(run.checks(), 1);
  release();
  await first;
  await run.schedule.tick();
  assert.equal(run.checks(), 2, 'checks resume once the running one ends');
});

test('a failing check does not stop the next one', async () => {
  let calls = 0;
  const schedule = new SyncCheckSchedule({ nowMs: () => calls * SYNC_CHECK_LIMITS.intervalMs, hidden: () => false }, async () => {
    calls++;
    if (calls === 1) {
      throw new Error('offline');
    }
  });
  await assert.rejects(schedule.tick(), /offline/);
  await schedule.tick();
  assert.equal(calls, 2);
});
