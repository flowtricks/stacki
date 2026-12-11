// Goal: the pages panel tree and drag boundary stay bounded and structurally typed.
// Methodology: build nested pages/folders, count them iteratively, then reject
// malformed JSON, invalid paths and cyclic trees; any depth is accepted.
const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../../helpers/rendererModule')('src/features/pages/pageTree.ts');

const page = (name) => ({ path: `/project/src/pages/${name}`, name, route: `/${name}` });

test('page tree builds implicit folders and preserves page basenames', () => {
  const tree = model.buildPageTree([page('index.astro'), page('blog/post.mdx')], ['empty', 'blog']);
  assert.equal(tree.pages[0].base, 'index.astro');
  assert.equal(tree.directories.get('blog').pages[0].base, 'post.mdx');
  assert.equal(tree.directories.has('empty'), true);
  assert.equal(model.countTreePages(tree), 2);
  assert.deepEqual([...model.collectPageTreeDirectories(tree)].sort(), ['blog', 'empty']);
});

test('page drag parser accepts its wire shape and rejects malformed boundaries', () => {
  assert.deepEqual(model.parsePageDragText(JSON.stringify({ path: '/project/src/pages/index.astro', name: 'index.astro' })), {
    path: '/project/src/pages/index.astro',
    name: 'index.astro',
  });
  for (const value of ['', '{', 'null', '{}', JSON.stringify({ path: '/project/index.astro', name: '../index.astro' })]) {
    assert.equal(model.parsePageDragText(value), undefined);
  }
});

test('page tree rejects invalid source paths and takes folders of any depth', () => {
  assert.throws(() => model.buildPageTree([page('../index.astro')], []));
  const deep = model.buildPageTree([page('a/'.repeat(400) + 'index.astro')], []);
  assert.equal(model.countTreePages(deep), 1);
  assert.equal(model.collectPageTreeDirectories(deep).size, 400);
  const cyclic = { directories: new Map(), pages: [] };
  cyclic.directories.set('again', cyclic);
  assert.throws(() => model.countTreePages(cyclic), /a directory appears twice \(cycle\)/);
});

test('a cyclic tree fails at once, not after visiting up to the item limit', () => {
  // Regression: with the item limit raised to the platform maximum, the cycle above ran for
  // minutes (570 s on a Windows runner) before its limit assertion fired.
  const cyclic = { directories: new Map(), pages: [] };
  const inner = { directories: new Map([['back', cyclic]]), pages: [] };
  cyclic.directories.set('inner', inner);
  const started = Date.now();
  assert.throws(() => model.countTreePages(cyclic), /a directory appears twice \(cycle\)/);
  assert.ok(Date.now() - started < 1_000, 'the cycle is found within a second');
  const shared = { directories: new Map(), pages: [page('a.astro')] };
  const diamond = {
    directories: new Map([
      ['left', shared],
      ['right', shared],
    ]),
    pages: [],
  };
  assert.throws(() => model.countTreePages(diamond), /a directory appears twice/);
});
