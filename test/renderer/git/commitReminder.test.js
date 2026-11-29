// Goal: the reminder to commit (src/features/git/useGitSession.ts) speaks only about work that has stayed
// uncommitted for the chosen interval: never about an open project with nothing to commit, never when it is off,
// until a commit once due (nothing snoozes it), and its interval and when the work began (on which commit) are kept
// per project on this computer, nowhere else.
// Methodology: first the pure pieces through the app's bundler — the clock's transitions, the state for every
// setting, the stored-preference parser on malformed storage and at its bound, the duration wording, and the pinned
// assertion messages. Then the real hook, the one-line note, the clock that picks the interval and the branch chip
// mounted in jsdom under node:test's mocked clock, so an hour passes in a tick: the reminder appears at the interval
// and not a minute before, with no button, and stays until a commit quiets it; reopened on the same commit after hours
// closed it shows at once with the whole time, and on another commit it starts afresh; the clock's tooltip says what it is for
// and names the interval, it dims for Off, Off silences it and is remembered, and another project starts from its own state. Last, Desktop's
// Git tab: its dot shows only while the reminder is due, and stays away while the Git panel is open or for a role
// without it.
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
  COMMIT_REMINDER_DEFAULT,
  commitReminderDuration,
  COMMIT_REMINDER_SPEC,
  COMMIT_REMINDER_START_SPEC,
  commitReminderState,
  nextCommitReminderClock,
  nextCommitReminderRefreshMs,
  parseCommitReminderSetting,
  parseCommitReminderStart,
} = loadRenderer('src/features/git/useGitSession.ts');
const { createFormatters } = loadRenderer('shared/core/i18n/format.ts');
const { parseStoredPreferences } = loadRenderer('src/lib/projectPreference.ts');
const { COMMIT_TYPE_PROJECTS_MAX } = loadRenderer('src/features/git/commitTypePreference.ts');

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const HEAD = 'a'.repeat(40);
const NEXT_HEAD = 'b'.repeat(40);
const CLEAN = { kind: 'clean' };
const dirtyOn = (head) => ({ kind: 'dirty', head });

test('the clock counts only time with uncommitted changes', () => {
  assert.equal(COMMIT_REMINDER_DEFAULT, 60, 'on by default, at one hour');
  // Clean stays clean, however long: an open project with nothing to commit is never reminded of anything.
  assert.equal(nextCommitReminderClock(CLEAN_CLOCK, CLEAN, 5 * HOUR_MS, undefined), CLEAN_CLOCK);
  assert.deepEqual(commitReminderState(CLEAN_CLOCK, 60, 5 * HOUR_MS), { kind: 'quiet', dueAtMs: undefined });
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
  // The same work, left uncommitted while the project was closed: due at once when the interval has passed.
  const resumed = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 6 * HOUR_MS, kept);
  assert.deepEqual(resumed, { kind: 'dirty', sinceMs: 1_000, head: HEAD });
  assert.deepEqual(commitReminderState(resumed, 60, 6 * HOUR_MS), { kind: 'due', sinceMs: 1_000 });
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
  assert.equal(COMMIT_REMINDER_START_SPEC.projectsMax, COMMIT_TYPE_PROJECTS_MAX, 'as many projects as the interval beside it');
  const many = JSON.stringify(
    Array.from({ length: COMMIT_REMINDER_START_SPEC.projectsMax + 5 }, (_, index) => [`project-${index}`, { sinceMs: index, head: HEAD }]),
  );
  assert.equal(parseStoredPreferences(many, COMMIT_REMINDER_START_SPEC).length, COMMIT_REMINDER_START_SPEC.projectsMax);
});

test('the reminder is due at the interval, not a moment before, and stays due', () => {
  const clock = nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), 0, undefined);
  assert.deepEqual(commitReminderState(clock, 60, HOUR_MS - 1), { kind: 'quiet', dueAtMs: HOUR_MS });
  assert.deepEqual(commitReminderState(clock, 60, HOUR_MS), { kind: 'due', sinceMs: 0 });
  assert.deepEqual(commitReminderState(clock, 30, 30 * MINUTE_MS), { kind: 'due', sinceMs: 0 });
  assert.deepEqual(commitReminderState(clock, 240, 3 * HOUR_MS), { kind: 'quiet', dueAtMs: 4 * HOUR_MS });
  assert.deepEqual(commitReminderState(clock, 'off', 100 * HOUR_MS), { kind: 'quiet', dueAtMs: undefined }, 'off is never due');
  assert.deepEqual(commitReminderState(clock, 60, 10 * HOUR_MS), { kind: 'due', sinceMs: 0 }, 'still due hours later, counting from the first change');
});

test('a due reminder wakes when the time it shows next changes', () => {
  // Under an hour the wording moves each minute; from an hour on, each hour.
  assert.equal(nextCommitReminderRefreshMs(0, 30 * MINUTE_MS), 31 * MINUTE_MS);
  assert.equal(nextCommitReminderRefreshMs(0, 59 * MINUTE_MS + 30_000), HOUR_MS);
  assert.equal(nextCommitReminderRefreshMs(0, HOUR_MS), 2 * HOUR_MS);
  assert.equal(nextCommitReminderRefreshMs(0, 2 * HOUR_MS - 1), 2 * HOUR_MS);
  assert.equal(nextCommitReminderRefreshMs(5_000, 5_000 + 3 * HOUR_MS), 5_000 + 4 * HOUR_MS, 'counted from the first change');
});

test('the reminder refuses what cannot happen, loudly', () => {
  assert.throws(() => nextCommitReminderClock(CLEAN_CLOCK, dirtyOn(HEAD), Number.NaN, undefined), /Commit reminder: the time is a number/);
  assert.throws(() => nextCommitReminderRefreshMs(HOUR_MS, 0), /Commit reminder: the work became uncommitted before now/);
  const format = createFormatters('en');
  assert.throws(() => commitReminderDuration(-1, format), /Commit reminder: a duration is not negative/);
});

test('the stored interval is parsed like any input, and stays bounded', () => {
  assert.equal(parseCommitReminderSetting('off'), 'off');
  assert.equal(parseCommitReminderSetting(120), 120);
  // JSON's null is one of the shapes storage can hold.
  for (const bad of [0, 45, '60', -30, 1e9, JSON.parse('null'), undefined, 'OFF', {}]) {
    assert.equal(parseCommitReminderSetting(bad), undefined, `refuses ${JSON.stringify(bad)}`);
  }
  // The store itself is the shared per-project preference (src/lib/projectPreference.ts, tested on its own); here,
  // only that the reminder's spec drops what it refuses and keeps its project bound.
  const stored = JSON.stringify([
    ['a', 'off'],
    ['b', 45],
    ['c', 240],
  ]);
  assert.deepEqual(parseStoredPreferences(stored, COMMIT_REMINDER_SPEC), [
    ['a', 'off'],
    ['c', 240],
  ]);
  assert.equal(COMMIT_REMINDER_SPEC.projectsMax, COMMIT_TYPE_PROJECTS_MAX, 'as many projects as the commit type it is kept beside');
  const many = JSON.stringify(Array.from({ length: COMMIT_REMINDER_SPEC.projectsMax + 5 }, (_, index) => [`project-${index}`, 30]));
  assert.equal(parseStoredPreferences(many, COMMIT_REMINDER_SPEC).length, COMMIT_REMINDER_SPEC.projectsMax);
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

test('in the panel, the reminder appears after an hour of uncommitted work and only then', async (context) => {
  const directory = repoPath('node_modules/.stacki-test/commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'reminder.cjs');
  await esbuild.build({
    stdin: {
      contents: [
        `export { useCommitReminder } from ${sourceSpecifier('src/features/git/useGitSession.ts')};`,
        `export { CommitReminderNote, CommitReminderInterval } from ${sourceSpecifier('src/features/git/GitChipView.tsx')};`,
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
  const { useCommitReminder, CommitReminderNote, CommitReminderInterval, BranchIndicator } = require(outfile);

  function Harness({ info, project }) {
    const reminder = useCommitReminder(info, project);
    return React.createElement(
      React.Fragment,
      undefined,
      React.createElement(CommitReminderNote, { reminder }),
      React.createElement(CommitReminderInterval, { reminder, disabled: false }),
    );
  }
  const repository = (dirty, head = HEAD) => ({ isRepo: true, branch: 'main', branches: ['main'], parked: [], head, dirty, ahead: 0, trunk: 'main' });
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
  const storedChoice = (project) => JSON.parse(localStorage.getItem('stacki.git.commitReminders')).find(([stored]) => stored === project)?.[1];
  const clock = () => document.querySelector('[aria-label="Remind me to commit"]');
  // The app's tooltip keeps its text in the description the wrapper points to, read by screen readers and shown on hover.
  const tip = () => document.getElementById(clock().closest('.git-commit-reminder-tip').getAttribute('aria-describedby')).textContent;
  const choose = async (label) => {
    await act(async () => document.querySelector('[aria-label="Remind me to commit"]').click());
    const row = [...document.querySelectorAll('.dd-option')].find((option) => option.textContent.includes(label));
    assert.ok(row, `the interval menu lists ${label}`);
    await act(async () => row.click());
  };
  try {
    // Open for two hours with nothing to commit: no reminder at all, and nothing kept.
    await render(repository(false));
    await pass(2 * HOUR_MS);
    assert.equal(note(), undefined, 'nothing to commit, nothing to say');
    assert.equal(keptStart('/site\nSite'), undefined);
    // The clock's tooltip says what it is for and the interval; no native title doubles it; not dimmed while on.
    assert.equal(tip(), 'Remind me to commit: 1 hour');
    assert.equal(clock().hasAttribute('title'), false, 'one tooltip, the app’s');
    assert.equal(clock().classList.contains('is-off'), false);

    // The first change starts the clock; a minute short of the hour, still quiet; at the hour, the note.
    await render(repository(true));
    await pass(59 * MINUTE_MS);
    assert.equal(note(), undefined);
    await pass(MINUTE_MS);
    assert.equal(note(), 'Uncommitted changes for 1 hour', 'the sentence the branch chip shows');
    assert.equal(document.querySelectorAll('.git-commit-reminder button').length, 0, 'no button: Off on the clock silences it');

    // Nothing snoozes it: it stays, and its time moves on by itself, counting from the first change.
    await pass(HOUR_MS - 1);
    assert.equal(note(), 'Uncommitted changes for 1 hour');
    await pass(1);
    assert.equal(note(), 'Uncommitted changes for 2 hours', 'the time shown keeps up without a git read');
    assert.deepEqual(keptStart('/site\nSite'), { sinceMs: 1_764_000_000_000 + 2 * HOUR_MS, head: HEAD }, 'the start and its commit are kept');

    // Closed for three hours and opened on the same commit: the same work, so the reminder shows at once.
    await act(async () => root.unmount());
    await pass(3 * HOUR_MS);
    root = createRoot(document.getElementById('root'));
    await render(repository(true));
    assert.equal(note(), 'Uncommitted changes for 5 hours', 'counted from the first change, across the closed hours');

    // Opened on another commit (made elsewhere, amended, another branch): newer changes, a fresh hour.
    await reopen(repository(true, NEXT_HEAD));
    assert.equal(note(), undefined, 'a commit since the kept start');
    assert.equal(keptStart('/site\nSite').head, NEXT_HEAD, 'the new start is kept on the new commit');

    // A commit (nothing left) quiets it, forgets the start, and the next change starts a fresh hour.
    await render(repository(false, NEXT_HEAD));
    assert.equal(note(), undefined);
    assert.equal(keptStart('/site\nSite'), undefined, 'nothing to commit, nothing kept');
    await render(repository(true));
    await pass(30 * MINUTE_MS);
    assert.equal(note(), undefined, 'a fresh clock after the commit');

    // Off: never, however long, and remembered for this project on this computer.
    await choose('Off');
    await pass(10 * HOUR_MS);
    assert.equal(note(), undefined, 'off is silent');
    assert.equal(storedChoice('/site\nSite'), 'off');
    assert.equal(tip(), 'Remind me to commit: Off');
    assert.equal(clock().classList.contains('is-off'), true, 'the clock dims while off');
    // Back to one hour: remembered like any other choice.
    await choose('1 hour');
    assert.equal(storedChoice('/site\nSite'), 60);

    // Another project starts from its own clock and its own choice.
    await render(repository(true), { path: '/other', name: 'Other' });
    assert.equal(note(), undefined, 'no carried-over clock');
    assert.equal(clock().textContent, '1 hour');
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
    await chip('Uncommitted changes for 1 hour');
    assert.ok(document.querySelector('.stacki-branch-reminder'), 'due: a dot');
    assert.match(document.querySelector('.stacki-branch-chip').getAttribute('aria-label'), /Uncommitted changes for 1 hour/);
  } finally {
    await act(async () => chipRoot.unmount());
  }
});

test('on Desktop, the Git tab carries a dot while the reminder is due, and none while its panel is open', async () => {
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
  const reminder = (state) => ({ setting: 60, state, nowMs: HOUR_MS, choose: () => {} });
  const git = (value, access = 'allowed') => ({ session: { reminder: value }, incoming: 0, access, shortcut: undefined });
  const root = createRoot(document.getElementById('root'));
  const render = (value, { pressed = false, access = 'allowed' } = {}) =>
    act(async () =>
      root.render(React.createElement(DesktopGitContext.Provider, { value: git(value, access) }, railBadge('history', { admin: false, pressed }))),
    );
  const dot = () => document.querySelector('.rail-badge') ?? undefined;
  try {
    await render(reminder({ kind: 'quiet', dueAtMs: HOUR_MS }));
    assert.equal(dot(), undefined, 'quiet: no dot');
    await render(reminder({ kind: 'due', sinceMs: 0 }));
    assert.equal(dot().getAttribute('aria-label'), 'Uncommitted changes for 1 hour');
    await render(reminder({ kind: 'due', sinceMs: 0 }), { pressed: true });
    assert.equal(dot(), undefined, 'the open panel shows the note instead');
    await render(reminder({ kind: 'due', sinceMs: 0 }), { access: 'denied' });
    assert.equal(dot(), undefined, 'a role without the Git panel has nowhere to commit from');
  } finally {
    await act(async () => root.unmount());
  }
});
