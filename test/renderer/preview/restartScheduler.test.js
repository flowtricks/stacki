// Goal: the preview restarts once after a change a running server never loads, at the right moment and never in a loop
// (src/features/preview/server/restartScheduler.ts, docs/preview-restart.md). Several changes close together are one
// restart, a second after the last. An install of Stacki's own, and an outside one's activity, hold it back until they
// end. Typing, an AI turn, a start under way or a busy server hold it back, and past their bound the restart is offered
// instead of forced. No preview drops the change. More than the cap in a minute is offered instead. A change written
// while a restart runs gets one more. A config that does not load (main kept the server) waits for the next change.
// Method: the real scheduler under a fake clock with a scripted world: the gate it asks and the restart it calls are
// counted, and time moves only when the test advances it, so a loop would show as a count that keeps growing.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule.js');

const { createRestartScheduler, holdMsMax, RESTART_SCHEDULE_LIMITS: LIMITS } = loadRenderer('src/features/preview/server/restartScheduler.ts');

function world() {
  let now = 1_000_000;
  let nextId = 1;
  const timers = new Map();
  const state = { gate: undefined, outcome: 'restarted', restarts: [], states: [] };
  const scheduler = createRestartScheduler({
    gate: () => state.gate,
    restart: async (changedAtMs) => {
      state.restarts.push({ atMs: now, changedAtMs });
      return state.outcome;
    },
    onChange: (schedule) => state.states.push(schedule.kind === 'prompt' ? `prompt:${schedule.why}` : schedule.kind),
    timers: {
      setTimeout: (callback, delayMs) => {
        const id = nextId++;
        timers.set(id, { at: now + delayMs, callback });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      now: () => now,
    },
  });
  const settle = async () => {
    for (let index = 0; index < 40; index++) {
      await Promise.resolve();
    }
  };
  const advance = async (ms) => {
    const end = now + ms;
    for (let guard = 0; guard < 20_000; guard++) {
      await settle();
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= end).sort((left, right) => left[1].at - right[1].at)[0];
      if (due === undefined) {
        break;
      }
      timers.delete(due[0]);
      now = Math.max(now, due[1].at);
      due[1].callback();
    }
    now = end;
    await settle();
  };
  const trigger = (triggers = ['astro-config']) => scheduler.notify({ kind: 'trigger', triggers, atMs: now });
  return { state, scheduler, advance, trigger, timers, now: () => now };
}

test('several changes close together are one restart, a debounce after the last', async () => {
  const { state, scheduler, advance, trigger } = world();
  trigger();
  await advance(600);
  trigger(['typescript-config']);
  await advance(600);
  trigger();
  await advance(LIMITS.debounceMs - 1);
  assert.equal(state.restarts.length, 0, 'not before the debounce after the last change');
  await advance(1);
  assert.equal(state.restarts.length, 1);
  await advance(60_000);
  assert.equal(state.restarts.length, 1, 'and only once');
  assert.deepEqual(scheduler.state(), { kind: 'idle' });
});

test('an install of Stacki’s own holds the restart until it ends, then one restart', async () => {
  const { state, scheduler, advance, trigger } = world();
  scheduler.notify({ kind: 'install', state: 'begun' });
  trigger(['dependencies']);
  await advance(5 * 60_000);
  assert.equal(state.restarts.length, 0, 'never in the middle of an install');
  assert.equal(scheduler.state().kind, 'holding');
  assert.equal(scheduler.state().hold, 'install');
  scheduler.notify({ kind: 'install', state: 'ended' });
  await advance(LIMITS.debounceMs + LIMITS.holdPollMs);
  assert.equal(state.restarts.length, 1);
});

test('an outside install: activity keeps pushing the restart back until it goes quiet', async () => {
  const { state, scheduler, advance, trigger } = world();
  trigger(['dependencies']); // A lockfile written early.
  for (let step = 0; step < 20; step++) {
    await advance(400);
    scheduler.notify({ kind: 'activity' });
  }
  assert.equal(state.restarts.length, 0, 'eight seconds of activity, no restart');
  await advance(LIMITS.debounceMs);
  assert.equal(state.restarts.length, 1, 'one restart once it is quiet');
});

test('activity with nothing pending restarts nothing', async () => {
  const { state, scheduler, advance } = world();
  scheduler.notify({ kind: 'activity' });
  await advance(60_000);
  assert.equal(state.restarts.length, 0);
});

test('typing holds the restart; it happens when typing stops', async () => {
  const { state, scheduler, advance, trigger } = world();
  state.gate = 'typing';
  trigger();
  await advance(30_000);
  assert.equal(state.restarts.length, 0);
  assert.equal(scheduler.state().hold, 'typing');
  state.gate = undefined;
  await advance(LIMITS.holdPollMs);
  assert.equal(state.restarts.length, 1);
});

test('a hold past its bound offers the restart instead of forcing it, and nothing more happens', async () => {
  const { state, scheduler, advance, trigger } = world();
  state.gate = 'typing';
  trigger();
  await advance(holdMsMax('typing') + LIMITS.debounceMs + LIMITS.holdPollMs);
  assert.deepEqual(scheduler.state().kind, 'prompt');
  assert.equal(scheduler.state().why, 'held');
  state.gate = undefined;
  await advance(3_600_000);
  assert.equal(state.restarts.length, 0, 'an offer waits for the person');
  scheduler.restarted();
  assert.deepEqual(scheduler.state(), { kind: 'idle' }, 'their restart clears it');
});

test('an AI turn holds far longer than typing does', async () => {
  assert.ok(holdMsMax('ai-turn') > holdMsMax('typing'));
  const { state, scheduler, advance, trigger } = world();
  state.gate = 'ai-turn';
  trigger();
  await advance(holdMsMax('typing') * 2);
  assert.equal(scheduler.state().kind, 'holding', 'still waiting for the turn');
  state.gate = undefined;
  await advance(LIMITS.holdPollMs);
  assert.equal(state.restarts.length, 1);
});

test('no preview drops the change: the next start loads it anyway', async () => {
  const { state, scheduler, advance, trigger } = world();
  state.gate = 'no-preview';
  trigger();
  await advance(LIMITS.debounceMs);
  assert.deepEqual(scheduler.state(), { kind: 'idle' });
  state.gate = undefined;
  await advance(60_000);
  assert.equal(state.restarts.length, 0);
});

test('past the cap in a minute the restart is offered, not made; a minute later it is made again', async () => {
  const { state, scheduler, advance, trigger } = world();
  for (let round = 0; round < LIMITS.autoRestartsMax; round++) {
    trigger();
    await advance(LIMITS.debounceMs + 10);
  }
  assert.equal(state.restarts.length, LIMITS.autoRestartsMax);
  trigger();
  await advance(LIMITS.debounceMs + 10);
  assert.equal(state.restarts.length, LIMITS.autoRestartsMax, 'one more is not made');
  assert.equal(scheduler.state().kind, 'prompt');
  assert.equal(scheduler.state().why, 'cap');
  scheduler.restarted(); // The person pressed Restart in the offer.
  await advance(LIMITS.autoRestartWindowMs);
  trigger();
  await advance(LIMITS.debounceMs + 10);
  assert.equal(state.restarts.length, LIMITS.autoRestartsMax + 1, 'the window moved on');
});

test('a config rewritten in a loop never restarts more than the cap per minute', async () => {
  const { state, advance, trigger } = world();
  for (let round = 0; round < 600; round++) {
    trigger();
    await advance(1_500);
  }
  const minutes = Math.ceil((600 * 1_500) / 60_000);
  assert.ok(state.restarts.length <= LIMITS.autoRestartsMax * (minutes + 1), `${state.restarts.length} restarts in ${minutes} minutes`);
});

test('a busy server is asked again; a current one counts as no restart', async () => {
  const { state, scheduler, advance, trigger } = world();
  state.outcome = 'busy';
  trigger();
  await advance(LIMITS.debounceMs);
  assert.equal(state.restarts.length, 1);
  assert.equal(scheduler.state().hold, 'busy');
  state.outcome = 'current';
  await advance(LIMITS.holdPollMs);
  assert.equal(state.restarts.length, 2);
  assert.deepEqual(scheduler.state(), { kind: 'idle' });
  for (let round = 0; round < LIMITS.autoRestartsMax + 1; round++) {
    trigger();
    await advance(LIMITS.debounceMs + 10);
  }
  assert.notEqual(scheduler.state().kind, 'prompt', 'current answers are not restarts and do not spend the cap');
});

test('a config that does not load waits for the next change, and does not spend the cap', async () => {
  const { state, scheduler, advance, trigger } = world();
  state.outcome = 'config-invalid';
  for (let round = 0; round < LIMITS.autoRestartsMax + 1; round++) {
    trigger();
    await advance(LIMITS.debounceMs + 10);
  }
  assert.equal(state.restarts.length, LIMITS.autoRestartsMax + 1, 'each save that still does not load asks once');
  assert.deepEqual(scheduler.state(), { kind: 'idle' }, 'nothing is pending or offered while the config is broken');
  await advance(60_000);
  assert.equal(state.restarts.length, LIMITS.autoRestartsMax + 1, 'no retry without a change');
  state.outcome = 'restarted';
  trigger();
  await advance(LIMITS.debounceMs + 10);
  assert.equal(state.restarts.length, LIMITS.autoRestartsMax + 2, 'the fixing save restarts');
  assert.deepEqual(scheduler.state(), { kind: 'idle' });
});

test('a change during a restart that is still running restarts once more afterwards', async () => {
  let now = 5_000;
  const timers = new Map();
  let nextId = 1;
  let finish;
  const restarts = [];
  const scheduler = createRestartScheduler({
    gate: () => undefined,
    restart: (changedAtMs) => {
      restarts.push(changedAtMs);
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    onChange: () => undefined,
    timers: {
      setTimeout: (callback, delayMs) => {
        const id = nextId++;
        timers.set(id, { at: now + delayMs, callback });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      now: () => now,
    },
  });
  const run = async (ms) => {
    now += ms;
    for (const [id, timer] of [...timers]) {
      if (timer.at <= now) {
        timers.delete(id);
        timer.callback();
      }
    }
    for (let index = 0; index < 40; index++) {
      await Promise.resolve();
    }
  };
  scheduler.notify({ kind: 'trigger', triggers: ['astro-config'], atMs: now });
  await run(LIMITS.debounceMs);
  assert.deepEqual(restarts, [5_000]);
  assert.equal(scheduler.state().kind, 'restarting');
  scheduler.notify({ kind: 'trigger', triggers: ['astro-config'], atMs: 7_000 });
  finish('restarted');
  await run(0);
  assert.equal(scheduler.state().kind, 'waiting');
  await run(LIMITS.debounceMs);
  assert.deepEqual(restarts, [5_000, 7_000], 'the second restart carries the later change');
  finish('current');
  await run(0);
  assert.deepEqual(scheduler.state(), { kind: 'idle' });
});

test('stopped, it does nothing more', async () => {
  const { state, scheduler, advance, trigger, timers } = world();
  trigger();
  scheduler.stop();
  await advance(60_000);
  assert.equal(state.restarts.length, 0);
  assert.equal(timers.size, 0, 'no timer is left behind');
});
