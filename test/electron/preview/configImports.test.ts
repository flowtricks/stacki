// Goal: the list of local files an Astro config loads (electron/preview/configImports.ts) is the list a restart needs:
// every relative import, re-export, dynamic import, require and `new URL(…, import.meta.url)`, resolved the way Node and
// Vite resolve them (a `.js` specifier naming a `.ts` file, a folder's index, a JSON file), followed through the files
// found, each once even when they import each other. What it must leave out: packages, files inside node_modules,
// commented-out imports, specifiers that name no file. The config Astro loads is the first of its names in Astro's order.
// Method: the pure specifier reader over tables of source text, then the walk over a temporary project on disk.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ASTRO_CONFIG_SEARCH, astroConfigFile, configImportFiles, localSpecifiers, resolveLocalImport } from '#dist/electron/preview/configImports.js';

function project(context: { after: (run: () => void) => void }, files: Readonly<Record<string, string>>): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-imports-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

test('specifiers: every form that loads a local file, each once, without its query', () => {
  const source = [
    "import { defineConfig } from 'astro/config';",
    "import fonts from './config/fonts.mjs';",
    'import { site, base } from "../common/site.js";',
    "import './setup.mjs';",
    "export * from './reexport.mjs';",
    "export { a } from './reexport-named.mjs';",
    "const data = await import('./lazy.mjs');",
    "const legacy = require('./legacy.cjs');",
    "const raw = new URL('./data.json', import.meta.url);",
    "import text from './notes.md?raw';",
    "import fontsAgain from './config/fonts.mjs';",
  ].join('\n');
  assert.deepEqual(localSpecifiers(source), [
    './config/fonts.mjs',
    '../common/site.js',
    './reexport.mjs',
    './reexport-named.mjs',
    './notes.md',
    './setup.mjs',
    './lazy.mjs',
    './legacy.cjs',
    './data.json',
  ]);
});

test('specifiers: comments are not imports, a URL in a string is not a comment, packages are not followed', () => {
  const source = [
    "// import old from './old.mjs';",
    "/* import older from './older.mjs'; */",
    "const site = 'https://example.com/'; import kept from './kept.mjs';",
    "import sitemap from '@astrojs/sitemap';",
    "import path from 'node:path';",
  ].join('\n');
  assert.deepEqual(localSpecifiers(source), ['./kept.mjs']);
  assert.deepEqual(localSpecifiers(''), []);
});

test('resolution: the file named, its TypeScript counterpart, an added extension, a folder index, never a package', (context) => {
  const root = project(context, {
    'astro.config.mjs': '',
    'exact.mjs': '',
    'typed.ts': '',
    'plain.mjs': '',
    'data.json': '{}',
    'folder/index.ts': '',
    'node_modules/pkg/index.js': '',
  });
  const from = path.join(root, 'astro.config.mjs');
  assert.equal(resolveLocalImport(from, './exact.mjs'), path.join(root, 'exact.mjs'));
  assert.equal(resolveLocalImport(from, './typed.js'), path.join(root, 'typed.ts'), 'a .js specifier names the .ts file');
  assert.equal(resolveLocalImport(from, './plain'), path.join(root, 'plain.mjs'));
  assert.equal(resolveLocalImport(from, './data.json'), path.join(root, 'data.json'));
  assert.equal(resolveLocalImport(from, './folder'), path.join(root, 'folder', 'index.ts'));
  assert.equal(resolveLocalImport(from, './node_modules/pkg/index.js'), undefined, 'a file inside node_modules is a package');
  assert.equal(resolveLocalImport(from, './missing.mjs'), undefined);
  assert.throws(() => resolveLocalImport(from, 'astro/config'), /a relative specifier/);
});

test('the walk: helpers of helpers, each once through a cycle, data watched but not read', (context) => {
  const root = project(context, {
    'astro.config.mjs': "import fonts from './config/fonts.mjs';\nimport data from './config/site.json' with { type: 'json' };\n",
    'config/fonts.mjs': "import { weights } from './weights.ts';\nexport default [];\n",
    'config/weights.ts': "import fonts from './fonts.mjs';\nexport const weights = [400];\n",
    'config/site.json': '{"note": "import x from \'./never.mjs\'"}',
    'config/never.mjs': '',
    'unrelated.mjs': '',
  });
  const files = configImportFiles(path.join(root, 'astro.config.mjs'));
  assert.deepEqual(
    [...files].sort(),
    [path.join(root, 'config', 'fonts.mjs'), path.join(root, 'config', 'site.json'), path.join(root, 'config', 'weights.ts')].sort(),
  );
  assert.ok(!files.includes(path.join(root, 'astro.config.mjs')), 'the config itself is not among its imports');
});

test('a config without local imports loads nothing else; an unreadable import is still listed', (context) => {
  const root = project(context, { 'astro.config.ts': "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n" });
  assert.deepEqual(configImportFiles(path.join(root, 'astro.config.ts')), []);
  const withFolder = project(context, { 'astro.config.mjs': "import x from './x.mjs';\n", 'x.mjs/index.mjs': '' });
  assert.deepEqual(configImportFiles(path.join(withFolder, 'astro.config.mjs')), [path.join(withFolder, 'x.mjs', 'index.mjs')]);
});

test('the config Astro loads: the first of its names, in its order', (context) => {
  assert.deepEqual([...ASTRO_CONFIG_SEARCH], ['astro.config.mjs', 'astro.config.js', 'astro.config.ts', 'astro.config.mts']);
  const both = project(context, { 'astro.config.mts': '', 'astro.config.ts': '' });
  assert.equal(astroConfigFile(both), path.join(both, 'astro.config.ts'));
  const onlyMts = project(context, { 'astro.config.mts': '' });
  assert.equal(astroConfigFile(onlyMts), path.join(onlyMts, 'astro.config.mts'), 'an .mts config is found');
  const none = project(context, { 'astro.config.cjs': '' });
  assert.equal(astroConfigFile(none), undefined, 'Astro does not look for .cjs by itself');
});
