// Goal: the Variables panel's tree view (src/features/variables/variableTree.ts) is only a different drawing of the
// files the list shows: every listed file appears exactly once, broken ones included; only folders that lead to a
// file exist; the folders every file shares are left out; subfolders come before files; folder counts add up; the
// switch is offered only when the files span folders; the folders open at the start follow the content's own size;
// and the per-project memory of the choice (variableViewPreference.ts) restores, stays apart and survives bad storage.
// Methodology: run the real modules through the app's bundler and check them on hand-made file lists shaped like the
// panel's (`rel`, `name`, `count`, `groups`, `error`), from empty to tens of thousands of files.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const tree = load('src/features/variables/variableTree.ts');
const views = load('src/features/variables/variableViewPreference.ts');

const file = (rel, count = 1, extra = {}) => ({ rel, name: rel.split('/').at(-1), count, groups: [], ...extra });
const allOpen = () => true;
const noneOpen = () => false;
const describe = (rows) => rows.map((row) => `${'  '.repeat(row.depth)}${row.kind === 'folder' ? `${row.folder.name}/ ${row.folder.count}` : row.file.name}`);
const memoryStorage = () => {
  const items = new Map();
  return { getItem: (key) => items.get(key), setItem: (key, value) => items.set(key, String(value)) };
};

test('a tree applies only when the files span folders', () => {
  assert.equal(tree.variableTreeApplies([]), false, 'no files');
  assert.equal(tree.variableTreeApplies([file('src/styles/a.css')]), false, 'one file');
  assert.equal(tree.variableTreeApplies([file('src/styles/a.css'), file('src/styles/b.css')]), false, 'all in one folder');
  assert.equal(tree.variableTreeApplies([file('a.css'), file('b.css')]), false, 'all at the project root');
  assert.equal(tree.variableTreeApplies([file('src/styles/a.css'), file('src/styles/mask/b.css')]), true, 'one in a subfolder');
  assert.equal(tree.variableTreeApplies([file('styles/a.css'), file('components/b.css')]), true, 'sibling folders');
  assert.equal(tree.variableTreeApplies([file('global.css'), file('src/b.css')]), true, 'root and a folder');
});

test('empty input builds an empty root', () => {
  const root = tree.buildVariableTree([]);
  assert.equal(root.count, 0);
  assert.deepEqual(root.folders, []);
  assert.deepEqual(root.files, []);
  assert.deepEqual(tree.variableTreeRows(root, allOpen), []);
});

test('a single folder of files is its files, with no wrapper rows', () => {
  const root = tree.buildVariableTree([file('src/styles/a.css', 2), file('src/styles/b.css', 3)]);
  assert.equal(root.path, 'src/styles');
  assert.deepEqual(describe(tree.variableTreeRows(root, allOpen)), ['a.css', 'b.css']);
  assert.equal(root.count, 5);
});

test('shared leading folders are left out, nested ones are kept, and subfolders come before files', () => {
  const files = [
    file('src/styles/global.css', 4),
    file('src/styles/mask/mask.css', 2),
    file('src/styles/animations/fade.css', 1),
    file('src/styles/animations/slide.css', 3),
    file('src/styles/components/card/card.css', 5),
  ];
  const root = tree.buildVariableTree(files);
  assert.equal(root.path, 'src/styles', 'the folders every file shares are the root');
  assert.deepEqual(describe(tree.variableTreeRows(root, allOpen)), [
    'animations/ 4',
    '  fade.css',
    '  slide.css',
    'components/ 5',
    '  card/ 5',
    '    card.css',
    'mask/ 2',
    '  mask.css',
    'global.css',
  ]);
  assert.equal(root.count, 15, 'the root counts every variable');
  const components = root.folders.find((folder) => folder.name === 'components');
  assert.equal(components?.path, 'src/styles/components', 'folder paths stay project-relative');
});

test('closed folders hide their contents, and only folders that lead to a file exist', () => {
  const root = tree.buildVariableTree([file('a/x.css'), file('a/b/y.css'), file('c/z.css')]);
  assert.deepEqual(describe(tree.variableTreeRows(root, noneOpen)), ['a/ 2', 'c/ 1']);
  assert.deepEqual(describe(tree.variableTreeRows(root, (path) => path === 'a')), ['a/ 2', '  b/ 1', '  x.css', 'c/ 1']);
});

test('files keep the list order inside a folder; folders sort by name as people read numbers', () => {
  const root = tree.buildVariableTree([file('s/z.css'), file('s/a.css'), file('f10/a.css'), file('f2/a.css'), file('F1/a.css')]);
  assert.deepEqual(
    root.folders.map((folder) => folder.name),
    ['F1', 'f2', 'f10', 's'],
  );
  assert.deepEqual(
    root.folders.at(-1).files.map((entry) => entry.name),
    ['z.css', 'a.css'],
  );
});

test('a broken file is kept and counts as nothing', () => {
  const broken = file('styles/broken.css', 0, { error: 'Could not parse', count: undefined });
  const root = tree.buildVariableTree([broken, file('styles/ok.css', 3), file('other/x.css', 1)]);
  const rows = tree.variableTreeRows(root, allOpen);
  assert.ok(
    rows.some((row) => row.kind === 'file' && row.file === broken),
    'the broken file is drawn',
  );
  assert.equal(root.folders.find((folder) => folder.name === 'styles')?.count, 3);
});

test('a file at the project root sits beside the folders', () => {
  const root = tree.buildVariableTree([file('global.css', 2), file('src/a.css', 1)]);
  assert.equal(root.path, '');
  assert.deepEqual(describe(tree.variableTreeRows(root, allOpen)), ['src/ 1', '  a.css', 'global.css']);
});

test('the folders of a file are opened outermost first', () => {
  assert.deepEqual(tree.variableFileFolders('src/styles/mask/a.css'), ['src', 'src/styles', 'src/styles/mask']);
  assert.deepEqual(tree.variableFileFolders('a.css'), []);
});

test('a small tree starts fully open', () => {
  const files = [file('styles/a.css'), file('styles/b.css'), file('styles/mask/c.css'), file('components/d.css'), file('components/e.css')];
  const root = tree.buildVariableTree(files);
  const open = tree.variableTreeOpenAtStart(root, files.length);
  assert.deepEqual([...open].sort(), ['components', 'styles', 'styles/mask']);
});

test('a tree whose folders outnumber its files starts as an overview', () => {
  // One file per folder, ten folders deep under each of three top folders: opening everything would show far more
  // folder rows than files.
  const files = ['a', 'b', 'c'].map((top) => file(`${top}/${Array.from({ length: 10 }, (_, index) => `d${index}`).join('/')}/x.css`));
  const root = tree.buildVariableTree(files);
  const open = tree.variableTreeOpenAtStart(root, files.length);
  const rows = tree.variableTreeRows(root, (path) => open.has(path));
  assert.ok(rows.length <= files.length * 2, `the first view is no longer than twice the list (${rows.length} rows)`);
  assert.ok(rows.length >= 3, 'the top folders are shown');
  assert.ok(open.size < 33, 'not every folder starts open');
});

test('thousands of files build and draw fast, each exactly once', () => {
  const files = nestedFiles(40);
  const root = tree.buildVariableTree(files);
  const rows = tree.variableTreeRows(root, allOpen);
  const open = tree.variableTreeOpenAtStart(root, files.length);
  assert.equal(root.count, files.length * 2);
  const drawn = rows.filter((row) => row.kind === 'file');
  assert.equal(drawn.length, files.length, 'every file is drawn');
  assert.equal(new Set(drawn.map((row) => row.file.rel)).size, files.length, 'and none twice');
  assert.equal(rows.length, files.length + 40 + 40 * 25, 'plus one row per folder');
  assert.ok(open.size > 0, 'the start rule answers for a big tree');
  // Linear, not quadratic: sixteen times the files take far less than 256 times as long. Two sizes measured in the
  // same run (the fastest of a few tries each), so a slow machine slows both alike.
  const smallMs = fastestMs(() => buildAndDraw(nestedFiles(2.5)));
  const largeMs = fastestMs(() => buildAndDraw(files));
  assert.ok(largeMs < Math.max(smallMs, 0.5) * 64, `16x the files took ${(largeMs / Math.max(smallMs, 0.001)).toFixed(1)}x as long`);
});

// Twenty files in each of 25 folders under each top folder: 500 files a top folder.
function nestedFiles(topCount) {
  const files = [];
  for (let top = 0; top < Math.ceil(topCount); top++) {
    const middleCount = top < Math.floor(topCount) ? 25 : Math.round((topCount % 1) * 25);
    for (let middle = 0; middle < middleCount; middle++) {
      for (let leaf = 0; leaf < 20; leaf++) {
        files.push(file(`src/styles/t${top}/m${middle}/f${leaf}.css`, 2));
      }
    }
  }
  return files;
}

function buildAndDraw(files) {
  const root = tree.buildVariableTree(files);
  tree.variableTreeOpenAtStart(root, files.length);
  return tree.variableTreeRows(root, allOpen);
}

function fastestMs(operation) {
  let fastest = Infinity;
  for (let attempt = 0; attempt < 5; attempt++) {
    const startedMs = performance.now();
    operation();
    fastest = Math.min(fastest, performance.now() - startedMs);
  }
  return fastest;
}

test('the chosen view is remembered per project and survives bad storage', () => {
  const storage = memoryStorage();
  assert.equal(views.loadVariableView('/a', storage), 'list', 'the list by default');
  views.saveVariableView('/a', 'tree', storage);
  assert.equal(views.loadVariableView('/a', storage), 'tree');
  assert.equal(views.loadVariableView('/b', storage), 'list', 'another project keeps its own');
  storage.setItem(views.VARIABLE_VIEWS_KEY, JSON.stringify([['/a', 'columns']]));
  assert.equal(views.loadVariableView('/a', storage), 'list', 'an unknown view reads as the list');
  storage.setItem(views.VARIABLE_VIEWS_KEY, '{not json');
  assert.equal(views.loadVariableView('/a', storage), 'list', 'unreadable storage reads as the list');
  const throwing = {
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  };
  assert.equal(views.loadVariableView('/a', throwing), 'list', 'blocked storage reads as the list');
  views.saveVariableView('/a', 'tree', throwing);
});
