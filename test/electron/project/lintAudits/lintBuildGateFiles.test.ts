// Goal: "Run when the site builds" works on a real project folder as docs/lint-audits.md promises: the status names each
// tool's state and the package manager read from the lockfile or the `packageManager` field; turning a tool on is a dry
// run that writes nothing, then one step that changes only package.json's `scripts` (every other byte, the key order,
// the indentation and the trailing newline stay) plus Stacki's record, undone and redone byte for byte; turning it off
// restores the original `build` exactly; a plan made against another revision is refused; a step that would write
// nothing is refused. And the chain itself: with the fake tools, a build stops when ESLint or Stylelint reports an Error
// and passes with only Warnings, so the exit codes really propagate through `npm run build`.
// Methodology: temporary projects only (never a real site, never a browser). ESLint and Stylelint are FAKES installed as
// node_modules packages with a `bin`: asked by Stacki (`--print-config`, a JSON run) they answer the canned outputs in
// test/fixtures/lintAudits/outputs; run by the build chain they read the project's files and exit 1 (ESLint) or 2
// (Stylelint) when one holds `ERROR_HERE`, 0 with a printed warning when one holds only `WARN_HERE`. `astro` is a fake
// that writes dist/index.html. The chain runs through the real npm CLI (it only runs scripts; nothing is installed).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LintAuditsService } from '#dist/electron/project/lintAudits/lintAuditsService.js';
import { editLintConfigText } from '#dist/electron/properties/lintAudits/lintConfigText.js';
import { silencedText } from '#dist/electron/properties/lintAudits/lintSilenceWrite.js';
import { err, ok } from '#dist/shared/core/result.js';

const OUTPUTS = path.join(process.cwd(), 'test/fixtures/lintAudits/outputs');

function project(files: Readonly<Record<string, string>>): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-build-gate-')));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

function read(root: string, file: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    return undefined;
  }
}

// One fake for both tools: Stacki's questions get the canned answers; a plain run (the build chain) reads the files.
const FAKE_TOOL = (tool: 'eslint' | 'stylelint') => `#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const here = path.dirname(__dirname);
if (args.includes('--print-config')) {
  process.stdout.write(fs.readFileSync(path.join(here, 'print-config.json'), 'utf8'));
  process.exit(0);
}
if (args.includes('--format') || args.includes('--formatter')) {
  process.stdout.write('[]');
  process.exit(0);
}
const files = fs.readdirSync('src').map((name) => fs.readFileSync(path.join('src', name), 'utf8'));
if (files.some((text) => text.includes('ERROR_HERE'))) {
  process.stderr.write('${tool}: 1 error\\n');
  process.exit(${tool === 'eslint' ? 1 : 2});
}
if (files.some((text) => text.includes('WARN_HERE'))) {
  process.stdout.write('${tool}: 1 warning\\n');
}
process.exit(0);
`;

const FAKE_ESLINT_API = `
class ESLint { async calculateConfigForFile() { return { rules: {}, plugins: {} }; } }
module.exports = { ESLint };
`;

const FAKE_ASTRO = `#!/usr/bin/env node
require('node:fs').mkdirSync('dist', { recursive: true });
require('node:fs').writeFileSync('dist/index.html', '<h1>Built</h1>');
`;

function installBin(root: string, packageName: string, bin: string, version: string, script: string, extra: Readonly<Record<string, string>> = {}): void {
  const folder = path.join(root, 'node_modules', packageName);
  fs.mkdirSync(path.join(folder, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: packageName, version, bin: { [bin]: 'bin/tool.js' }, main: 'lib/api.js' }));
  fs.writeFileSync(path.join(folder, 'bin', 'tool.js'), script, { mode: 0o755 });
  for (const [name, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
  fs.mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true });
  fs.symlinkSync(path.join('..', packageName, 'bin', 'tool.js'), path.join(root, 'node_modules', '.bin', bin));
}

function installTools(root: string): void {
  installBin(root, 'eslint', 'eslint', '10.16.0', FAKE_TOOL('eslint'), {
    'print-config.json': fs.readFileSync(path.join(OUTPUTS, 'eslint-print-config.json'), 'utf8'),
    'lib/api.js': FAKE_ESLINT_API,
  });
  installBin(root, 'stylelint', 'stylelint', '18.2.0', FAKE_TOOL('stylelint'), {
    'print-config.json': fs.readFileSync(path.join(OUTPUTS, 'stylelint-print-config.json'), 'utf8'),
  });
  installBin(root, 'astro', 'astro', '5.0.0', FAKE_ASTRO);
}

function filePort(root: string) {
  const absolute = (file: string): string => path.join(root, ...file.split('/'));
  return {
    readText: (file: string) => read(root, file),
    writeText: (file: string, before: string, after: string) => {
      if (read(root, file) !== before) {
        return err('changed' as const);
      }
      fs.writeFileSync(absolute(file), after);
      return ok(undefined);
    },
    createText: (file: string, text: string) => {
      if (read(root, file) !== undefined) {
        return err('exists' as const);
      }
      fs.mkdirSync(path.dirname(absolute(file)), { recursive: true });
      fs.writeFileSync(absolute(file), text);
      return ok(undefined);
    },
    removeText: (file: string, text: string) => {
      if (read(root, file) !== text) {
        return err('changed' as const);
      }
      fs.rmSync(absolute(file));
      return ok(undefined);
    },
  };
}

function service() {
  return new LintAuditsService({
    nodeBin: () => process.execPath,
    port: filePort,
    editData: editLintConfigText,
    silenceText: silencedText,
    installRun: () => Promise.reject(new Error('Nothing is installed here')),
    chromeInstalled: () => false,
    homePath: path.join(os.tmpdir(), 'stacki-no-home'),
    now: Date.now,
  });
}

// Four-space indentation, keys in the person's order, no trailing newline: all of it must survive.
const PACKAGE =
  '{\n    "name": "site",\n    "type": "module",\n    "scripts": {\n        "dev": "astro dev",\n        "build": "astro build",\n        "preview": "astro preview"\n    },\n    "devDependencies": { "astro": "5.0.0" }\n}';

function site(extra: Readonly<Record<string, string>> = {}): string {
  const root = project({
    'package.json': PACKAGE,
    'eslint.config.mjs': 'export default [];\n',
    '.stylelintrc.json': '{ "rules": {} }\n',
    'src/index.js': 'export const ok = 1;\n',
    ...extra,
  });
  installTools(root);
  return root;
}

function scriptsIn(root: string): unknown {
  const parsed: unknown = JSON.parse(read(root, 'package.json') ?? '');
  assert.ok(typeof parsed === 'object' && parsed !== null && 'scripts' in parsed);
  return parsed.scripts;
}

async function statusOf(lint: LintAuditsService, root: string) {
  const status = await lint.status(root);
  assert.ok(status.ok, JSON.stringify(status));
  return status.value;
}

async function turn(lint: LintAuditsService, root: string, tool: 'eslint' | 'stylelint' | 'lighthouse', gate: 'on' | 'off') {
  const status = await statusOf(lint, root);
  const operation = { kind: 'set-build-gate', tool, gate } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok, JSON.stringify(planned));
  const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
  assert.ok(applied.ok, JSON.stringify(applied));
  return { planned: planned.value, applied: applied.value };
}

test('the package manager comes from the lockfile or the packageManager field, and names the chain', async () => {
  const cases: readonly (readonly [Readonly<Record<string, string>>, string])[] = [
    [{}, 'npm run lint && astro build'],
    [{ 'package-lock.json': '{}' }, 'npm run lint && astro build'],
    [{ 'pnpm-lock.yaml': 'lockfileVersion: 9.0\n' }, 'pnpm run lint && astro build'],
    [{ 'yarn.lock': '# yarn\n' }, 'yarn lint && astro build'],
    [{ 'bun.lock': '{}' }, 'bun run lint && astro build'],
  ];
  for (const [files, chain] of cases) {
    const root = site(files);
    const lint = service();
    assert.deepEqual((await statusOf(lint, root)).build.gates.eslint, { state: 'off' });
    await turn(lint, root, 'eslint', 'on');
    const scripts = scriptsIn(root);
    assert.deepEqual(scripts, { dev: 'astro dev', build: chain, preview: 'astro preview', lint: 'eslint .' }, chain);
  }
  const declared = site();
  fs.writeFileSync(path.join(declared, 'package.json'), PACKAGE.replace('"type": "module",', '"type": "module",\n    "packageManager": "pnpm@9.12.0",'));
  fs.writeFileSync(path.join(declared, 'package-lock.json'), '{}');
  assert.equal((await statusOf(service(), declared)).build.manager, 'pnpm', 'the field wins over a lockfile');
});

test('on: a dry run writes nothing; the step changes only scripts, byte for byte elsewhere; undo, redo; off restores exactly', async () => {
  const root = site();
  const lint = service();
  const status = await statusOf(lint, root);
  assert.equal(status.build.manager, 'npm');
  assert.deepEqual(status.build.gates.lighthouse, { state: 'unavailable', reason: 'not-installed' });
  const operation = { kind: 'set-build-gate', tool: 'eslint', gate: 'on' } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok);
  assert.deepEqual(
    planned.value.changes.map((change) => [change.file, change.created]),
    [
      ['package.json', false],
      ['.stacki/build-gate.json', true],
    ],
  );
  assert.equal(read(root, 'package.json'), PACKAGE, 'a plan writes nothing');
  assert.equal(read(root, '.stacki/build-gate.json'), undefined);

  const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
  assert.ok(applied.ok, JSON.stringify(applied));
  const expected = PACKAGE.replace('"build": "astro build"', '"build": "npm run lint && astro build"').replace(
    '"preview": "astro preview"\n',
    '"preview": "astro preview",\n        "lint": "eslint ."\n',
  );
  assert.equal(read(root, 'package.json'), expected, 'only the two script lines differ; indentation, order and the missing final newline stay');
  assert.equal(read(root, '.stacki/build-gate.json'), '{\n  "scripts": {\n    "lint": "eslint ."\n  }\n}\n');
  assert.deepEqual(applied.value.status.build.gates.eslint, { state: 'on', script: 'lint', removable: true });

  assert.ok(applied.value.undo !== undefined);
  const undone = await lint.revert(root, { token: applied.value.undo, direction: 'undo' });
  assert.ok(undone.ok);
  assert.equal(read(root, 'package.json'), PACKAGE);
  assert.equal(read(root, '.stacki/build-gate.json'), undefined, 'undo takes the record away again');
  const redone = await lint.revert(root, { token: applied.value.undo, direction: 'redo' });
  assert.ok(redone.ok);
  assert.equal(read(root, 'package.json'), expected);

  await turn(lint, root, 'stylelint', 'on');
  assert.match(read(root, 'package.json') ?? '', /"build": "npm run lint && npm run lint:css && astro build"/);
  await turn(lint, root, 'eslint', 'off');
  const off = await turn(lint, root, 'stylelint', 'off');
  assert.deepEqual(off.planned.kept, undefined);
  assert.equal(read(root, 'package.json'), PACKAGE, 'both off: package.json is exactly what it was');
  assert.equal(read(root, '.stacki/build-gate.json'), undefined);
});

test('a stale revision, a plan that writes nothing and a manual build are refused; the person’s edits are reported, not clobbered', async () => {
  const root = site();
  const lint = service();
  const status = await statusOf(lint, root);
  const operation = { kind: 'set-build-gate', tool: 'eslint', gate: 'on' } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok);
  fs.writeFileSync(path.join(root, 'package.json'), `${PACKAGE}\n`);
  assert.deepEqual(await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest }), { ok: false, error: { code: 'changed' } });
  assert.equal(read(root, 'package.json'), `${PACKAGE}\n`);

  const current = await statusOf(lint, root);
  assert.deepEqual(await lint.plan(root, { revision: current.revision, operation: { kind: 'set-build-gate', tool: 'eslint', gate: 'off' } }), {
    ok: false,
    error: { code: 'nothing-to-do' },
  });

  await turn(lint, root, 'eslint', 'on');
  // The person changes the script Stacki added; off takes the chain out and keeps their script.
  const text = read(root, 'package.json') ?? '';
  fs.writeFileSync(path.join(root, 'package.json'), text.replace('"lint": "eslint ."', '"lint": "eslint src"'));
  const off = await turn(lint, root, 'eslint', 'off');
  assert.deepEqual(off.planned.kept, [{ script: 'lint', reason: 'changed' }]);
  const scripts = scriptsIn(root);
  assert.deepEqual(scripts, { dev: 'astro dev', build: 'astro build', preview: 'astro preview', lint: 'eslint src' });

  const complex = site();
  fs.writeFileSync(path.join(complex, 'package.json'), PACKAGE.replace('"astro build"', '"astro check; astro build"'));
  const manual = await statusOf(lint, complex);
  assert.deepEqual(manual.build.gates.eslint, {
    state: 'manual',
    reason: 'complex-build',
    script: { name: 'lint', command: 'eslint .', exists: false },
    run: 'npm run lint',
  });
  assert.deepEqual(await lint.plan(complex, { revision: manual.revision, operation }), { ok: false, error: { code: 'unsupported' } });
});

test(
  'the chain: an Error stops the build, Warnings alone let it pass',
  { skip: process.platform === 'win32' ? 'the fake bins are POSIX scripts' : false },
  async () => {
    const root = site();
    const lint = service();
    await turn(lint, root, 'eslint', 'on');
    await turn(lint, root, 'stylelint', 'on');
    const build = () =>
      spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, npm_config_update_notifier: 'false' },
        shell: process.platform === 'win32',
      });

    fs.writeFileSync(path.join(root, 'src/index.js'), '// WARN_HERE\n');
    const warned = build();
    assert.equal(warned.status, 0, warned.stderr);
    assert.match(warned.stdout, /eslint: 1 warning/);
    assert.equal(read(root, 'dist/index.html'), '<h1>Built</h1>', 'warnings shown, the site still built');

    fs.rmSync(path.join(root, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/index.js'), '// ERROR_HERE\n');
    const failed = build();
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /eslint: 1 error/);
    assert.equal(read(root, 'dist/index.html'), undefined, 'the build never ran');

    // Stylelint alone failing stops it too (its own exit code, 2).
    await turn(lint, root, 'eslint', 'off');
    const styled = build();
    assert.notEqual(styled.status, 0);
    assert.match(styled.stderr, /stylelint: 1 error/);
    assert.equal(read(root, 'dist/index.html'), undefined);
  },
);
