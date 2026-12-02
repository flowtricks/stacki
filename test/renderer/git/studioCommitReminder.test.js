// Goal: in Studio the reminder to commit runs for the whole editor, as on Desktop: its clock keeps going and the rail's
// Git tab carries its dot while the Git panel is closed, the panel's line and the dot come from that one clock, git status
// is read again after an edit with the panel closed, and a role without the Git panel never reads git status (Studio's
// server refuses it), shows no dot, and switching to that role does not remount the editor beneath the provider. The dot
// is Desktop's (commitReminderDot.ts): grey from the first uncommitted change, the accent colour at 200 changed lines
// (Studio's server counts them, gitWorkspaceChanges.ts) or after an hour, with the same names and tooltip sentences; a
// commit or a discard clears it without passing through grey, and a status read still in flight never blinks it.
// Methodology: the real StudioGitProvider, useStudioGit, GitPanel and the shared rail dot are bundled from Studio's
// source, its `vendor/stacki/` imports resolved to this repository (what Studio's assembly copies), and mounted in jsdom
// under node:test's mocked clock, so an hour passes in a tick. Git answers through a fake preload bridge that counts the
// status reads; the role comes from Studio's own role store, with an admin's "View as" for the role change. The rail's
// own source is held to drawing the dot and its tooltip on the Git tab, the dot only while that panel is closed, since the
// rail needs a browser. A second run drives the git answers through clean, one line, 199 and 200 lines, a read held in
// flight and a commit, recording every dot state the provider rendered, so a blink would show as an extra entry.
const assert = require('node:assert/strict');
const { test, mock } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath, sourceSpecifier } = require('../../helpers/sources');

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const HEAD = 'a'.repeat(40);

// Studio's sources reach shared code through `vendor/stacki/`, which its assembly fills from this repository.
const vendorFromRepository = {
  name: 'vendor-from-repository',
  setup(build) {
    build.onResolve({ filter: /\/vendor\/stacki\// }, async (args) => {
      const relative = args.path.slice(args.path.indexOf('/vendor/stacki/') + '/vendor/stacki/'.length);
      // esbuild's own resolution, so `.ts` and `.tsx` are found as in any other import.
      const resolved = await build.resolve(`./${relative}`, { resolveDir: repoPath('.'), kind: args.kind });
      return resolved.errors.length === 0 ? { path: resolved.path } : { errors: resolved.errors };
    });
  },
};

test('the rail draws the reminder dot on the Git tab only while the Git panel is closed', () => {
  const rail = fs.readFileSync(repoPath('studio/src/app/EditorRail.tsx'), 'utf8');
  assert.match(rail, /id === 'history' && activeId !== id && <CommitReminderRailDot reminder=\{git\?\.reminder\} \/>/);
  assert.match(
    rail,
    /<CommitReminderRailTip label=\{tip\.label\} reminder=\{tip\.id === 'history' \? git\?\.reminder : undefined\} \/>/,
    'the Git tab tip explains the dot',
  );
  const editor = fs.readFileSync(repoPath('studio/src/app/Editor.tsx'), 'utf8');
  assert.match(editor, /<StudioGitProvider project=\{props\.project\}>/, 'the editor reads git status for its rail and its panel');
});

test('Studio: one clock for the panel and the Git tab, running with the panel closed, never read for a role without Git', async (context) => {
  const directory = repoPath('node_modules/.stacki-test/studio-commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'studio-reminder.cjs');
  await esbuild.build({
    stdin: {
      contents: [
        `export { StudioGitProvider, useStudioGit, GitPanel } from ${sourceSpecifier('studio/src/features/history/GitPanel.tsx')};`,
        `export { setStudioRoles, setEditorRole } from ${sourceSpecifier('studio/src/features/roles/roleStore.ts')};`,
        `export { CommitReminderRailDot } from ${sourceSpecifier('src/features/git/GitChipView.tsx')};`,
        `export { ADMIN_VIEW, can, parseProjectRoles, roleViewOf } from ${sourceSpecifier('shared/properties/projectRoles.ts')};`,
      ].join('\n'),
      resolveDir: repoPath('.'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    plugins: [vendorFromRepository],
    // Studio's and the app's builds compile JSX to the automatic runtime; a bundle from stdin reads no tsconfig to say so.
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
    loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.woff2': 'empty' },
    logLevel: 'silent',
  });
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'localStorage', 'sessionStorage', 'CustomEvent', 'Event']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  window.matchMedia = () => ({ matches: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  // React schedules its own work with setImmediate, which stays real; only the reminder's clock and timers are mocked.
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_764_000_000_000 });
  context.after(() => mock.timers.reset());

  // The preload bridge git answers through: one uncommitted change on a commit, and a count of the status reads.
  let statusReads = 0;
  const info = { isRepo: true, branch: 'main', branches: ['main'], parked: [], head: HEAD, dirty: true, ahead: 0, trunk: 'main' };
  window.avb = {
    gitInfo: async () => {
      statusReads += 1;
      return info;
    },
    gitStatus: async () => [],
    gitIncoming: async () => ({ ok: true, commits: 0 }),
    gitLog: async () => ({ commits: [], atEnd: true }),
  };

  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const studio = require(outfile);
  // Parsed as the app parses a roles file. A writer edits collections and has no Git panel.
  const roles = studio.parseProjectRoles({
    version: 1,
    defaultRole: 'client',
    roles: [
      { id: 'admin', name: 'Admin', members: ['owner'] },
      { id: 'client', name: 'Client', members: ['acme'] },
      { id: 'writer', name: 'Writer', members: ['sam'], access: ['panel:cms'] },
    ],
  });
  assert.equal(studio.can(studio.roleViewOf(roles, 'writer'), 'panel:history'), false, 'the writer has no Git panel');
  studio.setStudioRoles(roles, studio.ADMIN_VIEW);

  const project = { name: 'site', workspaceId: undefined };
  let probeMounts = 0;
  function Probe() {
    const git = studio.useStudioGit();
    React.useEffect(() => {
      probeMounts += 1;
    }, []);
    return React.createElement(
      'div',
      { className: 'probe', 'data-git': git === undefined ? 'none' : 'read' },
      React.createElement(studio.CommitReminderRailDot, { reminder: git?.reminder }),
    );
  }
  const panelProps = { project, flushSave: async () => {}, refreshProject: async () => {}, report: () => {} };
  const root = createRoot(document.getElementById('root'));
  const render = (panelOpen) =>
    act(async () =>
      root.render(
        React.createElement(
          studio.StudioGitProvider,
          { project },
          React.createElement(Probe),
          panelOpen ? React.createElement(studio.GitPanel, panelProps) : undefined,
        ),
      ),
    );
  const pass = (milliseconds) => act(async () => mock.timers.tick(milliseconds));
  const settle = () => act(async () => {});
  const dot = () => document.querySelector('.probe .rail-badge')?.getAttribute('aria-label') ?? undefined;
  const panelLine = () => document.querySelector('.git-commit-reminder')?.textContent ?? undefined;
  try {
    // An admin opens the editor with the Git panel closed: git status is read for the editor, the clock starts.
    await render(false);
    await settle();
    assert.equal(document.querySelector('.probe').dataset.git, 'read');
    assert.ok(statusReads >= 1, 'the editor reads git status with the panel closed');
    assert.equal(dot(), 'Changes not yet saved to a version', 'one uncommitted change: the grey dot, at once');

    // An edit with the panel closed reads git status again, as the open panel did.
    const before = statusReads;
    await act(async () => window.dispatchEvent(new window.Event('studio:source-updated')));
    await settle();
    assert.ok(statusReads > before, 'an edit refreshes git status for the reminder');

    // An hour later, still closed: the Git tab carries the dot, saying why.
    await pass(HOUR_MS);
    assert.equal(dot(), 'Time to commit: Uncommitted changes for 1 hour', 'the clock ran with the panel closed');

    // Opening the panel shows the same sentence: one clock, not a second one started by the panel.
    await render(true);
    await settle();
    assert.equal(panelLine(), 'Uncommitted changes for 1 hour', 'the panel line comes from the editor clock');

    // "View as" a role without the Git panel: no read, no dot, and the editor beneath is not remounted.
    await render(false);
    const mountsBefore = probeMounts;
    await act(async () => studio.setEditorRole('writer'));
    await settle();
    assert.equal(document.querySelector('.probe').dataset.git, 'none', 'no git status for a role without the Git panel');
    assert.equal(dot(), undefined, 'no dot without the Git panel');
    const readsAsClient = statusReads;
    await act(async () => window.dispatchEvent(new window.Event('studio:source-updated')));
    await pass(HOUR_MS);
    assert.equal(statusReads, readsAsClient, 'nothing is read for that role, however many edits');
    assert.equal(probeMounts, mountsBefore, 'a change of role keeps the editor mounted');
  } finally {
    await act(async () => root.unmount());
    delete window.avb;
  }
});

test('Studio: the Git tab dot is grey from the first change, colour at 200 lines, and a commit clears it without a blink', async (context) => {
  const directory = repoPath('node_modules/.stacki-test/studio-commit-reminder');
  fs.mkdirSync(directory, { recursive: true });
  // Its own bundle, so the module state the test above left (the role, the status cache) starts afresh.
  const outfile = path.join(directory, 'studio-dot.cjs');
  await esbuild.build({
    stdin: {
      contents: [
        `export { StudioGitProvider, useStudioGit } from ${sourceSpecifier('studio/src/features/history/GitPanel.tsx')};`,
        `export { setStudioRoles } from ${sourceSpecifier('studio/src/features/roles/roleStore.ts')};`,
        `export { CommitReminderRailDot, CommitReminderRailTip } from ${sourceSpecifier('src/features/git/GitChipView.tsx')};`,
        `export { ADMIN_VIEW, parseProjectRoles } from ${sourceSpecifier('shared/properties/projectRoles.ts')};`,
      ].join('\n'),
      resolveDir: repoPath('.'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    plugins: [vendorFromRepository],
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
    loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.woff2': 'empty' },
    logLevel: 'silent',
  });
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'localStorage', 'sessionStorage', 'CustomEvent', 'Event']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  window.matchMedia = () => ({ matches: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_764_000_000_000 });
  context.after(() => mock.timers.reset());

  // Git's answer, changed by the test between reads; `hold` keeps the next read in flight until it is let go.
  let answer = {
    isRepo: true,
    branch: 'main',
    branches: ['main'],
    parked: [],
    head: HEAD,
    dirty: false,
    dirtyFiles: [],
    changedLines: 0,
    ahead: 0,
    trunk: 'main',
  };
  let held;
  window.avb = {
    gitInfo: () => {
      if (held === undefined) {
        return Promise.resolve(answer);
      }
      return held.promise;
    },
    gitStatus: async () => [],
  };
  const hold = () => {
    let release;
    const promise = new Promise((resolve) => {
      release = () => resolve(answer);
    });
    held = { promise, release };
  };

  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const studio = require(outfile);
  studio.setStudioRoles(
    studio.parseProjectRoles({ version: 1, defaultRole: 'admin', roles: [{ id: 'admin', name: 'Admin', members: ['owner'] }] }),
    studio.ADMIN_VIEW,
  );

  // Every dot state the editor rendered, in order: a blink between two reads would be an extra entry.
  const seen = [];
  function Rail() {
    const git = studio.useStudioGit();
    const kind = git === undefined ? 'unread' : git.reminder.dot.kind;
    if (seen[seen.length - 1] !== kind) {
      seen.push(kind);
    }
    return React.createElement(
      'div',
      { className: 'rail' },
      React.createElement(studio.CommitReminderRailDot, { reminder: git?.reminder }),
      React.createElement('div', { role: 'tooltip' }, React.createElement(studio.CommitReminderRailTip, { label: 'Git (G)', reminder: git?.reminder })),
    );
  }
  const root = createRoot(document.getElementById('root'));
  const settle = () => act(async () => {});
  const edit = async (next) => {
    answer = { ...answer, ...next };
    await act(async () => window.dispatchEvent(new window.Event('studio:source-updated')));
    await settle();
  };
  const dot = () => document.querySelector('.rail .rail-badge') ?? undefined;
  const tip = () => document.querySelector('.rail [role=tooltip]').textContent;
  try {
    await act(async () =>
      root.render(React.createElement(studio.StudioGitProvider, { project: { name: 'grey-site', workspaceId: undefined } }, React.createElement(Rail))),
    );
    await settle();
    assert.equal(dot(), undefined, 'nothing to commit: no dot');
    assert.equal(tip(), 'Git (G)', 'and the tip is the name alone');

    await edit({ dirty: true, dirtyFiles: ['src/pages/index.astro'], changedLines: 1 });
    assert.equal(dot().getAttribute('data-state'), 'grey', 'the first change: grey at once');
    assert.ok(dot().classList.contains('is-pending'), 'the small grey dot, as on Desktop');
    assert.equal(dot().getAttribute('aria-label'), 'Changes not yet saved to a version');
    assert.equal(
      tip(),
      'Git (G)Grey dot: you have changes not yet saved to a version. It changes colour after an hour, or at 200 changed lines.',
      'the tip says what grey means',
    );

    await edit({ changedLines: 199 });
    assert.equal(dot().getAttribute('data-state'), 'grey', '199 lines: still grey');

    // A read in flight while the work reaches 200 lines: the dot keeps grey until git answers, then turns colour.
    hold();
    answer = { ...answer, changedLines: 200 };
    await act(async () => window.dispatchEvent(new window.Event('studio:source-updated')));
    await settle();
    assert.equal(dot().getAttribute('data-state'), 'grey', 'a read in flight keeps what it knew');
    await act(async () => held.release());
    held = undefined;
    await settle();
    assert.equal(dot().getAttribute('data-state'), 'colour', '200 lines: colour');
    assert.equal(dot().classList.contains('is-pending'), false, 'the accent dot');
    assert.equal(dot().getAttribute('aria-label'), 'Time to commit: 200 changed lines not committed yet');
    assert.equal(tip(), 'Git (G)Coloured dot: a lot of work has piled up. Consider committing it as a version.', 'the tip says what colour means');

    // A commit (or a discard) leaves nothing: the dot goes at once, never back through grey.
    hold();
    answer = { ...answer, dirty: false, dirtyFiles: [], changedLines: 0, head: 'b'.repeat(40) };
    await act(async () => window.dispatchEvent(new window.Event('studio:source-updated')));
    await settle();
    assert.equal(dot().getAttribute('data-state'), 'colour', 'until git answers, the colour stays');
    await act(async () => held.release());
    held = undefined;
    await settle();
    assert.equal(dot(), undefined, 'committed: no dot');

    // The hour turns one line colour too, as on Desktop.
    await edit({ dirty: true, dirtyFiles: ['src/pages/about.astro'], changedLines: 1 });
    assert.equal(dot().getAttribute('data-state'), 'grey');
    await act(async () => mock.timers.tick(HOUR_MS));
    assert.equal(dot().getAttribute('data-state'), 'colour', 'an hour of one changed line: colour');

    assert.deepEqual(seen, ['none', 'grey', 'colour', 'none', 'grey', 'colour'], 'no state in between: nothing blinked');
  } finally {
    await act(async () => root.unmount());
    delete window.avb;
  }
});
