// Goal: the real Assets panel draws both scopes: By folder (folders, breadcrumbs, one folder's files) and All assets
// (every file of every nested folder in one grid, each naming its folder, no folders or breadcrumbs), with search
// across folders, the Type and Folder sorts, the type filter, the "⋯" menu's fill-the-editor row, the toast when the
// grid is cut at its bound, the keys (Space selects, Enter shows a picture's folder), and no move from the flat grid.
// The scope and the filter are remembered per project across a remount.
// Methodology: bundle src/features/assets/AssetsPanel.tsx with esbuild, render it in jsdom with the preload API
// stubbed (a listing of nested folders, equal names in two folders, and a 5,001-file listing for the bound), and
// drive it with DOM events the way a person would: clicks on the segmented control, menu rows, keys on tiles and a
// drop carrying a dragged asset. Each check reads what is drawn, never the panel's internals.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test/asset-all-grid');

const entry = (rel, extra = {}) => {
  const segments = rel.split('/');
  return { rel, name: segments.at(-1), parent: segments.slice(0, -1).join('/'), root: segments[0], ...extra };
};
const directory = (rel) => entry(rel, { isDir: true, ...(rel.includes('/') ? {} : { isRoot: true }) });
const file = (rel, modifiedMs) => entry(rel, { isDir: false, size: 100, abs: `/p/${rel}`, modifiedMs });

const NESTED = [
  directory('public'),
  directory('public/images'),
  directory('public/images/team'),
  file('public/images/logo.svg', 5),
  file('public/images/team/ana.jpg', 4),
  file('public/brochure.pdf', 3),
  directory('src'),
  directory('src/assets'),
  directory('src/assets/images'),
  file('src/assets/images/logo.svg', 2),
  file('src/assets/images/hero.png', 6),
  file('src/assets/clip.mp4', 1),
];

async function mount() {
  fs.mkdirSync(buildDirectory, { recursive: true });
  const entryFile = path.join(buildDirectory, 'entry.jsx');
  fs.writeFileSync(
    entryFile,
    `export { default as AssetsPanel } from ${JSON.stringify(repoPath('src/features/assets/AssetsPanel.tsx'))};\n` +
      `export { ConfirmHost } from ${JSON.stringify(repoPath('src/ui/ConfirmDialog.tsx'))};\n`,
  );
  const bundle = path.join(buildDirectory, 'bundle.js');
  await esbuild.build({
    entryPoints: [entryFile],
    outfile: bundle,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  require('../../helpers/popupDom').installPopupDOM(dom.window);
  for (const key of ['window', 'document', 'navigator', 'Element', 'HTMLElement', 'HTMLInputElement', 'Node', 'MouseEvent', 'KeyboardEvent']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  global.localStorage = dom.window.localStorage;
  global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
  global.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.ResizeObserver = dom.window.ResizeObserver;
  const calls = { moves: [], uploads: [] };
  let listing = NESTED;
  dom.window.avb = {
    listAssets: async () => ({ entries: listing, missing: false }),
    onAssetsChanged: () => () => {},
    moveAsset: async (payload) => {
      calls.moves.push(payload);
      return { ok: true };
    },
    uploadAssets: async (payload) => {
      calls.uploads.push(payload);
      return { added: 1 };
    },
    pickUploadAssets: async (payload) => {
      calls.uploads.push(payload);
      return { added: 0 };
    },
    renameAsset: async () => ({ ok: true }),
    deleteAsset: async () => ({ ok: true }),
    assetThumb: async () => ({ dataUrl: undefined }),
    getFilePath: () => '/outside/new.png',
    mediaConnections: async () => ({ encryption: 'available', connections: [] }),
  };
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const { AssetsPanel, ConfirmHost } = require(bundle);
  // One task boundary inside act: the stubbed bridge answers in microtasks, so its results and their renders land
  // before the next task, with no duration to guess.
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const container = document.getElementById('root');
  const root = createRoot(container);
  const toasts = [];
  const render = async (props = {}) => {
    await act(async () => {
      root.render(
        React.createElement(
          React.Fragment,
          {},
          React.createElement(AssetsPanel, {
            key: props.key ?? 'panel',
            project: { path: props.projectPath ?? '/p' },
            showToast: (message, kind) => toasts.push({ message, kind }),
            onOpenFile: () => {},
            onRecordUndo: () => {},
            ...props,
          }),
          React.createElement(ConfirmHost),
        ),
      );
      await settle();
    });
  };
  const fire = async (element, event) => {
    assert.ok(element, `there is something to receive ${event.type}`);
    await act(async () => {
      element.dispatchEvent(event);
      await settle();
    });
  };
  const click = (element) => fire(element, new dom.window.MouseEvent('click', { bubbles: true }));
  const key = (element, name) => fire(element, new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true }));
  const tiles = () => [...container.querySelectorAll('.asset-tile')];
  const tileNames = () => tiles().map((tile) => tile.querySelector('.asset-name')?.textContent);
  const tilePaths = () => tiles().map((tile) => tile.querySelector('.asset-path')?.textContent ?? '');
  const scopeButton = (label) => [...container.querySelectorAll('.asset-scope button')].find((button) => button.getAttribute('aria-label') === label);
  const menuRows = () => [...document.querySelectorAll('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')];
  const menuRow = (label) => menuRows().find((row) => row.textContent.trim().startsWith(label));
  const setSearch = async (text) => {
    const input = container.querySelector('.panel-search input, input[type="search"], input[placeholder="Search assets"]');
    assert.ok(input, 'the search field is drawn');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, text);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      await settle();
    });
  };
  return {
    dom,
    container,
    calls,
    toasts,
    render,
    click,
    key,
    fire,
    tiles,
    tileNames,
    tilePaths,
    scopeButton,
    menuRows,
    menuRow,
    setSearch,
    setListing: (next) => {
      listing = next;
    },
    unmount: () => act(async () => root.unmount()),
  };
}

test('the Assets panel draws By folder and All assets, and remembers which', async () => {
  const ui = await mount();
  await ui.render();
  // By folder: the project opens on its image folder, with a trail, and shows that folder's files only.
  assert.ok(ui.scopeButton('By folder'), 'the toggle offers By folder');
  assert.ok(ui.scopeButton('All assets'), 'the toggle offers All assets');
  assert.equal(ui.scopeButton('By folder').getAttribute('aria-checked'), 'true');
  assert.ok(ui.container.querySelector('.asset-crumbs'), 'the folder view has its trail');
  assert.deepEqual([...ui.tileNames()].sort(), ['hero.png', 'logo.svg'], 'one folder’s files');
  await ui.click([...ui.container.querySelectorAll('.asset-crumbs .crumb')][0]);
  assert.ok(ui.container.querySelectorAll('.asset-folder').length > 0, 'the top of the trail lists folders');

  // All assets: every file of every nested folder, no folders, no trail, each tile naming its folder.
  await ui.click(ui.scopeButton('All assets'));
  assert.equal(ui.scopeButton('All assets').getAttribute('aria-checked'), 'true');
  assert.equal(ui.container.querySelector('.asset-crumbs') === null, true, 'no trail in the flat grid');
  assert.equal(ui.container.querySelectorAll('.asset-folder').length, 0, 'no folder rows in the flat grid');
  assert.deepEqual([...ui.tileNames()].sort(), ['ana.jpg', 'brochure.pdf', 'clip.mp4', 'hero.png', 'logo.svg', 'logo.svg']);
  const logos = ui.tiles().filter((tile) => tile.querySelector('.asset-name')?.textContent === 'logo.svg');
  assert.deepEqual(logos.map((tile) => tile.querySelector('.asset-path')?.getAttribute('data-tooltip')).sort(), [
    '/public/images/logo.svg · To move this file, switch to By folder',
    '/src/assets/images/logo.svg · To move this file, switch to By folder',
  ]);
  assert.equal(
    ui.tilePaths().every((label) => label.startsWith('/')),
    true,
    'every tile names its folder',
  );

  // Search reaches every folder, by name and by folder.
  await ui.setSearch('team');
  assert.deepEqual(ui.tileNames(), ['ana.jpg']);
  await ui.setSearch('logo');
  assert.equal(ui.tileNames().length, 2);
  await ui.setSearch('');

  // The sort menu offers Type and Folder here; Folder orders by the folder path.
  await ui.click(ui.container.querySelector('.asset-footer-sort'));
  assert.ok(ui.menuRow('Type'), 'the flat grid sorts by type');
  await ui.click(ui.menuRow('Folder'));
  assert.deepEqual(ui.tilePaths(), ['/public', '/public/images', '/public/images/team', '/src/assets', '/src/assets/images', '/src/assets/images']);

  // The type filter keeps one kind.
  await ui.click(ui.container.querySelector('.asset-footer-filter'));
  await ui.click(ui.menuRow('SVGs'));
  assert.deepEqual(ui.tileNames(), ['logo.svg', 'logo.svg']);
  assert.match(ui.container.querySelector('.asset-footer-filter').getAttribute('aria-label'), /Type: SVGs/);

  // Remembered per project: a fresh panel on the same project opens on the flat grid with its filter.
  await ui.render({ key: 'again' });
  assert.equal(ui.scopeButton('All assets').getAttribute('aria-checked'), 'true');
  assert.deepEqual(ui.tileNames(), ['logo.svg', 'logo.svg']);
  // Another project starts By folder.
  await ui.render({ key: 'other', projectPath: '/q' });
  assert.equal(ui.scopeButton('By folder').getAttribute('aria-checked'), 'true');
  // In the folder view the sort menu has no Folder row, and the remembered Folder sort reads as A to Z.
  await ui.click(ui.container.querySelector('.asset-footer-sort'));
  assert.equal(ui.menuRow('Folder'), undefined);
  await ui.unmount();
});

test('the flat grid never moves a dragged file, uploads where the panel last was, and its keys work', async () => {
  const ui = await mount();
  localStorage.clear();
  await ui.render({ projectPath: '/keys' });
  // The folder view opens on src/assets/images; switching keeps it as where an upload goes.
  assert.deepEqual(
    [...ui.container.querySelectorAll('.asset-crumbs .crumb')].map((crumb) => crumb.textContent),
    ['Assets', 'src', 'assets', 'images'],
  );
  await ui.click(ui.scopeButton('All assets'));
  const upload = ui.container.querySelector('button[aria-label="Upload assets"]');
  assert.equal(upload.getAttribute('data-tooltip'), 'Upload to /src/assets/images');
  const newFolder = ui.container.querySelector('button[aria-label="New folder"]');
  assert.equal(newFolder.disabled, true, 'no new folder without an open folder');
  assert.equal(newFolder.getAttribute('data-tooltip'), 'Switch to By folder to add a folder');

  // A dragged tile dropped on the flat grid does not move.
  const body = ui.container.querySelector('.asset-body');
  const drop = new ui.dom.window.Event('drop', { bubbles: true, cancelable: true });
  drop.dataTransfer = { types: ['avb/asset'], getData: (type) => (type === 'avb/asset' ? 'public/brochure.pdf' : ''), files: [] };
  await ui.fire(body, drop);
  assert.deepEqual(ui.calls.moves, [], 'nothing moved');

  // The context menu has Show in folder; Enter on a picture does the same.
  const hero = ui.tiles().find((tile) => tile.querySelector('.asset-name')?.textContent === 'hero.png');
  await ui.click(hero.querySelector('.asset-tile-menu'));
  assert.ok([...document.querySelectorAll('.more-menu-item')].some((row) => row.textContent.trim() === 'Show in folder'));
  await ui.key(hero, 'Escape');
  await ui.key(hero, 'Enter');
  assert.equal(ui.scopeButton('By folder').getAttribute('aria-checked'), 'true', 'Enter opened the folder view');
  assert.ok(ui.tileNames().includes('hero.png'), 'on the picture’s folder');

  // Space starts a selection with the focused file.
  const tile = ui.tiles().find((candidate) => candidate.querySelector('.asset-name')?.textContent === 'hero.png');
  await ui.key(tile, ' ');
  const checked = ui.container.querySelector('.asset-selectable.selected');
  assert.ok(checked, 'a tile is selected');
  assert.equal(checked.querySelector('.asset-name')?.textContent, 'hero.png');
  await ui.unmount();
});

test('the By folder / All assets switch is the compact icon pair in the search row, with names, state and arrow keys', async () => {
  const ui = await mount();
  localStorage.clear();
  await ui.render({ projectPath: '/switch' });
  const group = ui.container.querySelector('.asset-search-row [role="radiogroup"]');
  assert.ok(group, 'the switch sits in the search row, not on a row of its own');
  assert.ok(group.classList.contains('u-segmented') && group.classList.contains('is-hug'), 'the same segmented control the CMS list/table switch uses');
  assert.equal(group.getAttribute('aria-label'), 'Show assets');
  assert.equal(ui.container.querySelector('.asset-search-row input') !== null, true, 'the search box shares the row');
  const folders = ui.scopeButton('By folder');
  const all = ui.scopeButton('All assets');
  assert.equal(folders.textContent.trim(), '', 'icon only: the names are accessible names and tooltips');
  assert.ok(folders.querySelector('svg') && all.querySelector('svg'));
  assert.equal(folders.getAttribute('role'), 'radio');
  assert.equal(folders.getAttribute('aria-checked'), 'true');
  assert.equal(all.getAttribute('aria-checked'), 'false');
  assert.deepEqual([folders.tabIndex, all.tabIndex], [0, -1], 'one tab stop, on the chosen segment');
  // Arrow keys move the choice and the focus; they wrap at the ends.
  await ui.key(folders, 'ArrowRight');
  assert.equal(ui.scopeButton('All assets').getAttribute('aria-checked'), 'true');
  assert.equal(document.activeElement, ui.scopeButton('All assets'));
  await ui.key(ui.scopeButton('All assets'), 'ArrowRight');
  assert.equal(ui.scopeButton('By folder').getAttribute('aria-checked'), 'true', 'wraps to the first');
  await ui.key(ui.scopeButton('By folder'), 'End');
  assert.equal(ui.scopeButton('All assets').getAttribute('aria-checked'), 'true');
  await ui.unmount();
});

test('the expand icon fills the editor and returns, and the flat grid says when it is cut', async () => {
  const ui = await mount();
  localStorage.clear();
  const toggles = [];
  await ui.render({ projectPath: '/menu' });
  assert.equal(ui.container.querySelector('.asset-panel-expand') === null, true, 'no button where the host has no expand');
  assert.equal(ui.container.querySelector('.asset-panel-more') === null, true, 'no "⋯" menu: the expand control is not a menu row');
  await ui.render({ projectPath: '/menu', expansion: { expanded: false, onToggle: () => toggles.push('expand') } });
  const expand = ui.container.querySelector('.asset-panel-expand');
  assert.equal(expand.getAttribute('aria-label'), 'Expand to fill the editor');
  assert.equal(expand.getAttribute('data-tooltip'), 'Expand', 'the tip is the glyph’s one word');
  assert.equal(expand.getAttribute('aria-pressed'), 'false');
  assert.equal(ui.container.querySelector('.asset-panel-more') === null, true, 'no empty or single-item menu in the side panel');
  const upload = ui.container.querySelector('button[aria-label="Upload assets"]');
  assert.equal(upload.nextElementSibling, expand, 'the expand icon follows upload in header order');
  assert.equal(expand.tabIndex, 0, 'focusable in header order');
  const expandGlyph = expand.querySelector('svg')?.dataset.centralIcon;
  assert.equal(expandGlyph, 'expand', 'the Central expand glyph');
  await ui.click(expand);
  assert.deepEqual(toggles, ['expand']);
  await ui.render({ projectPath: '/menu', expansion: { expanded: true, onToggle: () => toggles.push('return') } });
  assert.ok(ui.container.querySelector('.asset-panel-expanded'), 'the panel knows it fills the editor');
  const back = ui.container.querySelector('.asset-panel-expand');
  assert.equal(back.getAttribute('aria-label'), 'Return to the side panel');
  assert.equal(back.getAttribute('data-tooltip'), 'Collapse');
  assert.equal(back.getAttribute('aria-pressed'), 'true');
  assert.equal(back.querySelector('svg')?.dataset.centralIcon, 'collapse', 'the Central collapse glyph, the expand glyph’s inward pair');
  assert.equal(ui.container.querySelector('.asset-panel-more') === null, true, 'no menu in the expanded header either');
  assert.equal(document.querySelector('[role="menu"]') === null, true);
  await ui.click(back);
  assert.deepEqual(toggles, ['expand', 'return']);

  // 5,001 files: the grid lists 5,000 and a toast (never a paragraph) says so, once.
  const many = [directory('public'), ...Array.from({ length: 5001 }, (_, index) => file(`public/many/f${index}.png`, index))];
  ui.setListing(many);
  await ui.render({ key: 'many', projectPath: '/many' });
  await ui.click(ui.scopeButton('All assets'));
  const notices = ui.toasts.filter((toast) => toast.message.startsWith('Showing the first'));
  assert.deepEqual(notices, [{ message: 'Showing the first 5,000 of 5,001 assets', kind: 'success' }]);
  assert.equal(ui.tiles().length < 200, true, 'only the rows on screen are drawn');
  assert.equal(ui.tiles()[0].getAttribute('aria-setsize'), '5000');
  await ui.unmount();
});
