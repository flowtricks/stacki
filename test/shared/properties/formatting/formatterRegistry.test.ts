// Goal: the formatter registry is the one coherent description of every formatter: each entry is complete (runners,
// extensions, config names, defaults, scaffold), its stdin call names the file, the offered and creation lists follow
// it with Prettier as the default, and the file-type rules hold for plugins (Prettier's .astro), unsupported types and
// files with no extension.
// Method: walk FORMATTERS and assert each invariant, then the parsers' negative space and formatterSupports' cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CREATE_FORMATTER_DEFAULT,
  CREATE_FORMATTERS,
  FORMATTER_IDS,
  FORMATTERS,
  OFFERED_FORMATTERS,
  extensionOf,
  formatterSupports,
  parseCreateFormatter,
  parseFormatterId,
  pluginArgumentsFor,
} from '#dist/shared/properties/formatting/formatterRegistry.js';

test('every entry is complete and names its file on stdin', () => {
  for (const id of FORMATTER_IDS) {
    const entry = FORMATTERS[id];
    assert.equal(entry.id, id);
    assert.ok(entry.label.length > 0);
    assert.ok(entry.logo.length > 0, `${id} has a logo`);
    assert.ok(entry.runners.length > 0, `${id} has a runner`);
    assert.ok(entry.extensions.length > 0);
    assert.ok(entry.extensions.every((extension) => /^\.[a-z0-9]+$/.test(extension)));
    assert.ok(entry.configFiles.length > 0 || entry.viteConfigPackage !== undefined);
    for (const runner of entry.runners) {
      assert.ok(
        runner.stdinArguments('src/a b.ts').some((argument) => argument.includes('src/a b.ts')),
        `${id} passes the path`,
      );
    }
    assert.ok(Object.keys(entry.scaffold.devDependencies).length > 0, `${id} installs something`);
    assert.ok(entry.defaults.tabWidth > 0);
  }
  // No two formatters claim the same config file.
  const names = FORMATTER_IDS.flatMap((id) => FORMATTERS[id].configFiles);
  assert.equal(new Set(names).size, names.length);
});

test('the choices: offered entries, none last, Prettier by default', () => {
  assert.equal(CREATE_FORMATTER_DEFAULT, 'prettier');
  assert.deepEqual(CREATE_FORMATTERS, [...OFFERED_FORMATTERS, 'none']);
  assert.deepEqual(OFFERED_FORMATTERS, ['prettier', 'biome', 'vite-plus']);
  for (const choice of CREATE_FORMATTERS) {
    assert.equal(parseCreateFormatter(choice), choice);
  }
  for (const bad of ['dprint', 'Prettier', '', undefined, 3, {}]) {
    assert.throws(() => parseCreateFormatter(bad), /Formatter: expected one of/);
  }
  assert.throws(() => parseFormatterId('none'), /Formatter/);
});

test('file types: own extensions, plugin extensions only when installed, nothing without an extension', () => {
  const none = new Set<string>();
  assert.equal(formatterSupports(FORMATTERS.prettier, 'src/styles/site.CSS', none), true);
  assert.equal(formatterSupports(FORMATTERS.prettier, 'src/pages/index.astro', none), false);
  assert.equal(formatterSupports(FORMATTERS.prettier, 'src/pages/index.astro', new Set(['prettier-plugin-astro'])), true);
  assert.deepEqual(pluginArgumentsFor(FORMATTERS.prettier, 'src/pages/index.astro'), ['--plugin', 'prettier-plugin-astro']);
  assert.deepEqual(pluginArgumentsFor(FORMATTERS.prettier, 'src/a.ts'), []);
  assert.equal(formatterSupports(FORMATTERS['vite-plus'], 'src/pages/index.astro', new Set(['prettier-plugin-astro'])), false);
  assert.equal(formatterSupports(FORMATTERS.biome, 'README.md', none), false);
  assert.equal(formatterSupports(FORMATTERS.prettier, 'Makefile', none), false);
  assert.equal(formatterSupports(FORMATTERS.prettier, '.gitignore', none), false);
  assert.equal(extensionOf('a/b.c/d'), '');
  assert.equal(extensionOf('a/.prettierrc'), '');
  assert.equal(extensionOf('a/B.MDX'), '.mdx');
});
