// Goal: a project's formatter is found from every form its configuration takes (each Prettier config file name, the
// package.json `prettier` key, Biome's four names, Vite+'s vite.config import and Oxfmt's files), a formatter Stacki
// does not run (dprint, deno fmt) is named and never replaced, the manifest is read only after configs, and with nothing
// found the setting applies (Prettier when installed, else none). The style comes from the formatter's own config,
// then .editorconfig, then its defaults.
// Method: build FormatterFacts by hand (no disk), one case per form, then the negative space: malformed config text,
// a vite.config that does not import vite-plus, a deno.json without `fmt`, and a chosen formatter that is not installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFormatter,
  factFileNames,
  resolveFormatter,
  styleOfProject,
  FORMATTER_FACT_LIMITS,
  type FormatterFacts,
} from '#dist/shared/properties/formatting/formatterDetection.js';
import { FORMATTERS } from '#dist/shared/properties/formatting/formatterRegistry.js';

// The fields a case sets; the rest take the defaults below.
type FactFields = { readonly [Key in keyof FormatterFacts]?: FormatterFacts[Key] };

function facts(partial: FactFields): FormatterFacts {
  return { rootNames: [], packageJson: { name: 'site' }, configTexts: {}, installed: {}, ...partial };
}

test('every Prettier config file name is Prettier from its config', () => {
  for (const file of FORMATTERS.prettier.configFiles) {
    assert.deepEqual(detectFormatter(facts({ rootNames: [file] })), { kind: 'formatter', id: 'prettier', source: 'config', file }, file);
  }
});

test('package.json prettier key, as options or a shared config name', () => {
  for (const prettier of [{ semi: false }, '@company/prettier-config']) {
    assert.deepEqual(detectFormatter(facts({ packageJson: { prettier } })), { kind: 'formatter', id: 'prettier', source: 'config', file: 'package.json' });
  }
  assert.deepEqual(detectFormatter(facts({ packageJson: { prettier: '' } })), { kind: 'none' });
});

test('every Biome config file name is Biome', () => {
  for (const file of ['biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc']) {
    assert.deepEqual(detectFormatter(facts({ rootNames: [file] })), { kind: 'formatter', id: 'biome', source: 'config', file });
  }
});

test('Vite+: a vite.config importing vite-plus, and each Oxfmt config file', () => {
  for (const file of ['vite.config.ts', 'vite.config.mjs', 'vite.config.js']) {
    const configTexts = { [file]: "import { defineConfig } from 'vite-plus';\nexport default defineConfig({ fmt: { semi: false } });\n" };
    assert.deepEqual(detectFormatter(facts({ rootNames: [file], configTexts })), { kind: 'formatter', id: 'vite-plus', source: 'config', file });
  }
  for (const file of ['.oxfmtrc.json', '.oxfmtrc.jsonc', 'oxfmt.config.ts', 'oxfmt.config.mts']) {
    assert.deepEqual(detectFormatter(facts({ rootNames: [file] })), { kind: 'formatter', id: 'vite-plus', source: 'config', file });
  }
  // A plain Vite config is not Vite+.
  const plain = { 'vite.config.ts': "import { defineConfig } from 'vite';\n// vite-plus is not used here\n" };
  assert.deepEqual(detectFormatter(facts({ rootNames: ['vite.config.ts'], configTexts: plain })), { kind: 'none' });
});

test('formatters Stacki does not run are named, before any manifest entry', () => {
  for (const file of ['dprint.json', '.dprint.json', 'dprint.jsonc', '.dprint.jsonc']) {
    assert.deepEqual(detectFormatter(facts({ rootNames: [file], packageJson: { devDependencies: { prettier: '3' } } })), {
      kind: 'other',
      name: 'dprint',
      file,
    });
  }
  const deno = facts({ rootNames: ['deno.json'], configTexts: { 'deno.json': '{ "fmt": { "useTabs": true } }' } });
  assert.deepEqual(detectFormatter(deno), { kind: 'other', name: 'deno', file: 'deno.json' });
  const denoWithoutFmt = facts({ rootNames: ['deno.json'], configTexts: { 'deno.json': '{ "tasks": {} }' } });
  assert.deepEqual(detectFormatter(denoWithoutFmt), { kind: 'none' });
  assert.deepEqual(detectFormatter(facts({ packageJson: { devDependencies: { dprint: '0.49' } } })), { kind: 'other', name: 'dprint', file: 'package.json' });
});

test('the manifest names a formatter only when no config does; config beats manifest', () => {
  const cases = [
    [{ devDependencies: { prettier: '^3' } }, 'prettier'],
    [{ dependencies: { '@biomejs/biome': '^2' } }, 'biome'],
    [{ devDependencies: { 'vite-plus': '^1' } }, 'vite-plus'],
    [{ devDependencies: { oxfmt: '^0.8' } }, 'vite-plus'],
  ] as const;
  for (const [packageJson, id] of cases) {
    assert.deepEqual(detectFormatter(facts({ packageJson })), { kind: 'formatter', id, source: 'manifest', file: 'package.json' });
  }
  const both = facts({ rootNames: ['biome.json'], packageJson: { devDependencies: { prettier: '^3' } } });
  assert.deepEqual(detectFormatter(both), { kind: 'formatter', id: 'biome', source: 'config', file: 'biome.json' });
});

test('nothing configured: none, and an unreadable manifest is nothing too', () => {
  assert.deepEqual(detectFormatter(facts({})), { kind: 'none' });
  assert.deepEqual(detectFormatter(facts({ packageJson: undefined })), { kind: 'none' });
  assert.deepEqual(detectFormatter(facts({ packageJson: ['not', 'an', 'object'] })), { kind: 'none' });
});

test('resolution: the setting, the project, else Prettier when installed', () => {
  const installed = { prettier: '3.10.2' };
  const none = { kind: 'none' } as const;
  assert.deepEqual(resolveFormatter('project', none, installed), { kind: 'formatter', id: 'prettier', packageName: 'prettier', version: '3.10.2' });
  assert.deepEqual(resolveFormatter('project', none, {}), { kind: 'none', reason: 'nothing' });
  assert.deepEqual(resolveFormatter('none', { kind: 'formatter', id: 'prettier', source: 'config', file: '.prettierrc' }, installed), {
    kind: 'none',
    reason: 'setting',
  });
  assert.deepEqual(resolveFormatter('biome', none, installed), { kind: 'none', reason: 'not-installed', id: 'biome' });
  assert.deepEqual(resolveFormatter('project', { kind: 'other', name: 'dprint', file: 'dprint.json' }, installed), {
    kind: 'none',
    reason: 'other',
    other: 'dprint',
  });
  // Vite+ runs through vite-plus when it is there, and through Oxfmt alone otherwise.
  assert.deepEqual(resolveFormatter('vite-plus', none, { oxfmt: '0.81.0' }), { kind: 'formatter', id: 'vite-plus', packageName: 'oxfmt', version: '0.81.0' });
  assert.deepEqual(resolveFormatter('vite-plus', none, { oxfmt: '0.81.0', 'vite-plus': '1.9.0' }), {
    kind: 'formatter',
    id: 'vite-plus',
    packageName: 'vite-plus',
    version: '1.9.0',
  });
});

test('style: the formatter config, then .editorconfig, then the defaults', () => {
  const prettier = resolveFormatter('prettier', { kind: 'none' }, { prettier: '3' });
  const withConfig = facts({
    rootNames: ['.prettierrc', '.editorconfig'],
    configTexts: { '.prettierrc': '{ "tabWidth": 4 }', '.editorconfig': 'root = true\n[*]\nindent_style = tab\nmax_line_length = 120\n' },
  });
  assert.deepEqual(styleOfProject(withConfig, prettier), { tabWidth: 4, useTabs: true, printWidth: 120 });
  assert.deepEqual(styleOfProject(facts({}), prettier), { useTabs: false, tabWidth: 2, printWidth: 80 });
  const fromManifest = facts({ packageJson: { prettier: { useTabs: true, printWidth: 100 } } });
  assert.deepEqual(styleOfProject(fromManifest, prettier), { useTabs: true, printWidth: 100, tabWidth: 2 });
  const biome = resolveFormatter('biome', { kind: 'none' }, { '@biomejs/biome': '2' });
  const biomeConfig = facts({
    rootNames: ['biome.jsonc'],
    configTexts: { 'biome.jsonc': '// mine\n{ "formatter": { "indentStyle": "space", "indentWidth": 4, }, }' },
  });
  assert.deepEqual(styleOfProject(biomeConfig, biome), { useTabs: false, tabWidth: 4, printWidth: 80 });
  // No formatter: only .editorconfig speaks.
  assert.deepEqual(styleOfProject(withConfig, { kind: 'none', reason: 'nothing' }), { useTabs: true, printWidth: 120 });
});

test('malformed config text costs only the style, never the detection', () => {
  const prettier = resolveFormatter('prettier', { kind: 'none' }, { prettier: '3' });
  const broken = facts({ rootNames: ['.prettierrc.json'], configTexts: { '.prettierrc.json': '{ "tabWidth": ' } });
  assert.equal(detectFormatter(broken).kind, 'formatter');
  assert.deepEqual(styleOfProject(broken, prettier), { useTabs: false, tabWidth: 2, printWidth: 80 });
  const outOfBounds = facts({ rootNames: ['.prettierrc'], configTexts: { '.prettierrc': '{ "tabWidth": 900, "printWidth": 2, "useTabs": "yes" }' } });
  assert.deepEqual(styleOfProject(outOfBounds, prettier), { useTabs: false, tabWidth: 2, printWidth: 80 });
});

test('the names main checks fit the bound and leave out the manifest', () => {
  const names = factFileNames();
  assert.ok(names.length <= FORMATTER_FACT_LIMITS.rootNamesMax);
  assert.ok(names.includes('.editorconfig'));
  assert.ok(!names.includes('package.json'));
  // Main lists only the fact files that exist, so a longer listing is a programmer error.
  assert.throws(() => detectFormatter(facts({ rootNames: new Array(names.length + 1).fill('x') })), /root listing names only fact files/);
});
