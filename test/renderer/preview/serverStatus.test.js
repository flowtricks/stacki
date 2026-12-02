// Goal: the server status dot's state machine (src/features/preview/server/serverStatus.ts) moves only on its events,
// handles every event in every state, and decides when the quiet dot shows itself: never while running, after
// `slowStartMs` of a start or restart, at once when stopped or crashed and while a crashed one is brought back, and always when the person turned it on. The
// menu offers Start only when stopped, Stop and Restart only when there is a server.
// Method: the pure functions over every state × event pair and over the time around the slow-start bound.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule.js');

const { nextServerStatus, serverActions, serverStatusShown, serverStatusShownAtMs, serverTone, SERVER_STATUS_INITIAL, SERVER_STATUS_LIMITS } = loadRenderer(
  'src/features/preview/server/serverStatus.ts',
);

const STATES = [
  { kind: 'starting', sinceMs: 100 },
  { kind: 'running' },
  { kind: 'restarting', sinceMs: 100, reason: 'planned' },
  { kind: 'restarting', sinceMs: 100, reason: 'recovering' },
  { kind: 'stopped', cause: 'asked' },
  { kind: 'stopped', cause: 'crashed' },
  { kind: 'stopped', cause: 'failed' },
];
const EVENTS = [
  { type: 'start-begun', atMs: 500 },
  { type: 'restart-begun', atMs: 500 },
  { type: 'ready' },
  { type: 'stop-asked' },
  { type: 'exited' },
  { type: 'start-failed' },
];

test('every event in every state lands in a known state', () => {
  const kinds = new Set(['starting', 'running', 'restarting', 'stopped']);
  for (const state of STATES) {
    for (const event of EVENTS) {
      const next = nextServerStatus(state, event);
      assert.ok(kinds.has(next.kind), `${JSON.stringify(state)} + ${event.type}`);
    }
  }
});

test('the life of a server: start, run, restart, crash, stop', () => {
  let status = SERVER_STATUS_INITIAL;
  assert.deepEqual(status, { kind: 'stopped', cause: 'asked' });
  status = nextServerStatus(status, { type: 'start-begun', atMs: 1_000 });
  assert.deepEqual(status, { kind: 'starting', sinceMs: 1_000 });
  status = nextServerStatus(status, { type: 'start-begun', atMs: 2_000 });
  assert.deepEqual(status, { kind: 'starting', sinceMs: 1_000 }, 'a start under way keeps its beginning');
  status = nextServerStatus(status, { type: 'ready' });
  assert.deepEqual(status, { kind: 'running' });
  status = nextServerStatus(status, { type: 'restart-begun', atMs: 3_000 });
  assert.deepEqual(status, { kind: 'restarting', sinceMs: 3_000, reason: 'planned' });
  status = nextServerStatus(status, { type: 'ready' });
  status = nextServerStatus(status, { type: 'exited' });
  assert.deepEqual(status, { kind: 'stopped', cause: 'crashed' });
  status = nextServerStatus(status, { type: 'restart-begun', atMs: 3_500 });
  assert.deepEqual(status, { kind: 'restarting', sinceMs: 3_500, reason: 'recovering' }, 'brought back after a crash');
  status = nextServerStatus(status, { type: 'ready' });
  status = nextServerStatus(status, { type: 'exited' });
  status = nextServerStatus(status, { type: 'start-begun', atMs: 4_000 });
  status = nextServerStatus(status, { type: 'start-failed' });
  assert.deepEqual(status, { kind: 'stopped', cause: 'failed' });
});

test('a server the person stopped does not turn into a crash when its process ends', () => {
  const stopped = nextServerStatus({ kind: 'running' }, { type: 'stop-asked' });
  assert.deepEqual(nextServerStatus(stopped, { type: 'exited' }), { kind: 'stopped', cause: 'asked' });
});

test('the quiet dot: hidden while running, shown after a slow start, at once when stopped', () => {
  const quiet = (status, nowMs) => serverStatusShown(status, { alwaysShown: false, nowMs });
  assert.equal(quiet({ kind: 'running' }, 10_000_000), false);
  assert.equal(serverStatusShownAtMs({ kind: 'running' }), undefined);
  const starting = { kind: 'starting', sinceMs: 10_000 };
  assert.equal(quiet(starting, 10_000 + SERVER_STATUS_LIMITS.slowStartMs - 1), false, 'a quick start never shows it');
  assert.equal(quiet(starting, 10_000 + SERVER_STATUS_LIMITS.slowStartMs), true, 'a slow one does');
  assert.equal(
    quiet({ kind: 'restarting', sinceMs: 0, reason: 'planned' }, SERVER_STATUS_LIMITS.slowStartMs - 1),
    false,
    'a quick planned restart never shows it',
  );
  assert.equal(quiet({ kind: 'restarting', sinceMs: 0, reason: 'planned' }, SERVER_STATUS_LIMITS.slowStartMs), true);
  assert.equal(quiet({ kind: 'restarting', sinceMs: 0, reason: 'recovering' }, 0), true, 'a crash stays in view while it is brought back');
  for (const cause of ['asked', 'crashed', 'failed']) {
    assert.equal(quiet({ kind: 'stopped', cause }, 0), true, cause);
  }
  for (const status of STATES) {
    assert.equal(serverStatusShown(status, { alwaysShown: true, nowMs: 0 }), true, 'the setting shows it always');
  }
});

test('tones and actions follow the state', () => {
  assert.equal(serverTone({ kind: 'running' }), 'running');
  assert.equal(serverTone({ kind: 'starting', sinceMs: 0 }), 'busy');
  assert.equal(serverTone({ kind: 'restarting', sinceMs: 0, reason: 'planned' }), 'busy');
  assert.equal(serverTone({ kind: 'stopped', cause: 'crashed' }), 'stopped');
  assert.deepEqual(serverActions({ kind: 'running' }), { start: false, stop: true, restart: true });
  assert.deepEqual(serverActions({ kind: 'starting', sinceMs: 0 }), { start: false, stop: true, restart: false });
  assert.deepEqual(serverActions({ kind: 'restarting', sinceMs: 0, reason: 'recovering' }), { start: false, stop: false, restart: false });
  assert.deepEqual(serverActions({ kind: 'stopped', cause: 'asked' }), { start: true, stop: false, restart: false });
});

test('an event without a time is a programmer error', () => {
  assert.throws(
    () => nextServerStatus({ kind: 'running' }, { type: 'start-begun', atMs: Number.NaN }),
    /Assertion failed: nextServerStatus: a start has a time/,
  );
  assert.throws(
    () => nextServerStatus({ kind: 'running' }, { type: 'restart-begun', atMs: Number.POSITIVE_INFINITY }),
    /Assertion failed: nextServerStatus: a restart has a time/,
  );
});
