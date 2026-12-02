// Goal: the rail Git tab's dot (src/features/git/commitReminderDot.ts) is one model for Desktop and Studio: none with
// nothing uncommitted, grey from the first change, and the accent colour at 200 changed lines or after an hour, with
// the screen-reader name and tooltip keys that go with each state. Both apps feed it from their own git status, so a
// table here pins the answer for both.
// Methodology: the pure function through the app's bundler, over a table of inputs at each edge (0 changes, 1 file and 1
// line, 199 and 200 lines, a moment short of the hour and the hour, binary-only work with no lines, lines not counted,
// and the stale counts a read of only ignored or generated files leaves, which git never reports as changes); then the
// invalid inputs it refuses with pinned assertion messages; then the reminder state built on it, so the panel's line and
// the rail cannot disagree.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule');

const { COMMIT_REMINDER_INTERVAL_MS, COMMIT_REMINDER_LINES, commitReminderDot } = loadRenderer('src/features/git/commitReminderDot.ts');
const { CLEAN_CLOCK, commitReminderChanges, commitReminderState } = loadRenderer('src/features/git/useGitSession.ts');

const HOUR_MS = 60 * 60_000;
const GREY = { kind: 'grey', label: 'git.reminder.dot.pending', hint: 'git.reminder.hint.pending' };
const colour = (reason) => ({ kind: 'colour', reason, label: 'git.reminder.dot.due', hint: 'git.reminder.hint.due' });

test('the thresholds are the reminder to commit: 200 lines and one hour', () => {
  assert.equal(COMMIT_REMINDER_LINES, 200);
  assert.equal(COMMIT_REMINDER_INTERVAL_MS, HOUR_MS);
});

test('the dot for each kind of uncommitted work', () => {
  const rows = [
    ['0 changes: none', { changedFiles: 0, changedLines: 0, oldestChangeAgeMs: undefined }, { kind: 'none' }],
    ['1 file, 1 line: grey', { changedFiles: 1, changedLines: 1, oldestChangeAgeMs: 0 }, GREY],
    ['199 lines: grey', { changedFiles: 3, changedLines: 199, oldestChangeAgeMs: 10 * 60_000 }, GREY],
    ['200 lines: colour', { changedFiles: 3, changedLines: 200, oldestChangeAgeMs: 0 }, colour('lines')],
    ['a moment short of the hour: grey', { changedFiles: 1, changedLines: 1, oldestChangeAgeMs: HOUR_MS - 1 }, GREY],
    ['1 hour: colour', { changedFiles: 1, changedLines: 1, oldestChangeAgeMs: HOUR_MS }, colour('time')],
    ['both: lines, a fact with no clock', { changedFiles: 1, changedLines: 500, oldestChangeAgeMs: 3 * HOUR_MS }, colour('lines')],
    ['binary only: a change with no lines, grey', { changedFiles: 2, changedLines: 0, oldestChangeAgeMs: 0 }, GREY],
    ['binary only, after an hour: colour', { changedFiles: 2, changedLines: 0, oldestChangeAgeMs: HOUR_MS }, colour('time')],
    ['lines not counted: grey, then time alone', { changedFiles: 1, changedLines: undefined, oldestChangeAgeMs: 0 }, GREY],
    // Ignored and generated files (.gitignore, .stacki/preview, dist) are no change to git status, so only they leave
    // no changed file; a stale count from an earlier read is not a dot either.
    ['ignored files only: none', { changedFiles: 0, changedLines: 0, oldestChangeAgeMs: undefined }, { kind: 'none' }],
    ['a stale count with no changed file: none', { changedFiles: 0, changedLines: 400, oldestChangeAgeMs: 2 * HOUR_MS }, { kind: 'none' }],
  ];
  for (const [name, input, expected] of rows) {
    assert.deepEqual(commitReminderDot(input), expected, name);
  }
});

test('the dot refuses what git status cannot say, loudly', () => {
  const refuses = (input, message) => assert.throws(() => commitReminderDot(input), new RegExp(`Assertion failed: Commit reminder dot: ${message}`));
  refuses({ changedFiles: -1, changedLines: 0, oldestChangeAgeMs: undefined }, 'changed files are not negative');
  refuses({ changedFiles: 1.5, changedLines: 0, oldestChangeAgeMs: 0 }, 'changed files are a whole number');
  refuses({ changedFiles: 1, changedLines: -1, oldestChangeAgeMs: 0 }, 'changed lines are not negative');
  refuses({ changedFiles: 1, changedLines: 2.5, oldestChangeAgeMs: 0 }, 'changed lines are a whole number');
  refuses({ changedFiles: 1, changedLines: 1, oldestChangeAgeMs: undefined }, 'uncommitted work has an age');
  refuses({ changedFiles: 1, changedLines: 1, oldestChangeAgeMs: -1 }, 'the oldest change is not in the future');
});

test('the reminder state is built on the dot, so the panel line and the rail agree', () => {
  const dirty = { kind: 'dirty', sinceMs: 0, head: 'a'.repeat(40) };
  const cases = [
    [CLEAN_CLOCK, 900, 5 * HOUR_MS],
    [dirty, 1, 0],
    [dirty, 199, 0],
    [dirty, 200, 0],
    [dirty, 0, HOUR_MS - 1],
    [dirty, undefined, HOUR_MS],
  ];
  for (const [clock, lines, nowMs] of cases) {
    const dot = commitReminderDot(commitReminderChanges(clock, 1, lines, nowMs)).kind;
    const state = commitReminderState(clock, lines, nowMs);
    const fromState = state.kind === 'quiet' ? (state.dueAtMs === undefined ? 'none' : 'grey') : 'colour';
    assert.equal(fromState, dot, `${clock.kind}, ${String(lines)} lines, at ${nowMs}`);
  }
  // A clock started a moment after the time was last read is an age of zero, never a negative one.
  assert.deepEqual(commitReminderChanges({ kind: 'dirty', sinceMs: 5, head: undefined }, 1, 1, 0), { changedFiles: 1, changedLines: 1, oldestChangeAgeMs: 0 });
  assert.throws(() => commitReminderChanges(dirty, 0, 1, 0), /Assertion failed: Commit reminder: uncommitted work is at least one changed file/);
});
