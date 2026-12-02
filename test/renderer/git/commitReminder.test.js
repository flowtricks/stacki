// Goal: the reminder to commit (src/features/git/useGitSession.ts) speaks only when the uncommitted work matters:
// after an hour, or after 200 changed lines (whatever the files), whichever comes first, saying which. Never about an
// open project with nothing to commit, never right away (every edit is saved at once, so a dot shown from the first
// change would always be on), until a commit once due (nothing snoozes it), and with no setting: no control, no Off.
// When the work began (on which commit) is kept per project on this computer, nowhere else.
// Methodology: first the pure pieces through the app's bundler — the clock's transitions, the state for time alone,
// lines alone, both and neither (at the threshold and one short of it), the kept-start parser on malformed storage and
// at its bound, the git info's line count at its bounds, the duration wording, and the pinned assertion messages. Then
// the real hook and the one-line note mounted in jsdom under node:test's mocked clock, so an hour passes in a tick: the
// reminder appears at the hour and not a minute before, or at once when the lines reach the threshold, with no button
// and no clock control, and stays until a commit quiets it; reopened on the same commit after hours closed it shows at
// once with the whole time, and on another commit it starts afresh; another project starts from its own state. Last,
// Desktop's Git tab: its dot is grey from the first uncommitted change and turns the accent colour (and a size larger)
// once the reminder is due, with a screen-reader name that changes with it; none with nothing to commit, while the Git
// panel is open, or for a role without it. The dot is driven by the real hook through clean, one line, a refresh with
// no answer yet (no flicker), 199 and 200 lines, and a commit or discard. Its tooltip says what grey and colour mean.
const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const { repoPath, sourceSpecifier } = require('../../helpers/sources');

const {
  CLEAN_CLOCK,
  COMMIT_REMINDER_INTERVAL_MS,
  COMMIT_REMINDER_LINES,
  commitReminderDot,
  commitReminderDuration,
  commitReminderHint,
  COMMIT_REMINDER_START_SPEC,
  commitReminderState,
  nextCommitReminderClock,
  nextCommitReminderRefreshMs,
  parseCommitReminderStart,
} = loadRenderer('src/features/git/useGitSession.ts');
const { createFormatters } = loadRenderer('shared/core/i18n/format.ts');
const { parseStoredPreferences } = loadRenderer('src/lib/projectPreference.ts');
const { COMMIT_TYPE_PROJECTS_MAX } = loadRenderer('src/features/git/commitTypePreference.ts');
const { parseGitInfo, CHANGED_LINES_MAX } = loadRenderer('src/features/git/gitChipBridge.ts');
const { MAIN_LIMITS } = loadRenderer('electron/lib/mainLimits.ts');

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const HEAD = 'a'.repeat(40);
const NEXT_HEAD = 'b'.repeat(40);
const CLEAN = { kind: 'clean' };
const dirtyOn = (head) => ({ kind: 'dirty', head });

test('the two triggers are fixed: one hour, and 200 changed lines', () => {
  assert.equal(COMMIT_REMINDER_INTERVAL_MS, HOUR_MS);
  assert.equal(COMMIT_REMINDER_LINES, 200);
});

test('the clock counts only time with uncommitted changes', () => {
  // Clean stays clean, however long: an open project with nothing to commit is never reminded of anything.
  assert.equal(nextCommitReminderClock(CLEAN_CLOCK, CLEAN, 5 * HOUR_MS, undefined), CLEAN_CLOCK);
  assert.deepEqual(commitReminderState(CLEAN_CLOCK, undefined, 5 * HOUR_MS), { kind: 'quiet', dueAtMs: undefined });
  // The first change starts it; later reads on the same commit keep its start; none left stops it.
  const started = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 1_000, undefined);
  assert.deepEqual(started, { kind: 'dirty', sinceMs: 1_000, head: HEAD });
  assert.equal(nextCommitReminderClock(started, dirtyOn(HEAD), 50 * MINUTE_MS, undefined), started, 'a later read keeps the start');
  assert.equal(nextCommitReminderClock(started, CLEAN, 2 * HOUR_MS, undefined), CLEAN_CLOCK);
  // A commit that leaves changes behind is still a commit: the remaining work counts from it.
  assert.deepEqual(nextCommitReminderClock(started, dirtyOn(NEXT_HEAD), 2 * HOUR_MS, undefined), { kind: 'dirty', sinceMs: 2 * HOUR_MS, head: NEXT_HEAD });
  // A repository with no commit yet still counts, from now.
  assert.deepEqual(nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(undefined), 7, undefined), { kind: 'dirty', sinceMs: 7, head: undefined });
});

test('reopened on the same commit, the clock goes on from the kept start; on another commit, from now', () => {
  const kept = { sinceMs: 1_000, head: HEAD };
  // The same work, left uncommitted while the project was closed: due at once when the hour has passed.
  const resumed = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 6 * HOUR_MS, kept);
  assert.deepEqual(resumed, { kind: 'dirty', sinceMs: 1_000, head: HEAD });
  assert.deepEqual(commitReminderState(resumed, undefined, 6 * HOUR_MS), { kind: 'time', sinceMs: 1_000 });
  // A commit made elsewhere, an amend or another branch: the changes are newer than the kept start.
  assert.deepEqual(nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(NEXT_HEAD), 6 * HOUR_MS, kept), { kind: 'dirty', sinceMs: 6 * HOUR_MS, head: NEXT_HEAD });
  assert.deepEqual(nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(undefined), 6 * HOUR_MS, kept), { kind: 'dirty', sinceMs: 6 * HOUR_MS, head: undefined });
  // Nothing to commit: the kept start means nothing any more.
  assert.equal(nextCommitReminderClock(CLEAN_CLOCK, CLEAN, 6 * HOUR_MS, kept), CLEAN_CLOCK);
  // A start ahead of now (this computer's clock went back) counts from now instead of a negative time.
  assert.deepEqual(nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 500, kept), { kind: 'dirty', sinceMs: 500, head: HEAD });
});

test('a kept start is parsed like any input, and stays bounded', () => {
  assert.deepEqual(parseCommitReminderStart({ sinceMs: 1_000, head: HEAD }), { sinceMs: 1_000, head: HEAD });
  assert.deepEqual(parseCommitReminderStart({ sinceMs: 0, head: 'c'.repeat(64) }), { sinceMs: 0, head: 'c'.repeat(64) }, 'a SHA-256 repository');
  for (const bad of [
    undefined,
    'start',
    [1_000, HEAD],
    { sinceMs: -1, head: HEAD },
    { sinceMs: 1.5, head: HEAD },
    { sinceMs: Number.MAX_SAFE_INTEGER + 1, head: HEAD },
    { sinceMs: '1000', head: HEAD },
    { sinceMs: 1_000 },
    { sinceMs: 1_000, head: 'a'.repeat(39) },
    { sinceMs: 1_000, head: 'A'.repeat(40) },
    { sinceMs: 1_000, head: 'main' },
  ]) {
    assert.equal(parseCommitReminderStart(bad), undefined, `refuses ${JSON.stringify(bad)}`);
  }
  assert.equal(COMMIT_REMINDER_START_SPEC.projectsMax, COMMIT_TYPE_PROJECTS_MAX, 'as many projects as the commit type kept beside it');
  const many = JSON.stringify(
    Array.from({ length: COMMIT_REMINDER_START_SPEC.projectsMax + 5 }, (_, index) => [`project-${index}`, { sinceMs: index, head: HEAD }]),
  );
  assert.equal(parseStoredPreferences(many, COMMIT_REMINDER_START_SPEC).length, COMMIT_REMINDER_START_SPEC.projectsMax);
});

test('the time trigger is due at the hour, not a moment before, and stays due', () => {
  const clock = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 0, undefined);
  assert.deepEqual(commitReminderState(clock, 0, HOUR_MS - 1), { kind: 'quiet', dueAtMs: HOUR_MS });
  assert.deepEqual(commitReminderState(clock, 0, HOUR_MS), { kind: 'time', sinceMs: 0 });
  assert.deepEqual(commitReminderState(clock, 0, 10 * HOUR_MS), { kind: 'time', sinceMs: 0 }, 'still due hours later, counting from the first change');
  // Without a count (Studio, or a count that failed) time stands alone.
  assert.deepEqual(commitReminderState(clock, undefined, HOUR_MS - 1), { kind: 'quiet', dueAtMs: HOUR_MS });
  assert.deepEqual(commitReminderState(clock, undefined, HOUR_MS), { kind: 'time', sinceMs: 0 });
});

test('the lines trigger is due at the threshold and not one line before, at any hour', () => {
  const clock = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 0, undefined);
  assert.deepEqual(commitReminderState(clock, COMMIT_REMINDER_LINES - 1, 1), { kind: 'quiet', dueAtMs: HOUR_MS }, 'one line short: quiet');
  assert.deepEqual(commitReminderState(clock, COMMIT_REMINDER_LINES, 1), { kind: 'lines', lines: COMMIT_REMINDER_LINES }, 'at the threshold: due');
  assert.deepEqual(commitReminderState(clock, 230, 1), { kind: 'lines', lines: 230 });
  assert.deepEqual(commitReminderState(clock, CHANGED_LINES_MAX, 1), { kind: 'lines', lines: CHANGED_LINES_MAX }, 'the most main reports');
  // Whatever the work spans: one file or fifty, the count is the total, so the state has no notion of files.
  // Nothing to commit means no lines to count, whatever number a stale read still holds.
  assert.deepEqual(commitReminderState(CLEAN_CLOCK, 5_000, 1), { kind: 'quiet', dueAtMs: undefined });
});

test('whichever comes first: time and lines together show the lines, and either alone shows itself', () => {
  const clock = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 0, undefined);
  // Lines first (ten minutes in), then the hour passes: the sentence stays the plain count, needing no clock to keep up.
  assert.deepEqual(commitReminderState(clock, 300, 10 * MINUTE_MS), { kind: 'lines', lines: 300 });
  assert.deepEqual(commitReminderState(clock, 300, 3 * HOUR_MS), { kind: 'lines', lines: 300 });
  // Time first (the hour, with few lines): shows the time; when the lines catch up it moves to the count.
  assert.deepEqual(commitReminderState(clock, 12, HOUR_MS), { kind: 'time', sinceMs: 0 });
  assert.deepEqual(commitReminderState(clock, 250, HOUR_MS), { kind: 'lines', lines: 250 });
  // Reverting lines below the threshold after the hour leaves the time reminder, which a commit alone clears.
  assert.deepEqual(commitReminderState(clock, 3, 2 * HOUR_MS), { kind: 'time', sinceMs: 0 });
});

test('the rail dot: none when clean, grey from one change to 199 lines, colour at 200 lines or the hour', () => {
  const dirty = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 0, undefined);
  assert.equal(commitReminderDot(commitReminderState(CLEAN_CLOCK, 0, 0)), 'none', 'nothing uncommitted: no dot');
  assert.equal(commitReminderDot(commitReminderState(CLEAN_CLOCK, 500, 5 * HOUR_MS)), 'none', 'a stale count on a clean tree is no dot');
  assert.equal(commitReminderDot(commitReminderState(dirty, 1, 0)), 'pending', 'one changed line: grey');
  assert.equal(commitReminderDot(commitReminderState(dirty, 0, 0)), 'pending', 'a binary or renamed file, no lines: still grey');
  assert.equal(commitReminderDot(commitReminderState(dirty, undefined, 0)), 'pending', 'not counted: grey');
  assert.equal(commitReminderDot(commitReminderState(dirty, COMMIT_REMINDER_LINES - 1, 0)), 'pending', '199: grey');
  assert.equal(commitReminderDot(commitReminderState(dirty, COMMIT_REMINDER_LINES, 0)), 'due', '200: colour');
  assert.equal(commitReminderDot(commitReminderState(dirty, 1, HOUR_MS - 1)), 'pending', 'a moment short of the hour: grey');
  assert.equal(commitReminderDot(commitReminderState(dirty, 1, HOUR_MS)), 'due', 'the hour: colour');
  const committed = nextCommitReminderClock(dirty, CLEAN, HOUR_MS, undefined);
  assert.equal(commitReminderDot(commitReminderState(committed, 0, HOUR_MS)), 'none', 'a commit or a discard clears it');
  assert.throws(
    () => commitReminderDot({ kind: 'lines', lines: COMMIT_REMINDER_LINES - 1 }),
    /Assertion failed: Commit reminder: a lines reminder is at the threshold/,
  );
});

test('a due time reminder wakes when the time it shows next changes', () => {
  // Under an hour the wording moves each minute; from an hour on, each hour.
  assert.equal(nextCommitReminderRefreshMs(0, 30 * MINUTE_MS), 31 * MINUTE_MS);
  assert.equal(nextCommitReminderRefreshMs(0, 59 * MINUTE_MS + 30_000), HOUR_MS);
  assert.equal(nextCommitReminderRefreshMs(0, HOUR_MS), 2 * HOUR_MS);
  assert.equal(nextCommitReminderRefreshMs(0, 2 * HOUR_MS - 1), 2 * HOUR_MS);
  assert.equal(nextCommitReminderRefreshMs(5_000, 5_000 + 3 * HOUR_MS), 5_000 + 4 * HOUR_MS, 'counted from the first change');
});

test('the reminder refuses what cannot happen, loudly', () => {
  const clock = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 0, undefined);
  assert.throws(() => nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), Number.NaN, undefined), /Commit reminder: the time is a number/);
  assert.throws(() => commitReminderState(clock, 1, Number.NaN), /Commit reminder: the time is a number/);
  assert.throws(() => commitReminderState(clock, -1, 0), /Commit reminder: changed lines are not negative/);
  assert.throws(() => commitReminderState(clock, 1.5, 0), /Commit reminder: changed lines are a whole number/);
  assert.throws(() => commitReminderState(clock, Number.NaN, 0), /Commit reminder: changed lines are a whole number/);
  assert.throws(() => nextCommitReminderRefreshMs(HOUR_MS, 0), /Commit reminder: the work became uncommitted before now/);
  const format = createFormatters('en');
  assert.throws(() => commitReminderDuration(-1, format), /Commit reminder: a duration is not negative/);
});

test('the line count in the git info is parsed at its bounds and agrees with main', () => {
  assert.equal(CHANGED_LINES_MAX, MAIN_LIMITS.changedLinesMax, 'the renderer refuses nothing main may send, and nothing past it');
  const info = (changedLines) => ({ isRepo: true, branch: 'main', branches: ['main'], remote: undefined, dirty: true, ahead: 0, parked: [], changedLines });
  assert.equal(parseGitInfo(info(0)).changedLines, 0);
  assert.equal(parseGitInfo(info(230)).changedLines, 230);
  assert.equal(parseGitInfo(info(CHANGED_LINES_MAX)).changedLines, CHANGED_LINES_MAX);
  assert.equal(parseGitInfo(info(undefined)).changedLines, undefined, 'not counted is a state, not an error');
  for (const bad of [-1, 1.5, CHANGED_LINES_MAX + 1, Number.MAX_SAFE_INTEGER + 1, Number.NaN, '200', {}, JSON.parse('null')]) {
    assert.throws(() => parseGitInfo(info(bad)), `refuses ${JSON.stringify(bad)}`);
  }
});

test('a duration reads in whole minutes under an hour and whole hours from there', () => {
  const format = createFormatters('en');
  assert.equal(commitReminderDuration(30 * MINUTE_MS, format), '30 minutes');
  assert.equal(commitReminderDuration(59 * MINUTE_MS + 59_000, format), '59 minutes');
  assert.equal(commitReminderDuration(HOUR_MS, format), '1 hour');
  assert.equal(commitReminderDuration(2 * HOUR_MS + 59 * MINUTE_MS, format), '2 hours');
  // French puts a no-break space between the number and the unit; any space is accepted here.
  assert.match(commitReminderDuration(2 * HOUR_MS, createFormatters('fr')), /^2\sheures$/);
});

test('in the panel, the reminder appears after an hour or 200 changed lines, and only then', async (context) => {
  const directory = repoPath('node_modules/.stacki-test/commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'reminder.cjs');
  await esbuild.build({
    stdin: {
      contents: [
        `export { useCommitReminder } from ${sourceSpecifier('src/features/git/useGitSession.ts')};`,
        `export { CommitReminderNote } from ${sourceSpecifier('src/features/git/GitChipView.tsx')};`,
        `export { BranchIndicator } from ${sourceSpecifier('src/features/git/BranchIndicator.tsx')};`,
      ].join('\n'),
      resolveDir: repoPath('src'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'localStorage']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  window.matchMedia = () => ({ matches: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  // React schedules its own work with setImmediate, which stays real; only the reminder's clock and timer are mocked.
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_764_000_000_000 });
  context.after(() => mock.timers.reset());
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { useCommitReminder, CommitReminderNote, BranchIndicator } = require(outfile);

  function Harness({ info, project }) {
    const reminder = useCommitReminder(info, project);
    return React.createElement(CommitReminderNote, { reminder });
  }
  const repository = (dirty, head = HEAD, changedLines = undefined) => ({
    isRepo: true,
    branch: 'main',
    branches: ['main'],
    parked: [],
    head,
    dirty,
    ahead: 0,
    trunk: 'main',
    changedLines: dirty ? changedLines : 0,
  });
  const site = { path: '/site', name: 'Site' };
  let root = createRoot(document.getElementById('root'));
  // Closing and opening the project again: the window's memory is gone, only what this computer kept remains.
  const reopen = async (info) => {
    await act(async () => root.unmount());
    root = createRoot(document.getElementById('root'));
    await render(info);
  };
  const keptStart = (project) => JSON.parse(localStorage.getItem('stacki.git.uncommittedSince') ?? '[]').find(([stored]) => stored === project)?.[1];
  const render = (info, project = site) => act(async () => root.render(React.createElement(Harness, { info, project })));
  const pass = (milliseconds) => act(async () => mock.timers.tick(milliseconds));
  const note = () => document.querySelector('.git-commit-reminder')?.textContent;
  try {
    // Open for two hours with nothing to commit: no reminder at all, and nothing kept.
    await render(repository(false));
    await pass(2 * HOUR_MS);
    assert.equal(note(), undefined, 'nothing to commit, nothing to say');
    assert.equal(keptStart('/site\nSite'), undefined);

    // The first change shows nothing: the panel's own count of changes is the status, the reminder is for later.
    await render(repository(true, HEAD, 5));
    assert.equal(note(), undefined, 'not right away');
    assert.equal(document.querySelectorAll('button, [role="button"], select').length, 0, 'no setting, no clock, no button');

    // Time alone: a minute short of the hour, still quiet; at the hour, the note, without any lines.
    await pass(59 * MINUTE_MS);
    assert.equal(note(), undefined);
    await pass(MINUTE_MS);
    assert.equal(note(), 'Uncommitted changes for 1 hour', 'the sentence the branch chip shows');
    assert.equal(document.querySelectorAll('.git-commit-reminder button').length, 0, 'no button: nothing snoozes it');

    // Nothing snoozes it: it stays, and its time moves on by itself, counting from the first change.
    await pass(HOUR_MS - 1);
    assert.equal(note(), 'Uncommitted changes for 1 hour');
    await pass(1);
    assert.equal(note(), 'Uncommitted changes for 2 hours', 'the time shown keeps up without a git read');
    assert.deepEqual(keptStart('/site\nSite'), { sinceMs: 1_764_000_000_000 + 2 * HOUR_MS, head: HEAD }, 'the start and its commit are kept');

    // Whichever first: the lines pass the threshold while the time reminder shows, and the count takes over.
    await render(repository(true, HEAD, 230));
    assert.equal(note(), '230 changed lines not committed yet');
    // Back under the threshold (changes reverted) leaves the time reminder, which only a commit clears.
    await render(repository(true, HEAD, 12));
    assert.equal(note(), 'Uncommitted changes for 2 hours');

    // A commit quiets it and forgets the start.
    await render(repository(false));
    assert.equal(note(), undefined);
    assert.equal(keptStart('/site\nSite'), undefined, 'nothing to commit, nothing kept');

    // Lines alone: a big change with only seconds on the clock shows at the threshold and not a line before.
    await render(repository(true, HEAD, COMMIT_REMINDER_LINES - 1));
    await pass(2 * MINUTE_MS);
    assert.equal(note(), undefined, 'one line short');
    await render(repository(true, HEAD, COMMIT_REMINDER_LINES));
    assert.equal(note(), '200 changed lines not committed yet', 'at the threshold, at once');
    // It stays: a git read that no longer counts (a failed count) does not hide a reminder that was already due by time,
    // but a commit does clear it, and the next change starts a fresh clock.
    await render(repository(false));
    assert.equal(note(), undefined);
    await render(repository(true, HEAD, 3));
    await pass(30 * MINUTE_MS);
    assert.equal(note(), undefined, 'a fresh clock after the commit');
    // A count that is not a count is ignored: time alone applies.
    for (const bad of [-5, 1.5, Number.NaN]) {
      await render(repository(true, HEAD, bad));
      assert.equal(note(), undefined, `${bad} lines is no reason to remind`);
    }
    await render(repository(true, HEAD, undefined));
    await pass(30 * MINUTE_MS);
    assert.equal(note(), 'Uncommitted changes for 1 hour', 'not counted (Studio): time alone still reminds');

    // Closed for three hours and opened on the same commit: the same work, so the reminder shows at once.
    await act(async () => root.unmount());
    await pass(3 * HOUR_MS);
    root = createRoot(document.getElementById('root'));
    await render(repository(true, HEAD, 4));
    assert.equal(note(), 'Uncommitted changes for 4 hours', 'counted from the first change, across the closed hours');

    // Opened on another commit (made elsewhere, amended, another branch): newer changes, a fresh hour.
    await reopen(repository(true, NEXT_HEAD, 4));
    assert.equal(note(), undefined, 'a commit since the kept start');
    assert.equal(keptStart('/site\nSite').head, NEXT_HEAD, 'the new start is kept on the new commit');
    // Reopened with a big change already there: the count shows at once, without waiting for any clock.
    await reopen(repository(true, NEXT_HEAD, 900));
    assert.equal(note(), '900 changed lines not committed yet');

    // Another project starts from its own clock.
    await render(repository(true, HEAD, 1), { path: '/other', name: 'Other' });
    assert.equal(note(), undefined, 'no carried-over clock');
  } finally {
    await act(async () => root.unmount());
  }

  // The branch chip: a dot and the sentence once due, nothing otherwise.
  const chipRoot = createRoot(document.getElementById('root'));
  const chip = (reminder) =>
    act(async () => chipRoot.render(React.createElement(BranchIndicator, { projectPath: '/site', info: repository(true), onOpen: () => {}, reminder })));
  try {
    await chip(undefined);
    assert.equal(document.querySelector('.stacki-branch-reminder') === null, true, 'quiet: no dot');
    await chip('230 changed lines not committed yet');
    assert.ok(document.querySelector('.stacki-branch-reminder'), 'due: a dot');
    assert.match(document.querySelector('.stacki-branch-chip').getAttribute('aria-label'), /230 changed lines not committed yet/);
  } finally {
    await act(async () => chipRoot.unmount());
  }
});

test('driven by git reads, the dot follows the work and never blinks while git is read again', async (context) => {
  const directory = repoPath('node_modules/.stacki-test/commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'reminderDot.cjs');
  await esbuild.build({
    stdin: {
      contents: `export { useCommitReminder, commitReminderDot } from ${sourceSpecifier('src/features/git/useGitSession.ts')};`,
      resolveDir: repoPath('src'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  // A fresh document, so this test runs alone as well as after the others.
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'localStorage']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_764_000_000_000 });
  context.after(() => mock.timers.reset());
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { useCommitReminder, commitReminderDot: dotOf } = require(outfile);
  // Every state the dot passed through, in order, so a blink between two renders would show as an extra entry.
  const seen = [];
  function Harness({ info }) {
    const dot = dotOf(useCommitReminder(info, { path: '/dot', name: 'Dot' }).state);
    if (seen[seen.length - 1] !== dot) {
      seen.push(dot);
    }
    return React.createElement('span', { 'data-dot': dot });
  }
  const repository = (dirty, changedLines) => ({
    isRepo: true,
    branch: 'main',
    branches: ['main'],
    parked: [],
    head: HEAD,
    dirty,
    ahead: 0,
    trunk: 'main',
    changedLines,
  });
  const root = createRoot(document.getElementById('root'));
  const render = (info) => act(async () => root.render(React.createElement(Harness, { info })));
  const dot = () => document.querySelector('[data-dot]').getAttribute('data-dot');
  try {
    await render(repository(false, 0));
    assert.equal(dot(), 'none', '0 changes: no dot');
    await render(repository(true, 1));
    assert.equal(dot(), 'pending', '1 file, 1 line: grey');
    // The editor keeps the last git info while it reads again; with none at all (a read not answered yet) the dot keeps
    // what it knew instead of blinking out.
    await render(undefined);
    assert.equal(dot(), 'pending', 'a refresh with no answer yet keeps the grey dot');
    await render(repository(true, 199));
    assert.equal(dot(), 'pending', '199 lines: grey');
    await render(repository(true, 200));
    assert.equal(dot(), 'due', '200 lines: colour');
    await render(undefined);
    assert.equal(dot(), 'due', 'a refresh keeps the colour too');
    await render(repository(false, 0));
    assert.equal(dot(), 'none', 'a commit or a discard clears it');
    assert.deepEqual(seen, ['none', 'pending', 'due', 'none'], 'no state in between: nothing blinked');
  } finally {
    await act(async () => root.unmount());
  }
});

test('on Desktop, the Git tab dot is grey while changes wait, colour once due, and none while its panel is open', async () => {
  const directory = repoPath('node_modules/.stacki-test/commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'railBadge.cjs');
  await esbuild.build({
    stdin: {
      contents: [
        `export { DesktopGitContext } from ${sourceSpecifier('src/app/shell/DesktopGitPull.tsx')};`,
        `export { railBadge } from ${sourceSpecifier('src/app/LeftRail.tsx')};`,
      ].join('\n'),
      resolveDir: repoPath('src'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
    loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.woff2': 'empty' },
    logLevel: 'silent',
  });
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { DesktopGitContext, railBadge } = require(outfile);
  const reminder = (state) => ({ state, nowMs: HOUR_MS });
  const git = (value, access = 'allowed') => ({ session: { host: { reminder: value } }, incoming: 0, access, shortcut: undefined });
  const root = createRoot(document.getElementById('root'));
  const render = (value, { pressed = false, access = 'allowed' } = {}) =>
    act(async () =>
      root.render(React.createElement(DesktopGitContext.Provider, { value: git(value, access) }, railBadge('history', { admin: false, pressed }))),
    );
  const dot = () => document.querySelector('.rail-badge') ?? undefined;
  try {
    await render(reminder({ kind: 'quiet', dueAtMs: undefined }));
    assert.equal(dot(), undefined, 'nothing to commit: no dot');
    await render(reminder({ kind: 'quiet', dueAtMs: 2 * HOUR_MS }));
    assert.equal(dot().getAttribute('data-state'), 'pending', 'changes wait: a grey dot');
    assert.ok(dot().classList.contains('is-pending'), 'grey and smaller by its class');
    assert.equal(dot().getAttribute('aria-label'), 'Changes not yet saved to a version');
    await render(reminder({ kind: 'time', sinceMs: 0 }));
    assert.equal(dot().getAttribute('data-state'), 'due');
    assert.equal(dot().classList.contains('is-pending'), false, 'due: the accent dot');
    assert.equal(dot().getAttribute('aria-label'), 'Time to commit: Uncommitted changes for 1 hour');
    await render(reminder({ kind: 'lines', lines: 230 }));
    assert.equal(dot().getAttribute('aria-label'), 'Time to commit: 230 changed lines not committed yet');
    await render(reminder({ kind: 'quiet', dueAtMs: 2 * HOUR_MS }), { pressed: true });
    assert.equal(dot(), undefined, 'the open panel lists the changes instead');
    await render(reminder({ kind: 'quiet', dueAtMs: 2 * HOUR_MS }), { access: 'denied' });
    assert.equal(dot(), undefined, 'no grey dot for a role without the Git panel either');
    await render(reminder({ kind: 'time', sinceMs: 0 }), { pressed: true });
    assert.equal(dot(), undefined, 'the open panel shows the note instead');
    await render(reminder({ kind: 'lines', lines: 230 }), { access: 'denied' });
    assert.equal(dot(), undefined, 'a role without the Git panel has nowhere to commit from');
  } finally {
    await act(async () => root.unmount());
  }
});

test('the Git tab tooltip says what the grey and the coloured dot mean, and nothing with no dot', async () => {
  const directory = repoPath('node_modules/.stacki-test/commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'railTip.cjs');
  await esbuild.build({
    stdin: {
      contents: [
        `export { DesktopGitContext } from ${sourceSpecifier('src/app/shell/DesktopGitPull.tsx')};`,
        `export { RailTipText } from ${sourceSpecifier('src/app/LeftRail.tsx')};`,
      ].join('\n'),
      resolveDir: repoPath('src'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
    loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.woff2': 'empty' },
    logLevel: 'silent',
  });
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { DesktopGitContext, RailTipText } = require(outfile);
  const label = 'Git (⌘G)';
  const hint = 'Grey dot: you have changes not yet saved to a version. It changes colour after an hour, or at 200 changed lines.';
  const due = 'Coloured dot: a lot of work has piled up. Consider committing it as a version.';
  const git = (state, access = 'allowed') => ({ session: { reminder: { state, nowMs: 0 } }, incoming: 0, access, shortcut: undefined });
  const root = createRoot(document.getElementById('root'));
  const render = (state, { id = 'history', access = 'allowed' } = {}) =>
    act(async () =>
      root.render(React.createElement(DesktopGitContext.Provider, { value: git(state, access) }, React.createElement(RailTipText, { id, label }))),
    );
  const text = () => document.getElementById('root').textContent;
  const note = () => document.querySelector('.rail-tooltip-note')?.textContent;
  try {
    await render({ kind: 'quiet', dueAtMs: HOUR_MS });
    assert.equal(note(), hint, 'grey dot: the tooltip says what grey means and when it turns colour');
    assert.equal(text(), `${label}${hint}`, 'the name and key first, then the sentence');
    await render({ kind: 'quiet', dueAtMs: undefined });
    assert.equal(text(), label, 'nothing to commit: the name and key alone');
    await render({ kind: 'time', sinceMs: 0 });
    assert.equal(note(), due, 'coloured dot: the tooltip says what colour means');
    await render({ kind: 'lines', lines: 230 });
    assert.equal(text(), `${label}${due}`);
    await render({ kind: 'quiet', dueAtMs: HOUR_MS }, { id: 'pages' });
    assert.equal(text(), label, 'only the Git tab carries the sentence');
    await render({ kind: 'quiet', dueAtMs: HOUR_MS }, { access: 'denied' });
    assert.equal(text(), label, 'a role without the Git panel has nowhere to commit from');
  } finally {
    await act(async () => root.unmount());
  }
});

test('the hint refuses a quiet reminder that should already have fired', () => {
  const translate = (key) => key;
  assert.throws(
    () => commitReminderHint({ state: { kind: 'quiet', dueAtMs: HOUR_MS }, nowMs: HOUR_MS }, translate),
    /Assertion failed: Commit reminder: a quiet reminder fires later/,
  );
  assert.equal(commitReminderHint({ state: { kind: 'quiet', dueAtMs: HOUR_MS }, nowMs: 0 }, translate), 'git.reminder.hint.pending');
  assert.equal(commitReminderHint({ state: { kind: 'lines', lines: 230 }, nowMs: 0 }, translate), 'git.reminder.hint.due');
  assert.equal(commitReminderHint({ state: { kind: 'quiet', dueAtMs: undefined }, nowMs: 0 }, translate), undefined);
});
