// Goal: the Git panel is opened from the title bar, right after the address bar, and no longer from the rail: the button
// toggles the panel, is lit while it shows, names its chord, is absent for a role without the panel, and leaves the
// interactive preview (which covers the panels) instead of opening a panel underneath it. An arrangement of the rail
// stored while Git was one of its buttons still reads, without the button and with every other one in its place.
// Method: the real DesktopGitButton and TitleBar bundled with esbuild and rendered in jsdom over stubs of the shell's
// view; the order through the rail's own pure model.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath, sourceSpecifier } = require('../../helpers/sources');

const directory = repoPath('node_modules/.stacki-test/git-button');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'gitButton.cjs');
esbuild.buildSync({
  stdin: {
    contents: [
      `export { DesktopGitButton } from ${sourceSpecifier('src/app/shell/DesktopGitButton.tsx')};`,
      `export { DesktopGitContext } from ${sourceSpecifier('src/app/shell/DesktopGitPull.tsx')};`,
      `export { TitleBar } from ${sourceSpecifier('src/app/shell/AppShell.tsx')};`,
      `export { DEFAULT_RAIL_ORDER } from ${sourceSpecifier('src/app/railDefaults.ts')};`,
      `export { parseStoredRailOrder, resolveRailOrder } from ${sourceSpecifier('src/app/railOrder.ts')};`,
    ].join('\n'),
    resolveDir: repoPath('src'),
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
  loader: { '.css': 'empty', '.svg': 'text', '.png': 'empty', '.woff2': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');
const shell = require(output);

const QUIET = { dot: { kind: 'none' }, state: { kind: 'quiet' } };
const gitOf = (access) => ({ session: { host: { reminder: QUIET } }, incoming: { kind: 'idle' }, access, shortcut: 'Alt+Shift+G' });
const button = () => document.querySelector('.titlebar-git') ?? undefined;

async function mounted(view, access, run) {
  const app = { leftTab: undefined, inPreview: false, exits: 0, ...view };
  app.setLeftTab = (next) => {
    app.leftTab = typeof next === 'function' ? next(app.leftTab) : next;
  };
  app.exitPreview = () => {
    app.exits += 1;
    app.inPreview = false;
  };
  const root = createRoot(document.getElementById('root'));
  const draw = () =>
    act(async () =>
      root.render(
        React.createElement(shell.DesktopGitContext.Provider, { value: gitOf(access) }, React.createElement(shell.DesktopGitButton, { app: { ...app } })),
      ),
    );
  const press = async () => {
    await act(async () => button().click());
    await draw();
  };
  try {
    await draw();
    await run({ app, press });
  } finally {
    await act(async () => root.unmount());
  }
}

test('the button opens the Git panel, is lit while it shows, and closes it again', async () => {
  await mounted({ leftTab: 'navigator' }, 'allowed', async ({ app, press }) => {
    assert.equal(button().textContent, 'Git');
    assert.match(button().getAttribute('aria-label'), /^Git \((⌥|Alt\+)G\)$/);
    assert.equal(button().getAttribute('aria-pressed'), 'false');
    await press();
    assert.equal(app.leftTab, 'history');
    assert.equal(button().getAttribute('aria-pressed'), 'true');
    assert.ok(button().classList.contains('on'));
    await press();
    assert.equal(app.leftTab, undefined);
    assert.equal(button().getAttribute('aria-pressed'), 'false');
  });
});

test('pressed during the interactive preview, it leaves the preview and shows the panel', async () => {
  await mounted({ leftTab: 'history', inPreview: true }, 'allowed', async ({ app, press }) => {
    assert.equal(button().getAttribute('aria-pressed'), 'false', 'a panel under the preview is not showing');
    await press();
    assert.equal(app.exits, 1);
    assert.equal(app.leftTab, 'history', 'the panel is open, not toggled shut');
    assert.equal(button().getAttribute('aria-pressed'), 'true');
  });
});

test('a role without the Git panel has no button', async () => {
  await mounted({}, 'denied', async () => assert.equal(button(), undefined));
});

test('in the title bar the button comes right after the address bar, before the other actions', () => {
  const app = {
    project: { path: '/project', name: 'site' },
    propertySave: { phase: 'idle' },
    defaultsCanvas: { state: { kind: 'idle' } },
    editStack: [],
    scan: { pages: [] },
    devStatus: 'off',
    dynamicPaths: [],
    inPreview: false,
    termOpen: false,
  };
  const html = renderToStaticMarkup(
    React.createElement(shell.DesktopGitContext.Provider, { value: gitOf('allowed') }, React.createElement(shell.TitleBar, { app })),
  );
  const bar = new JSDOM(html).window.document;
  const git = bar.querySelector('.titlebar-git');
  assert.ok(git.previousElementSibling.classList.contains('url-group'), 'the address bar is right before it');
  assert.ok(git.nextElementSibling.classList.contains('spacer'), 'the rest of the bar is set apart');
  assert.equal(bar.querySelector('.titlebar-actions .titlebar-git') ?? undefined, undefined);
});

test('an order stored while Git was on the rail reads without it, every other button where it was', () => {
  const { top } = shell.DEFAULT_RAIL_ORDER;
  assert.ok(!top.includes('history'));
  const stored = { version: 2, top: ['history', 'code', ...top.filter((id) => id !== 'code')], bottom: shell.DEFAULT_RAIL_ORDER.bottom, settings: [] };
  const order = shell.resolveRailOrder(shell.DEFAULT_RAIL_ORDER, shell.parseStoredRailOrder(JSON.stringify(stored)));
  assert.deepEqual(order.top, ['code', ...top.filter((id) => id !== 'code')]);
  assert.deepEqual(order.settings, shell.DEFAULT_RAIL_ORDER.settings);
});
