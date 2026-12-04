// Goal: a new project ends with exactly the formatter chosen in the wizard, whatever its template shipped (read from
// the template's files, never assumed by name). A Lumos-like template ships Prettier, its Astro plugin, a
// .prettierrc, a .prettierignore and VS Code files naming Prettier's extension:
//   - choosing Biome swaps it: no Prettier package, plugin, key, config or ignore file is left, Biome and biome.json
//     are added, and the VS Code default formatter and recommendation name Biome's extension;
//   - choosing No formatter removes it and adds nothing, the VS Code entries dropped;
//   - choosing Prettier leaves the template byte for byte as it was.
// A plain Astro template (no formatter) gets the chosen one added. Unrelated dependencies (@astrojs/check, typescript)
// are never touched, package.json keeps its indentation, a JSONC VS Code file is left as written, and a package.json
// that is not an object is refused, not rewritten.
// Method: each template written into a fresh temporary folder (never a real project), writeFormatterScaffold run, the
// files read back; the pure plan is checked against the same inputs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeFormatterScaffold } from '#dist/electron/project/formatting/formatterScaffoldWrite.js';
import { planFormatterScaffold, templateFormatters } from '#dist/shared/properties/formatting/formatterScaffold.js';
import { detectFormatter } from '#dist/shared/properties/formatting/formatterDetection.js';
import { readFormatterFacts } from '#dist/electron/project/formatting/formatterFacts.js';

const ASTRO_MANIFEST = `{\n  "name": "my-site",\n  "type": "module",\n  "version": "0.0.1",\n  "scripts": {\n    "dev": "astro dev"\n  },\n  "dependencies": {\n    "astro": "^6.0.0"\n  }\n}\n`;
const LUMOS_MANIFEST = `{\n\t"name": "lumos-site",\n\t"type": "module",\n\t"scripts": {\n\t\t"dev": "astro dev",\n\t\t"format": "prettier --write .",\n\t\t"format:check": "prettier --check .",\n\t\t"lint:format": "npx prettier -c src && astro check"\n\t},\n\t"dependencies": {\n\t\t"@astrojs/check": "^0.9.10",\n\t\t"astro": "^6.0.0",\n\t\t"typescript": "^6.0.3"\n\t},\n\t"devDependencies": {\n\t\t"prettier": "^3.9.6",\n\t\t"prettier-plugin-astro": "^0.14.1",\n\t\t"prettier-plugin-tailwindcss": "^0.6.0",\n\t\t"wrangler": "^4.123.0"\n\t},\n\t"prettier": {\n\t\t"semi": false\n\t}\n}\n`;
const LUMOS_FILES = {
  '.prettierrc.json': '{ "plugins": ["prettier-plugin-astro"] }\n',
  '.prettierignore': 'dist\n',
  '.vscode/settings.json':
    '{\n  "editor.defaultFormatter": "esbenp.prettier-vscode",\n  "[astro]": {\n    "editor.defaultFormatter": "esbenp.prettier-vscode"\n  },\n  "editor.tabSize": 2\n}\n',
  '.vscode/extensions.json': '{\n  "recommendations": ["astro-build.astro-vscode", "esbenp.prettier-vscode"]\n}\n',
} as const;
const UNRELATED = { '@astrojs/check': '^0.9.10', astro: '^6.0.0', typescript: '^6.0.3' };

function site(manifest: string, files: Readonly<Record<string, string>> = {}): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-formatter-scaffold-'));
  fs.writeFileSync(path.join(directory, 'package.json'), manifest);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(directory, name)), { recursive: true });
    fs.writeFileSync(path.join(directory, name), text);
  }
  return directory;
}

const read = (directory: string, name: string): string => fs.readFileSync(path.join(directory, name), 'utf8');
const exists = (directory: string, name: string): boolean => fs.existsSync(path.join(directory, name));

// package.json parsed for comparison: JSON.parse's value compared whole, never reached into.
const manifestOf = (directory: string): unknown => JSON.parse(read(directory, 'package.json'));

test('Lumos-like template + Biome: Prettier is swapped out, Biome in, unrelated packages untouched', () => {
  const directory = site(LUMOS_MANIFEST, LUMOS_FILES);
  writeFormatterScaffold(directory, 'biome');
  assert.deepEqual(manifestOf(directory), {
    name: 'lumos-site',
    type: 'module',
    scripts: { dev: 'astro dev', format: 'biome format --write .', 'format:check': 'biome format .', 'lint:format': 'biome format . && astro check' },
    dependencies: UNRELATED,
    devDependencies: { wrangler: '^4.123.0', '@biomejs/biome': '^2.6.10' },
  });
  assert.match(read(directory, 'package.json'), /^\{\n\t"name"/, 'the file keeps its tabs');
  for (const gone of ['.prettierrc.json', '.prettierignore']) {
    assert.equal(exists(directory, gone), false, gone);
  }
  assert.ok(exists(directory, 'biome.json'));
  const settings: unknown = JSON.parse(read(directory, '.vscode/settings.json'));
  assert.deepEqual(settings, { 'editor.defaultFormatter': 'biomejs.biome', '[astro]': { 'editor.defaultFormatter': 'biomejs.biome' }, 'editor.tabSize': 2 });
  const extensions: unknown = JSON.parse(read(directory, '.vscode/extensions.json'));
  assert.deepEqual(extensions, { recommendations: ['astro-build.astro-vscode', 'biomejs.biome'] });
  assert.deepEqual(detectFormatter(readFormatterFacts(directory)), { kind: 'formatter', id: 'biome', source: 'config', file: 'biome.json' });
});

test('Lumos-like template + No formatter: the template formatter is removed, nothing added', () => {
  const directory = site(LUMOS_MANIFEST, LUMOS_FILES);
  writeFormatterScaffold(directory, 'none');
  assert.deepEqual(manifestOf(directory), {
    name: 'lumos-site',
    type: 'module',
    // The formatter's scripts go; a step beside it stays, and so does every other script.
    scripts: { dev: 'astro dev', 'lint:format': 'astro check' },
    dependencies: UNRELATED,
    devDependencies: { wrangler: '^4.123.0' },
  });
  assert.deepEqual(
    fs.readdirSync(directory).filter((name) => name !== '.vscode'),
    ['package.json'],
  );
  const settings: unknown = JSON.parse(read(directory, '.vscode/settings.json'));
  assert.deepEqual(settings, { '[astro]': {}, 'editor.tabSize': 2 });
  const extensions: unknown = JSON.parse(read(directory, '.vscode/extensions.json'));
  assert.deepEqual(extensions, { recommendations: ['astro-build.astro-vscode'] });
  assert.deepEqual(detectFormatter(readFormatterFacts(directory)), { kind: 'none' });
});

test('Lumos-like template + Prettier: the template is left byte for byte', () => {
  const directory = site(LUMOS_MANIFEST, LUMOS_FILES);
  const outcome = writeFormatterScaffold(directory, 'prettier');
  assert.deepEqual(outcome, { written: [], removed: [] });
  assert.equal(read(directory, 'package.json'), LUMOS_MANIFEST);
  for (const [name, text] of Object.entries(LUMOS_FILES)) {
    assert.equal(read(directory, name), text, name);
  }
});

test('plain Astro template + Biome, + Prettier, + Vite+: the chosen formatter is added', () => {
  const biome = site(ASTRO_MANIFEST);
  writeFormatterScaffold(biome, 'biome');
  assert.deepEqual(manifestOf(biome), {
    name: 'my-site',
    type: 'module',
    version: '0.0.1',
    scripts: { dev: 'astro dev' },
    dependencies: { astro: '^6.0.0' },
    devDependencies: { '@biomejs/biome': '^2.6.10' },
  });
  assert.ok(exists(biome, 'biome.json'));
  const prettier = site(ASTRO_MANIFEST);
  writeFormatterScaffold(prettier, 'prettier');
  const config: unknown = JSON.parse(read(prettier, '.prettierrc'));
  assert.deepEqual(config, { plugins: ['prettier-plugin-astro'], overrides: [{ files: '*.astro', options: { parser: 'astro' } }] });
  assert.match(read(prettier, 'package.json'), /"prettier-plugin-astro": "\^1\.1\.2"/);
  const vitePlus = site(ASTRO_MANIFEST);
  writeFormatterScaffold(vitePlus, 'vite-plus');
  assert.match(read(vitePlus, 'package.json'), /"vite-plus": "\^1\.9\.0"/);
  assert.equal(
    fs.readdirSync(vitePlus).some((name) => name.startsWith('vite.config')),
    false,
  );
  const none = site(ASTRO_MANIFEST);
  writeFormatterScaffold(none, 'none');
  assert.equal(read(none, 'package.json'), ASTRO_MANIFEST);
});

test('Lumos-like template + Vite+: the scripts run vp fmt and its check', () => {
  const directory = site(LUMOS_MANIFEST, LUMOS_FILES);
  writeFormatterScaffold(directory, 'vite-plus');
  const manifest: unknown = JSON.parse(read(directory, 'package.json'));
  assert.ok(typeof manifest === 'object' && manifest !== null && 'scripts' in manifest);
  assert.deepEqual(manifest.scripts, { dev: 'astro dev', format: 'vp fmt', 'format:check': 'vp fmt --check', 'lint:format': 'vp fmt --check && astro check' });
});

test('a Biome template swapped for Prettier: its scripts write and check with Prettier', () => {
  const directory = site(
    '{\n  "scripts": {\n    "format": "biome format --write .",\n    "format:check": "biome format src",\n    "lint": "biome lint ."\n  },\n  "devDependencies": {\n    "@biomejs/biome": "2"\n  }\n}\n',
    { 'biome.json': '{}' },
  );
  writeFormatterScaffold(directory, 'prettier');
  assert.deepEqual(manifestOf(directory), {
    scripts: { format: 'prettier --write .', 'format:check': 'prettier --check .', lint: 'biome lint .' },
    devDependencies: { prettier: '^3.10.2', 'prettier-plugin-astro': '^1.1.2' },
  });
  assert.equal(exists(directory, 'biome.json'), false);
});

test('what a template ships is read from its files, and a VS Code file with comments is left as written', () => {
  const lumos: unknown = JSON.parse(LUMOS_MANIFEST);
  assert.ok(typeof lumos === 'object' && lumos !== null);
  assert.deepEqual(templateFormatters({ ...lumos }, []), ['prettier']);
  assert.deepEqual(templateFormatters({ devDependencies: { '@biomejs/biome': '2' } }, []), ['biome']);
  assert.deepEqual(templateFormatters({}, ['biome.jsonc']), ['biome']);
  assert.deepEqual(templateFormatters({ dependencies: { astro: '6' } }, []), []);
  const commented = '{\n  // ours\n  "editor.defaultFormatter": "esbenp.prettier-vscode"\n}\n';
  const plan = planFormatterScaffold('biome', {
    manifestSource: '{ "devDependencies": { "prettier": "3" } }',
    rootNames: [],
    vscodeSettings: commented,
    vscodeExtensions: undefined,
  });
  assert.ok(plan.ok);
  assert.equal(
    plan.value.writes.some((write) => write.name === '.vscode/settings.json'),
    false,
  );
});

test('a manifest that is not an object, or none at all, is reported and left as it is', () => {
  const broken = site('[1, 2]\n');
  assert.ok('skipped' in writeFormatterScaffold(broken, 'prettier'));
  assert.equal(read(broken, 'package.json'), '[1, 2]\n');
  const missing = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-formatter-scaffold-'));
  assert.ok('skipped' in writeFormatterScaffold(missing, 'biome'));
  const files = { rootNames: [], vscodeSettings: undefined, vscodeExtensions: undefined };
  assert.deepEqual(planFormatterScaffold('prettier', { ...files, manifestSource: '{ not json' }), { ok: false, error: 'manifest-unreadable' });
});
