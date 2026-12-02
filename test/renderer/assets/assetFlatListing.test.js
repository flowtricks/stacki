// Goal: the Assets panel's All assets grid lists every asset once, from every nested folder, within its bound, and
// what its type filter, search and sorts leave of it is exact; and the per-project memory of the scope, the filter
// and whether the panel fills the editor restores, stays apart between projects, and survives bad storage.
// Methodology: run the real modules (src/features/assets/assetFlatListing.ts, assetKinds.ts, assetOrder.ts,
// assetScopePreferences.ts and src/lib/panelExpansion.ts) through the app's bundler and check them on hand-made
// listings: nested folders, equal names in different folders, a path listed twice, dot-folders and node_modules
// (which the walk never lists, so a listing holding one is a walk gone wrong), bad paths, a listing past the bound,
// and every kind of file. Storage is an in-memory stand-in, including one that throws.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const flat = load('src/features/assets/assetFlatListing.ts');
const kinds = load('src/features/assets/assetKinds.ts');
const order = load('src/features/assets/assetOrder.ts');
const scopes = load('src/features/assets/assetScopePreferences.ts');
const expansion = load('src/lib/panelExpansion.ts');

const root = (rel) => ({ rel, name: rel, parent: '', isDir: true, root: rel, isRoot: true });
const folder = (rel) => ({ rel, name: rel.split('/').at(-1), parent: rel.split('/').slice(0, -1).join('/'), isDir: true, root: rel.split('/')[0] });
const file = (rel, extra = {}) => ({
  rel,
  name: rel.split('/').at(-1),
  parent: rel.split('/').slice(0, -1).join('/'),
  isDir: false,
  size: 10,
  abs: `/p/${rel}`,
  root: rel.split('/')[0],
  ...extra,
});
const everything = () => true;
const rels = (files) => files.map((entry) => entry.rel);

const LISTING = [
  root('public'),
  folder('public/images'),
  folder('public/images/team'),
  file('public/images/logo.svg'),
  file('public/images/team/ana.jpg'),
  file('public/brochure.pdf'),
  root('src'),
  folder('src/assets'),
  folder('src/assets/images'),
  file('src/assets/images/logo.svg'),
  file('src/assets/hero.mp4'),
  file('src/assets/fonts/inter.woff2'),
];

test('every file of every nested folder is listed once, folders are not', () => {
  const result = flat.buildFlatAssets(LISTING, { accepts: everything, countMax: flat.FLAT_ASSET_COUNT_MAX });
  assert.deepEqual(rels(result.files), [
    'public/images/logo.svg',
    'public/images/team/ana.jpg',
    'public/brochure.pdf',
    'src/assets/images/logo.svg',
    'src/assets/hero.mp4',
    'src/assets/fonts/inter.woff2',
  ]);
  assert.equal(result.totalCount, 6);
  assert.equal(result.truncated, false);
  assert.equal(result.haystacks.length, result.files.length, 'every file has its search text');
});

test('equal names in different folders are both kept, told apart by their paths', () => {
  const result = flat.buildFlatAssets(LISTING, { accepts: everything, countMax: 100 });
  const logos = result.files.filter((entry) => entry.name === 'logo.svg');
  assert.deepEqual(rels(logos), ['public/images/logo.svg', 'src/assets/images/logo.svg']);
  assert.notEqual(logos[0].parent, logos[1].parent);
});

test('a path listed twice, a dot-folder, node_modules and bad paths are dropped', () => {
  const listing = [
    file('public/a.png'),
    file('public/a.png'),
    file('public/.cache/b.png'),
    file('public/node_modules/pkg/c.png'),
    file('public/.hidden.png'),
    file('/public/abs.png'),
    file('public//double.png'),
    file('public/../escape.png'),
    file('public\\windows.png'),
    file(''),
    file(`public/${'deep/'.repeat(130)}d.png`),
    file('public/kept.png'),
  ];
  const result = flat.buildFlatAssets(listing, { accepts: everything, countMax: 100 });
  assert.deepEqual(rels(result.files), ['public/a.png', 'public/kept.png']);
  for (const bad of ['', '/a', 'a//b', 'a/./b', 'a/../b', 'a/.git/b', 'a/node_modules/b', 'a\\b']) {
    assert.equal(flat.listablePath(bad), false, bad);
  }
  assert.equal(flat.listablePath('public/images/team/ana.jpg'), true);
});

test('past the bound, the first files in listing order are kept and the cut is reported', () => {
  const listing = Array.from({ length: 30 }, (_, index) => file(`public/f${String(index).padStart(2, '0')}.png`));
  const result = flat.buildFlatAssets(listing, { accepts: everything, countMax: 25 });
  assert.equal(result.files.length, 25);
  assert.equal(result.totalCount, 30);
  assert.equal(result.truncated, true);
  assert.equal(result.files[0].rel, 'public/f00.png');
  assert.equal(result.files[24].rel, 'public/f24.png');
  assert.equal(flat.FLAT_ASSET_COUNT_MAX, 5000);
  const exact = flat.buildFlatAssets(listing, { accepts: everything, countMax: 30 });
  assert.equal(exact.truncated, false, 'exactly the bound is not a cut');
});

test('the bound and the acceptance are checked', () => {
  assert.throws(() => flat.buildFlatAssets(LISTING, { accepts: everything, countMax: 0 }), /at least one file/);
  assert.throws(() => flat.buildFlatAssets(LISTING, { accepts: everything, countMax: 1.5 }), /whole number/);
  const images = flat.buildFlatAssets(LISTING, { accepts: (entry) => entry.name.endsWith('.jpg'), countMax: 10 });
  assert.deepEqual(rels(images.files), ['public/images/team/ana.jpg']);
  assert.equal(images.totalCount, 1, 'a refused file is not counted');
});

test('the type filter and the search narrow the flat list by kind, name and folder', () => {
  const result = flat.buildFlatAssets(LISTING, { accepts: everything, countMax: 100 });
  assert.equal(flat.filterFlatAssets(result, { kind: 'all', query: '' }), result.files, 'no filter is the list itself');
  assert.deepEqual(rels(flat.filterFlatAssets(result, { kind: 'vector', query: '' })), ['public/images/logo.svg', 'src/assets/images/logo.svg']);
  assert.deepEqual(rels(flat.filterFlatAssets(result, { kind: 'all', query: 'team' })), ['public/images/team/ana.jpg'], 'a folder name finds its files');
  assert.deepEqual(rels(flat.filterFlatAssets(result, { kind: 'vector', query: 'src logo' })), ['src/assets/images/logo.svg']);
  assert.deepEqual(rels(flat.filterFlatAssets(result, { kind: 'document', query: 'BROCHURE' })), ['public/brochure.pdf'], 'case is ignored');
  assert.deepEqual(flat.filterFlatAssets(result, { kind: 'audio', query: '' }), []);
  assert.deepEqual(flat.filterFlatAssets(flat.EMPTY_FLAT_ASSETS, { kind: 'all', query: 'x' }), []);
});

test('each file name has one kind, an SVG before the other images', () => {
  const cases = {
    'a.svg': 'vector',
    'a.PNG': 'image',
    'a.webp': 'image',
    'a.mp4': 'video',
    'a.mp3': 'audio',
    'a.woff2': 'font',
    'a.otf': 'font',
    'a.pdf': 'document',
    'a.json': 'document',
    'a.zip': 'other',
    noextension: 'other',
  };
  for (const [name, kind] of Object.entries(cases)) {
    assert.equal(kinds.assetFileKind(name), kind, name);
  }
  assert.deepEqual(kinds.ASSET_KIND_FILTERS, ['all', 'image', 'vector', 'video', 'audio', 'font', 'document', 'other']);
  for (const bad of ['All', '', undefined, 3, 'svg']) {
    assert.equal(kinds.isAssetKindFilter(bad), false);
  }
});

test('the Type sort groups by kind then extension, the Folder sort by folder then name', () => {
  const files = [file('public/z/b.mp4'), file('public/a/c.svg'), file('public/a/b.jpg'), file('public/z/a.png'), file('public/a/a.zip')];
  assert.deepEqual(rels(order.sortAssets(files, 'type')), ['public/a/b.jpg', 'public/z/a.png', 'public/a/c.svg', 'public/z/b.mp4', 'public/a/a.zip']);
  assert.deepEqual(rels(order.sortAssets(files, 'folder')), ['public/a/a.zip', 'public/a/b.jpg', 'public/a/c.svg', 'public/z/a.png', 'public/z/b.mp4']);
  const twins = [file('src/assets/logo.svg'), file('public/logo.svg')];
  assert.deepEqual(rels(order.sortAssets(twins, 'nameAscending')), ['public/logo.svg', 'src/assets/logo.svg'], 'equal names fall to the path');
  assert.equal(order.effectiveSort('folder', 'folders'), 'nameAscending', 'the folder view reads Folder as A to Z');
  assert.equal(order.effectiveSort('folder', 'all'), 'folder');
  assert.equal(order.FOLDER_VIEW_SORTS.includes('folder'), false);
  assert.equal(order.FOLDER_VIEW_SORTS.length, order.ASSET_SORTS.length - 1);
});

function memoryStorage() {
  const values = new Map();
  return {
    values,
    getItem: (key) => (values.has(key) ? values.get(key) : JSON.parse('null')),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

test('the scope and the filter are remembered per project and fall back on anything malformed', () => {
  const storage = memoryStorage();
  assert.deepEqual(scopes.loadAssetScopeChoice('/one', storage), { scope: 'folders', kind: 'all' });
  scopes.saveAssetScopeChoice('/one', { scope: 'all', kind: 'vector' }, storage);
  scopes.saveAssetScopeChoice('/two', { scope: 'folders', kind: 'all' }, storage);
  assert.deepEqual(scopes.loadAssetScopeChoice('/one', storage), { scope: 'all', kind: 'vector' });
  assert.deepEqual(scopes.loadAssetScopeChoice('/two', storage), { scope: 'folders', kind: 'all' });
  storage.setItem(scopes.ASSET_SCOPES_KEY, JSON.stringify([['/one', { scope: 'all', kind: 'holograms' }]]));
  assert.deepEqual(scopes.loadAssetScopeChoice('/one', storage), { scope: 'all', kind: 'all' }, 'an unknown filter keeps the scope');
  for (const raw of ['not json', '{}', JSON.stringify([['/one', { scope: 'everything' }]]), JSON.stringify([['/one', 'all']])]) {
    storage.setItem(scopes.ASSET_SCOPES_KEY, raw);
    assert.deepEqual(scopes.loadAssetScopeChoice('/one', storage), scopes.ASSET_SCOPE_CHOICE_DEFAULT, raw);
  }
  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.deepEqual(scopes.loadAssetScopeChoice('/one', throwing), scopes.ASSET_SCOPE_CHOICE_DEFAULT);
  assert.doesNotThrow(() => scopes.saveAssetScopeChoice('/one', { scope: 'all', kind: 'all' }, throwing));
});

test('the remembered scopes are bounded by project count', () => {
  const storage = memoryStorage();
  for (let index = 0; index < scopes.ASSET_SCOPE_PROJECTS_MAX + 10; index++) {
    scopes.saveAssetScopeChoice(`/p${index}`, { scope: 'all', kind: 'all' }, storage);
  }
  assert.equal(JSON.parse(storage.values.get(scopes.ASSET_SCOPES_KEY)).length, scopes.ASSET_SCOPE_PROJECTS_MAX);
  assert.deepEqual(scopes.loadAssetScopeChoice('/p0', storage), scopes.ASSET_SCOPE_CHOICE_DEFAULT, 'the oldest project is forgotten');
});

test('whether a panel fills the editor is remembered per project, and returning forgets it', () => {
  const storage = memoryStorage();
  expansion.resetPanelExpansionMemory();
  assert.equal(expansion.readPanelExpanded('assets', '/one', storage), false);
  expansion.setPanelExpanded('assets', '/one', { expanded: true }, storage);
  assert.equal(expansion.readPanelExpanded('assets', '/one', storage), true);
  assert.equal(expansion.readPanelExpanded('assets', '/two', storage), false, 'another project is apart');
  // A fresh window reads storage again.
  expansion.resetPanelExpansionMemory();
  assert.equal(expansion.readPanelExpanded('assets', '/one', storage), true);
  expansion.setPanelExpanded('assets', '/one', { expanded: false }, storage);
  expansion.resetPanelExpansionMemory();
  assert.equal(expansion.readPanelExpanded('assets', '/one', storage), false);
  assert.deepEqual(JSON.parse(storage.values.get('stacki.panelExpansion.assets')), [], 'the side panel is the default, so nothing is stored for it');
  for (const raw of ['nope', JSON.stringify([['/one', 'yes']]), JSON.stringify([['/one', 1]])]) {
    storage.setItem('stacki.panelExpansion.assets', raw);
    expansion.resetPanelExpansionMemory();
    assert.equal(expansion.readPanelExpanded('assets', '/one', storage), false, raw);
  }
  assert.throws(() => expansion.readPanelExpanded('assets', '', storage), /belongs to a project/);
});

test('Escape leaves an expanded panel only when nothing nearer used it', () => {
  // Node has no DOM; a target that is not an element is the window's own key.
  globalThis.HTMLElement ??= class {};
  assert.equal(expansion.shouldEscapeExpanded({ key: 'Escape', defaultPrevented: false, target: undefined }), true);
  assert.equal(expansion.shouldEscapeExpanded({ key: 'Escape', defaultPrevented: true, target: undefined }), false);
  assert.equal(expansion.shouldEscapeExpanded({ key: 'Enter', defaultPrevented: false, target: undefined }), false);
});
