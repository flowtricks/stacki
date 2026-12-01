// Goal: a name that starts or ends with `$` (a nanostores `$cart`, an `items$`) is matched as
// the whole identifier it is. Reading it as `cart`, or not finding it, lets a cleanup delete a
// declaration or an import that the page still uses, or lets a paste write a second one. The
// negative space matters as much: `cart` is not `$cart`.
// Method: the real frontmatter, paste and gesture helpers bundled with esbuild; each case pairs
// the `$` name with the plain name that already worked.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const buildDirectory = repoPath('node_modules/.stacki-test/dollar-names');
fs.mkdirSync(buildDirectory, { recursive: true });
const bundle = path.join(buildDirectory, 'dollar-names.bundle.js');
esbuild.buildSync({
  stdin: {
    contents: [
      "export { identifiersIn, unusedDeclarations } from './src/editor/frontmatterMove';",
      "export { withPrunedImports } from './src/app/model/pageModelGestures';",
      "export { pasteNeeds } from './src/app/model/pageGestures';",
      "export { unusedProps } from './src/editor/propUsage';",
      "export { identifierMention } from './shared/page/identifierMention';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  loader: { '.css': 'empty' },
});
const modules = require(bundle);

const reading = (value) => [{ id: 'a', kind: 'expr', value, children: [] }];
const unused = (extraFrontmatter, nodes) => modules.unusedDeclarations({ extraFrontmatter, nodes }).map((found) => found.name);

test('identifiersIn keeps the `$` that is part of a name', () => {
  assert.deepEqual([...modules.identifiersIn('$cart.get() + items$ + a$b + $')].sort(), ['$', '$cart', 'a$b', 'items$']);
});

for (const name of ['items', '$items', 'items$', 'it$ems']) {
  test(`a declaration the frontmatter still reads is kept: ${name}`, () => {
    assert.deepEqual(unused(`const ${name} = [1];\nconst shown = ${name}.slice(0);`, reading('shown')), []);
  });

  test(`a declaration the markup still reads is kept: ${name}`, () => {
    assert.deepEqual(unused(`const ${name} = [1];`, reading(`${name}.length`)), []);
  });

  test(`an exported declaration is never offered: ${name}`, () => {
    assert.deepEqual(unused(`export const ${name} = 1;`, []), []);
  });
}

test('a longer or shorter name does not keep a declaration alive', () => {
  assert.deepEqual(unused('const cart = 1;\nconst $cart = 2;', reading('$cart')), ['cart']);
  assert.deepEqual(unused('const cart = 1;\nconst $cart = 2;', reading('cart')), ['$cart']);
});

test('an import read only as code is kept when its name has a `$`', () => {
  for (const name of ['logo', '$logo', 'logo$']) {
    const model = { imports: [{ name, path: './logo.svg' }], nodes: [], extraFrontmatter: `const src = ${name}.src;` };
    assert.equal(modules.withPrunedImports(model).imports.length, 1, name);
  }
  const other = { imports: [{ name: 'logo', path: './logo.svg' }], nodes: [], extraFrontmatter: 'const src = $logo.src;' };
  assert.equal(modules.withPrunedImports(other).imports.length, 0, '`$logo` is another name');
});

test('a paste does not bring a declaration the page already has', async () => {
  const context = { insertables: [], resolveImportPath: async () => assert.fail('no component'), currentPath: () => undefined };
  const paste = (name, extraFrontmatter) =>
    modules.pasteNeeds(
      { node: { id: 'a', kind: 'expr', value: name, children: [] }, frontmatter: `const ${name} = 1;`, imports: [] },
      { imports: [], nodes: [], extraFrontmatter },
      context,
    );
  for (const name of ['$cart', 'cart$', 'cart']) {
    assert.deepEqual((await paste(name, `const ${name} = 2;`)).carried.statements, [], name);
  }
  assert.equal((await paste('cart', 'const $cart = 2;')).carried.statements.length, 1, '`$cart` is not `cart`');
});

test('a prop read through Astro.props with a `$` name is used', () => {
  for (const name of ['title', 'title$']) {
    const source = `---\n---\n<h1>{Astro.props.${name}}</h1>\n`;
    assert.equal(modules.unusedProps(source, [name]).has(name), false, name);
  }
});

test('identifierMention matches whole identifiers only', () => {
  assert.equal(modules.identifierMention('$a').test('x = $a;'), true);
  assert.equal(modules.identifierMention('a').test('x = $a;'), false);
  assert.equal(modules.identifierMention('a').test('x = a$;'), false);
});

test('a spread reads its name, so its declaration is kept', () => {
  assert.deepEqual([...modules.identifiersIn('[...items, { ...$rest }].map((x) => x?.y)')].sort(), ['$rest', 'items', 'x']);
  assert.deepEqual(unused('const items = [1];', reading('[...items].length')), []);
});
