// Goal: creating a project with a formatter writes what a normal Astro project with that formatter has, for both
// creation flows: the Astro wizard's package.json (create-astro's shape) and a Lumos starter's (one that may already
// ship its own Prettier config, which is kept). Prettier adds prettier and prettier-plugin-astro and a .prettierrc
// with the Astro parser; Biome adds @biomejs/biome and biome.json; Vite+ adds vite-plus only, never a vite.config;
// "No formatter" writes nothing. A dependency already listed is never changed, the file keeps its indentation, and a
// package.json that is not an object is refused, not rewritten.
// Method: write each manifest into a fresh temporary folder (never a real project), run writeFormatterScaffold, and
// read the files back; the plan's purity is checked against the same inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeFormatterScaffold } from '#dist/electron/project/formatting/formatterScaffoldWrite.js';
import { planFormatterScaffold } from '#dist/shared/properties/formatting/formatterScaffold.js';
import { detectFormatter } from '#dist/shared/properties/formatting/formatterDetection.js';
import { readFormatterFacts } from '#dist/electron/project/formatting/formatterFacts.js';

const ASTRO_MANIFEST = `{\n  "name": "my-site",\n  "type": "module",\n  "version": "0.0.1",\n  "scripts": {\n    "dev": "astro dev"\n  },\n  "dependencies": {\n    "astro": "^6.0.0"\n  }\n}\n`;
const LUMOS_MANIFEST = `{\n\t"name": "lumos-site",\n\t"type": "module",\n\t"dependencies": {\n\t\t"astro": "^6.0.0"\n\t},\n\t"devDependencies": {\n\t\t"prettier": "^3.4.0"\n\t}\n}\n`;

function site(manifest: string, files: Readonly<Record<string, string>> = {}): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-formatter-scaffold-'));
  fs.writeFileSync(path.join(directory, 'package.json'), manifest);
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

function manifestOf(directory: string): Record<string, Record<string, string>> {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'));
  assert.ok(typeof parsed === 'object' && parsed !== null);
  // Each section that is an object of strings (dependencies, devDependencies, scripts) is kept; anything else is not read.
  const manifest: Record<string, Record<string, string>> = {};
  const sections: ReadonlyArray<readonly [string, unknown]> = Object.entries(parsed);
  for (const [section, value] of sections) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const strings: Record<string, string> = {};
      for (const [name, item] of Object.entries(value)) {
        const text: unknown = item;
        if (typeof text === 'string') {
          strings[name] = text;
        }
      }
      manifest[section] = strings;
    }
  }
  return manifest;
}

test('Astro wizard + Prettier: packages, .prettierrc with the Astro parser, detected as Prettier', () => {
  const directory = site(ASTRO_MANIFEST);
  assert.deepEqual(writeFormatterScaffold(directory, 'prettier'), { written: ['package.json', '.prettierrc'] });
  const manifest = manifestOf(directory);
  assert.equal(manifest['devDependencies']?.['prettier'], '^3.10.2');
  assert.equal(manifest['devDependencies']?.['prettier-plugin-astro'], '^1.1.2');
  assert.equal(manifest['dependencies']?.['astro'], '^6.0.0');
  const config: unknown = JSON.parse(fs.readFileSync(path.join(directory, '.prettierrc'), 'utf8'));
  assert.deepEqual(config, { plugins: ['prettier-plugin-astro'], overrides: [{ files: '*.astro', options: { parser: 'astro' } }] });
  // The file keeps its two-space indentation and final line break.
  assert.match(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'), /^\{\n {2}"name"[\s\S]*\}\n$/);
  assert.deepEqual(detectFormatter(readFormatterFacts(directory)), { kind: 'formatter', id: 'prettier', source: 'config', file: '.prettierrc' });
});

test('Lumos starter + Prettier: its own config and version are kept, only the plugin is added', () => {
  const directory = site(LUMOS_MANIFEST, { '.prettierrc.json': '{ "useTabs": true }\n' });
  assert.deepEqual(writeFormatterScaffold(directory, 'prettier'), { written: ['package.json'] });
  const manifest = manifestOf(directory);
  assert.equal(manifest['devDependencies']?.['prettier'], '^3.4.0');
  assert.equal(manifest['devDependencies']?.['prettier-plugin-astro'], '^1.1.2');
  assert.equal(fs.existsSync(path.join(directory, '.prettierrc')), false);
  assert.match(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'), /\n\t"name"/);
});

test('Biome and Vite+', () => {
  const biome = site(ASTRO_MANIFEST);
  assert.deepEqual(writeFormatterScaffold(biome, 'biome'), { written: ['package.json', 'biome.json'] });
  assert.equal(manifestOf(biome)['devDependencies']?.['@biomejs/biome'], '^2.6.10');
  assert.deepEqual(detectFormatter(readFormatterFacts(biome)), { kind: 'formatter', id: 'biome', source: 'config', file: 'biome.json' });
  const vitePlus = site(ASTRO_MANIFEST);
  assert.deepEqual(writeFormatterScaffold(vitePlus, 'vite-plus'), { written: ['package.json'] });
  assert.equal(manifestOf(vitePlus)['devDependencies']?.['vite-plus'], '^1.9.0');
  assert.equal(
    fs.readdirSync(vitePlus).some((name) => name.startsWith('vite.config')),
    false,
  );
  assert.deepEqual(detectFormatter(readFormatterFacts(vitePlus)), { kind: 'formatter', id: 'vite-plus', source: 'manifest', file: 'package.json' });
});

test('No formatter writes nothing, in either flow', () => {
  for (const manifest of [ASTRO_MANIFEST, LUMOS_MANIFEST]) {
    const directory = site(manifest);
    assert.deepEqual(writeFormatterScaffold(directory, 'none'), { written: [] });
    assert.equal(fs.readFileSync(path.join(directory, 'package.json'), 'utf8'), manifest);
    assert.deepEqual(fs.readdirSync(directory), ['package.json']);
  }
});

test('a manifest that is not an object, or none at all, is reported and left as it is', () => {
  const broken = site('[1, 2]\n');
  assert.ok('skipped' in writeFormatterScaffold(broken, 'prettier'));
  assert.equal(fs.readFileSync(path.join(broken, 'package.json'), 'utf8'), '[1, 2]\n');
  const missing = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-formatter-scaffold-'));
  assert.ok('skipped' in writeFormatterScaffold(missing, 'biome'));
  assert.deepEqual(planFormatterScaffold('prettier', '{ not json', []), { ok: false, error: 'manifest-unreadable' });
  // A package.json `prettier` key is Prettier's config: no .prettierrc beside it.
  const keyed = planFormatterScaffold('prettier', '{ "prettier": { "semi": false } }', []);
  assert.ok(keyed.ok);
  assert.equal(keyed.value.configFile, undefined);
});
