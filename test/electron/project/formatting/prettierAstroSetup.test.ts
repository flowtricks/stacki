// Goal: `.astro` formats through the real Prettier with an Astro plugin that Prettier loads from the PROJECT's own
// config and node_modules (no --plugin flag, no bundled copy); without the plugin in the config `.astro` is not offered;
// "Add Astro support to Prettier" installs the plugin as a dev dependency with the project's manager through the safe
// installer, then registers it in the config in its own form (a JSON .prettierrc edited, a code config left alone with
// its lines returned), and a failed install changes nothing.
// Method: temporary copy projects only. This repository's own Prettier is linked into each as a project install would
// put it. prettier-plugin-astro itself is not installed here (adding it needs a download the owner has not approved), so
// a stand-in plugin with the same package name registers the `astro` parser; Prettier resolves and runs it exactly as it
// would the real one. The installer's command runner is a stand-in that writes what `npm install -D` would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { formatInfoOf, formatTextIn } from '#dist/electron/project/formatting/formatService.js';
import { addPrettierAstroSupport } from '#dist/electron/project/formatting/prettierAstroSetup.js';

// Tests run from the repository root (the gate's working directory).
const REPOSITORY = process.cwd();
const host = { nodeBin: () => process.execPath };

// A plugin named like the real one: the `astro` language and parser, printing each line trimmed and blank runs collapsed.
const STAND_IN_PLUGIN = `export const languages = [{ name: 'astro', parsers: ['astro'], extensions: ['.astro'] }];
export const parsers = { astro: { parse: (text) => ({ type: 'root', text }), astFormat: 'astro-stand-in', locStart: () => 0, locEnd: (node) => node.text.length } };
export const printers = { 'astro-stand-in': { print: (path) => path.node.text.split('\\n').map((line) => line.trimEnd()).join('\\n').replace(/\\n{3,}/g, '\\n\\n') } };
`;

function project(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-astro-format-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  fs.symlinkSync(path.join(REPOSITORY, 'node_modules', 'prettier'), path.join(root, 'node_modules', 'prettier'), 'junction');
  return root;
}

function installStandIn(root: string): void {
  const folder = path.join(root, 'node_modules', 'prettier-plugin-astro');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: 'prettier-plugin-astro', version: '1.1.2', type: 'module', main: 'index.js' }));
  fs.writeFileSync(path.join(folder, 'index.js'), STAND_IN_PLUGIN);
}

const PAGE = '---\nconst title = "Hi";   \n---\n\n\n\n<h1>{title}</h1>   \n';
const RECOMMENDED = '{ "plugins": ["prettier-plugin-astro"], "overrides": [{ "files": "*.astro", "options": { "parser": "astro" } }] }\n';

test('the real Prettier formats .astro through the plugin the project config names', async () => {
  const root = project({
    'package.json': '{ "devDependencies": { "prettier": "3", "prettier-plugin-astro": "1" } }',
    '.prettierrc': RECOMMENDED,
    'src/pages/index.astro': PAGE,
  });
  installStandIn(root);
  assert.equal(formatInfoOf(root).prettierAstro, 'ready');
  assert.ok(formatInfoOf(root).extensions.includes('.astro'));
  const reply = await formatTextIn(root, 'src/pages/index.astro', PAGE, host);
  assert.deepEqual(reply, { ok: true, value: { text: '---\nconst title = "Hi";\n---\n\n<h1>{title}</h1>\n' } });
});

test('installed but not in the config: .astro is not offered, and Add Astro support edits the JSON config', async () => {
  const root = project({ 'package.json': '{ "devDependencies": { "prettier": "3" } }', '.prettierrc': '{\n  "semi": false\n}\n' });
  installStandIn(root);
  assert.equal(formatInfoOf(root).prettierAstro, 'not-configured');
  assert.ok(!formatInfoOf(root).extensions.includes('.astro'));
  assert.deepEqual(await formatTextIn(root, 'a.astro', PAGE, host), { ok: false, error: { code: 'unsupported' } });
  const reply = await addPrettierAstroSupport(root, () => Promise.reject(new Error('nothing to install')));
  assert.deepEqual(reply, { ok: true, value: { kind: 'done', file: '.prettierrc' } });
  const config: unknown = JSON.parse(fs.readFileSync(path.join(root, '.prettierrc'), 'utf8'));
  assert.deepEqual(config, { semi: false, plugins: ['prettier-plugin-astro'], overrides: [{ files: '*.astro', options: { parser: 'astro' } }] });
  assert.equal(formatInfoOf(root).prettierAstro, 'ready');
});

test('not installed: the manager adds it as a dev dependency, then the config; a code config gets its lines back', async () => {
  const root = project({
    'package.json': '{ "devDependencies": { "prettier": "3" } }',
    'package-lock.json': '{}',
    'prettier.config.mjs': 'export default { semi: false };\n',
  });
  const commands: string[] = [];
  const reply = await addPrettierAstroSupport(root, (program, args) => {
    commands.push([program, ...args].join(' '));
    installStandIn(root);
    return Promise.resolve('');
  });
  assert.ok(
    commands.some((command) => command.includes('prettier-plugin-astro')),
    commands.join(' | '),
  );
  assert.ok(reply.ok);
  assert.ok(reply.value.kind === 'manual');
  assert.equal(reply.value.file, 'prettier.config.mjs');
  assert.equal(reply.value.language, 'javascript');
  assert.equal(fs.readFileSync(path.join(root, 'prettier.config.mjs'), 'utf8'), 'export default { semi: false };\n', 'code is never rewritten');
});

test('a failed install is an error value and leaves the config alone', async () => {
  const root = project({ 'package.json': '{ "devDependencies": { "prettier": "3" } }', 'package-lock.json': '{}', '.prettierrc': '{}\n' });
  const reply = await addPrettierAstroSupport(root, () => Promise.reject(new Error('npm ERR! network')));
  assert.equal(reply.ok, false);
  assert.equal(!reply.ok && reply.error.code, 'install-failed');
  assert.equal(fs.readFileSync(path.join(root, '.prettierrc'), 'utf8'), '{}\n');
});

test('not Prettier: nothing to add', async () => {
  const root = project({ 'package.json': '{}', '.stacki/formatting.json': '{ "version": 1, "formatter": "none" }' });
  assert.deepEqual(await addPrettierAstroSupport(root, () => Promise.resolve('')), { ok: false, error: { code: 'not-prettier' } });
});
