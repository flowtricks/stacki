// Goal: the Commit button and the Changes count under it agree on whether there is anything to commit. The count reads
// `git status` whenever the host says the tree moved, sooner than the panel's git info is read again; a button that
// followed the info alone said "Nothing to commit" over a Changes count of 4 (files written after the last info read).
//
// Method: the real Git panel (GitPanelControls) bundled with esbuild and mounted in jsdom over a stubbed IPC transport.
// Each case hands the panel a git info that disagrees with what `git status` answers, in both directions, and checks
// that the button's label, its disabled state and the Changes header all follow the status read. Waits are on the
// state read, never on a fixed pause.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath, sourceSpecifier } = require('../../helpers/sources');
const { waitFor } = require('../../helpers/waitFor.js');

const entry = (file) => ({ path: file, status: '?', staged: false, untracked: true, kind: 'file', label: file, state: 'untracked' });

test('the Commit button follows the same status read as the Changes count', async () => {
  const directory = repoPath('node_modules/.stacki-test/commit-button-changes');
  fs.mkdirSync(directory, { recursive: true });
  const outfile = path.join(directory, 'panel.cjs');
  await esbuild.build({
    stdin: {
      contents: `export {default as Controls} from ${sourceSpecifier('src/features/git/GitPanelControls.tsx')};`,
      resolveDir: repoPath('src'),
      loader: 'tsx',
    },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    inject: [repoPath('test/helpers/toastCaptureEntry.js')],
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
  });
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  for (const key of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'localStorage']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  window.matchMedia = () => ({ matches: true });
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { Controls } = require(outfile);
  const tree = { files: [] };
  window.avb = {
    gitCommit: async () => ({ ok: true, files: 1 }),
    gitStatus: async () => structuredClone(tree.files),
    gitLog: async () => ({ commits: [], atEnd: true }),
  };
  const root = createRoot(document.getElementById('root'));
  const render = (project, dirty) =>
    act(async () =>
      root.render(
        React.createElement(Controls, {
          key: project,
          info: { isRepo: true, branch: 'main', branches: ['main'], parked: [], head: 'a'.repeat(40), dirty, ahead: 0, trunk: 'main' },
          project: { path: project, name: project },
          busy: undefined,
          reminder: { state: { kind: 'quiet', dueAtMs: undefined }, nowMs: 0, dot: { kind: 'none' } },
          incoming: { kind: 'checking' },
          flushSave: async () => {},
          refresh: async () => {},
          showToast: () => {},
        }),
      ),
    );
  const commitButton = () => document.querySelector('.git-commit-action-row > button.primary');
  const changesCount = () => document.querySelector('.git-changes .history-section-count')?.textContent;
  const panel = async (until) =>
    waitFor({
      what: 'the panel after the status read',
      read: async () => {
        await act(async () => undefined);
        return { label: commitButton().textContent, disabled: commitButton().disabled, count: changesCount() };
      },
      until,
    });
  try {
    // The info was read on a clean tree; files written since (Astro's generated folder, say) are in the status read.
    tree.files = [entry('.astro/types.d.ts'), entry('.astro/content.d.ts'), entry('.astro/settings.json'), entry('.astro/data-store.json')];
    await render('/stale-clean', false);
    const seen = await panel((state) => state.count === '4');
    assert.equal(seen.label, 'Commit all changes', 'four changes listed means there is something to commit');
    assert.equal(seen.disabled, false);

    // The other way round: the info still says dirty, but the status read finds the tree clean.
    tree.files = [];
    await render('/stale-dirty', true);
    const clean = await panel((state) => state.label === 'Nothing to commit');
    assert.equal(clean.disabled, true);
    assert.equal(clean.count, undefined, 'and no Changes header claims otherwise');

    // Both agree: a dirty info and a listed file read as committable, with the count beside it.
    tree.files = [entry('src/pages/index.astro')];
    await render('/fresh', true);
    const fresh = await panel((state) => state.count === '1');
    assert.equal(fresh.label, 'Commit all changes');
    assert.equal(fresh.disabled, false);
  } finally {
    await act(async () => root.unmount());
  }
});
