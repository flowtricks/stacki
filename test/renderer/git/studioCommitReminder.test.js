// Goal: in Studio the reminder to commit runs for the whole editor, as on Desktop: its clock keeps going and the rail's
// Git tab carries its dot while the Git panel is closed, the panel's line and the dot come from that one clock, git status
// is read again after an edit with the panel closed, and a role without the Git panel never reads git status (Studio's
// server refuses it), shows no dot, and switching to that role does not remount the editor beneath the provider.
// Methodology: the real StudioGitProvider, useStudioGit, GitPanel and the shared rail dot are bundled from Studio's
// source, its `vendor/stacki/` imports resolved to this repository (what Studio's assembly copies), and mounted in jsdom
// under node:test's mocked clock, so an hour passes in a tick. Git answers through a fake preload bridge that counts the
// status reads; the role comes from Studio's own role store, with an admin's "View as" for the role change. The rail's
// own source is held to drawing the dot on the Git tab only while that panel is closed, since the rail needs a browser.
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
    assert.equal(dot(), undefined, 'not due yet: no dot');

    // An edit with the panel closed reads git status again, as the open panel did.
    const before = statusReads;
    await act(async () => window.dispatchEvent(new window.Event('studio:source-updated')));
    await settle();
    assert.ok(statusReads > before, 'an edit refreshes git status for the reminder');

    // An hour later, still closed: the Git tab carries the dot, saying why.
    await pass(HOUR_MS);
    assert.equal(dot(), 'Uncommitted changes for 1 hour', 'the clock ran with the panel closed');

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
