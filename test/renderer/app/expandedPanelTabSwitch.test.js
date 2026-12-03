// Goal: a side panel that fills the editor (src/lib/panelExpansion.ts) covers the editor only while it is the open
// panel. Expanded Assets, then the CMS rail tab: the editor shows the CMS, not Assets. The reverse (CMS, then Assets
// that was left expanded) shows Assets over the editor again, and the remembered expansion survives a fresh window.
//
// Method: bundle the real src/app/shell/DesktopAssets.tsx with esbuild, with the Assets panel itself swapped for a
// stand-in (stubbed by the file it resolves to) that draws its place and its expand toggle, and mount it in jsdom inside
// a small shell (Shell below) wired the way AppShell.tsx wires the left panel, the Assets cover and the rail: one
// `leftTab` state, the rail's Assets press through useAssetsRail, a CMS list in the left panel and a CMS collection
// cover in the editor while the CMS tab is open. Every check reads what is drawn: which panel is in the left panel
// and which one covers the editor. A last check pins AppShell.tsx to the same wiring, so the shell under test and the
// real one cannot drift apart.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test/expanded-panel-tab-switch');
const PROJECT = '/projects/site';

// The Assets panel's stand-in: its place (side or editor) and its expand toggle, nothing else.
const ASSETS_STAND_IN = `
import { jsx } from 'react/jsx-runtime';
export default function AssetsPanel(props) {
  const expanded = props.expansion?.expanded === true;
  return jsx('div', {
    'data-assets': expanded ? 'editor' : 'side',
    children: jsx('button', { className: 'assets-expand', onClick: () => props.expansion?.onToggle(), children: 'toggle' }),
  });
}
`;

async function bundle() {
  fs.mkdirSync(buildDirectory, { recursive: true });
  const entryFile = path.join(buildDirectory, 'entry.jsx');
  fs.writeFileSync(
    entryFile,
    `export * from ${JSON.stringify(repoPath('src/app/shell/DesktopAssets.tsx'))};\n` +
      `export { resetPanelExpansionMemory, setPanelExpanded } from ${JSON.stringify(repoPath('src/lib/panelExpansion.ts'))};\n`,
  );
  const standIn = repoPath('src/features/assets/AssetsPanel.tsx');
  const output = path.join(buildDirectory, 'bundle.js');
  await esbuild.build({
    entryPoints: [entryFile],
    outfile: output,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
    plugins: [
      {
        name: 'assets-panel-stand-in',
        setup(build) {
          build.onLoad({ filter: /AssetsPanel\.tsx$/ }, (args) => (args.path === standIn ? { contents: ASSETS_STAND_IN, loader: 'jsx' } : undefined));
        },
      },
    ],
  });
  return output;
}

async function mount() {
  const output = await bundle();
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  for (const key of ['window', 'document', 'navigator', 'Element', 'HTMLElement', 'Node', 'MouseEvent', 'KeyboardEvent']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  global.localStorage = dom.window.localStorage;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const shellModule = require(output);
  const create = React.createElement;
  const controls = {};

  // AppShell.tsx's wiring of the left panel, the Assets cover and the rail, at the size this test needs.
  function Shell() {
    const [leftTab, setLeftTab] = React.useState('assets');
    const app = {
      project: { path: PROJECT },
      showToast: () => undefined,
      onOpenAssetFile: () => undefined,
      assetPick: undefined,
      endAssetPick: () => undefined,
      pushCommand: () => undefined,
      leftTab,
      setLeftTab,
    };
    const assetsRail = shellModule.useAssetsRail(app);
    const filling = shellModule.useFillingPanel(app, leftTab);
    controls.rail = (id) => {
      if (!assetsRail.select(id)) {
        setLeftTab((tab) => (tab === id ? undefined : id));
      }
    };
    controls.open = (id) => setLeftTab(id);
    const side =
      leftTab !== undefined && filling === undefined
        ? create(
            'aside',
            { 'data-left-panel': leftTab },
            leftTab === 'assets' ? create(shellModule.AssetsTab, { app }) : create('div', { 'data-cms-list': '' }),
          )
        : undefined;
    return create(
      'div',
      {},
      side,
      create(
        'main',
        { 'data-editor': '' },
        leftTab === 'cms' ? create('div', { 'data-cms-cover': '' }) : undefined,
        create(shellModule.AssetsCover, { app, filling }),
      ),
    );
  }

  const container = document.getElementById('root');
  let root = createRoot(container);
  const run = async (step) => {
    await act(async () => {
      step();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };
  await run(() => root.render(create(Shell)));
  const read = () => ({
    left: container.querySelector('[data-left-panel]')?.getAttribute('data-left-panel'),
    leftAssets: container.querySelector('[data-left-panel] [data-assets]')?.getAttribute('data-assets'),
    editorAssets: container.querySelector('[data-editor] [data-assets]')?.getAttribute('data-assets'),
    editorCms: container.querySelector('[data-editor] [data-cms-cover]') !== null,
  });
  return {
    read,
    rail: (id) => run(() => controls.rail(id)),
    open: (id) => run(() => controls.open(id)),
    toggle: () => run(() => container.querySelector('.assets-expand')?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))),
    // A fresh window: the in-memory copy is gone, storage is kept, and the shell mounts again on Assets.
    reopen: async () => {
      await run(() => root.unmount());
      shellModule.resetPanelExpansionMemory();
      root = createRoot(container);
      await run(() => root.render(create(Shell)));
    },
    clear: async () => {
      await run(() => root.unmount());
      localStorage.clear();
      shellModule.resetPanelExpansionMemory();
      root = createRoot(container);
      await run(() => root.render(create(Shell)));
    },
  };
}

test('expanded Assets gives the editor to the CMS tab, and comes back expanded when Assets is opened again', async () => {
  const shell = await mount();
  await shell.clear();
  assert.deepEqual(shell.read(), { left: 'assets', leftAssets: 'side', editorAssets: undefined, editorCms: false }, 'Assets opens in the side panel');

  await shell.toggle();
  assert.deepEqual(shell.read(), { left: undefined, leftAssets: undefined, editorAssets: 'editor', editorCms: false }, 'expanded, Assets fills the editor');

  // The bug: the CMS list opened, and the expanded Assets stayed over the editor, covering the CMS.
  await shell.rail('cms');
  assert.deepEqual(shell.read(), { left: 'cms', leftAssets: undefined, editorAssets: undefined, editorCms: true }, 'the CMS tab shows the CMS, not Assets');

  // The reverse: back to Assets, which was left expanded, so it fills the editor again and the CMS cover is gone.
  await shell.rail('assets');
  assert.deepEqual(shell.read(), { left: undefined, leftAssets: undefined, editorAssets: 'editor', editorCms: false }, 'Assets returns expanded');

  // The rail's Assets press while it fills the editor returns it to the side panel.
  await shell.rail('assets');
  assert.deepEqual(shell.read(), { left: 'assets', leftAssets: 'side', editorAssets: undefined, editorCms: false }, 'the rail press docks Assets');
});

test('every way to another panel hides the expanded Assets: a direct open (a link, a shortcut, a collection opened elsewhere) and closing the panel', async () => {
  const shell = await mount();
  await shell.clear();
  await shell.toggle();
  assert.equal(shell.read().editorAssets, 'editor');

  for (const tab of ['cms', 'variables', 'navigator', 'files']) {
    await shell.open('assets');
    assert.equal(shell.read().editorAssets, 'editor', `Assets fills the editor before ${tab} opens`);
    await shell.open(tab);
    const now = shell.read();
    assert.equal(now.editorAssets, undefined, `${tab}: Assets no longer covers the editor`);
    assert.equal(now.left, tab, `${tab}: the left panel shows ${tab}`);
    assert.equal(now.editorCms, tab === 'cms', `${tab}: the CMS cover shows only for the CMS`);
  }

  // Closing the left panel (the same rail press on the open tab) leaves the editor to the canvas.
  await shell.rail('files');
  assert.deepEqual(shell.read(), { left: undefined, leftAssets: undefined, editorAssets: undefined, editorCms: false }, 'nothing covers the editor');
});

test('the expansion is remembered per project, and a fresh window opening on Assets shows it expanded', async () => {
  const shell = await mount();
  await shell.clear();
  await shell.toggle();
  await shell.rail('cms');
  await shell.reopen();
  assert.deepEqual(shell.read(), { left: undefined, leftAssets: undefined, editorAssets: 'editor', editorCms: false }, 'reopened on Assets, expanded');

  // Docked again, the next window opens Assets in the side panel.
  await shell.toggle();
  await shell.reopen();
  assert.deepEqual(shell.read(), { left: 'assets', leftAssets: 'side', editorAssets: undefined, editorCms: false }, 'reopened docked');
});

test('AppShell wires the left panel, the Assets cover and the rail as the shell above does', () => {
  const source = fs.readFileSync(repoPath('src/app/shell/AppShell.tsx'), 'utf8');
  assert.match(source, /const filling = useFillingPanel\(app, leftTab\);/, 'one reading of which panel fills the editor');
  assert.match(source, /\{leftTab && filling === undefined && <LeftPanel app=\{app\} tab=\{leftTab\} \/>\}/, 'the left panel steps aside for it');
  assert.match(source, /<AssetsCover app=\{app\} filling=\{filling\} \/>/, 'the cover reads the same answer');
  assert.match(source, /if \(!assetsRail\.select\(id\)\) \{\s*app\.setLeftTab\(\(tab\) => \(tab === id \? undefined : id\)\);/, 'the rail asks Assets first');
});
