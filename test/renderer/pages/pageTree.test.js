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

// An API route (`api/contact.ts`) is listed in its folder beside the pages, so a folder that holds only endpoints
// shows what it holds instead of opening empty. Endpoints are not pages: the page count leaves them out.
test('page tree puts each endpoint in its folder, apart from the pages', () => {
  const endpoint = (name) => ({ path: `/project/src/pages/${name}`, name, file: `src/pages/${name}`, route: `/${name.replace(/\.(js|ts)$/, '')}` });
  const tree = model.buildPageTree([page('index.astro')], ['api'], [endpoint('api/contact.ts'), endpoint('robots.txt.ts')]);
  assert.deepEqual(
    tree.endpoints.map((entry) => entry.base),
    ['robots.txt.ts'],
  );
  const api = tree.directories.get('api');
  assert.deepEqual(api.pages, []);
  assert.deepEqual(
    api.endpoints.map((entry) => [entry.base, entry.route]),
    [['contact.ts', '/api/contact']],
  );
  assert.equal(model.countTreePages(tree), 1, 'endpoints are not counted as pages');
  const nested = model.buildPageTree([], [], [endpoint('v1/users/[id].ts')]);
  assert.deepEqual([...model.collectPageTreeDirectories(nested)].sort(), ['v1', 'v1/users'], 'an endpoint makes its folders');
  assert.deepEqual(model.buildPageTree([page('index.astro')], []).endpoints, [], 'no endpoints from an older host');
  assert.throws(() => model.buildPageTree([], [], [endpoint('../outside.ts')]));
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
  let visits = 0;
  for (const node of [cyclic, inner]) {
    const values = node.directories.values.bind(node.directories);
    node.directories.values = () => {
      visits += 1;
      return values();
    };
  }
  assert.throws(() => model.countTreePages(cyclic), /a directory appears twice \(cycle\)/);
  assert.equal(visits, 2, 'each directory is opened once, and the cycle is found on meeting the first again');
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
