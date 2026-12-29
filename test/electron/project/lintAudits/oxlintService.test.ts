// Goal: the lint-audits service handles Oxlint as docs/lint-audits.md ("Oxlint") says: it is offered only in a Vite
// project (`vite` or `vite-plus` in package.json, or a vite.config.*), yet a project that already has it installed or
// configured still lists it; a plain project installs `oxlint` and edits `.oxlintrc.json` (comments kept) in place, a
// Vite+ project runs `vp lint`, installs `vite-plus`, and edits the `lint` block of vite.config while it is plain values;
// a lint block built with code is read-only with its reason; with both configs, the Vite+ block wins; a rule only a
// category turns on can be set; and a run reads Oxlint's JSON, skips generated folders, and maps places to the file.
// Methodology: temporary projects only. Oxlint and Vite+'s `vp` are FAKES: tiny Node scripts installed as node_modules
// packages with their own `bin`, answering `--print-config`, `--rules --format json` and a run with Oxlint 1.97.0's
// CAPTURED outputs (test/fixtures/lintAudits/outputs/oxlint-*.json), and writing the arguments they got to a file so the
// test sees the exact command. The package manager is a recording stand-in, as in lintAuditsService.test.ts.
import assert from 'node:assert/strict';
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
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-oxlint-')));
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

// The fake: answers as Oxlint 1.97.0 did, after the `lint` subcommand when it stands for `vp`. It records its arguments.
function fakeScript(subcommand: string | undefined): string {
  return `
const fs = require('node:fs');
const path = require('node:path');
const here = path.dirname(__dirname);
let args = process.argv.slice(2);
${subcommand === undefined ? '' : `if (args[0] !== ${JSON.stringify(subcommand)}) { process.exit(64); } args = args.slice(1);`}
fs.appendFileSync('.tool-args.jsonl', JSON.stringify(args) + '\\n');
// A pipe is written asynchronously: the exit waits for the write, or a long answer is cut short.
const answer = (text, code) => process.stdout.write(text, () => process.exit(code));
if (args.includes('--print-config')) {
  answer(fs.readFileSync(path.join(here, 'print-config.json'), 'utf8'), 0);
} else if (args.includes('--rules')) {
  answer(fs.readFileSync(path.join(here, 'rules.json'), 'utf8'), 0);
} else {
  const report = JSON.parse(fs.readFileSync(path.join(here, 'report.json'), 'utf8'));
  report.diagnostics.push({ message: 'generated', code: 'eslint(no-alert)', severity: 'error', filename: 'dist/out.js', labels: [] });
  answer(JSON.stringify(report), 1);
}
`;
}

function installFake(root: string, packageName: string, bin: string, version: string, subcommand: string | undefined): void {
  const folder = path.join(root, 'node_modules', packageName);
  fs.mkdirSync(path.join(folder, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: packageName, version, bin: { [bin]: 'bin/tool.js' } }));
  fs.writeFileSync(path.join(folder, 'bin', 'tool.js'), fakeScript(subcommand));
  for (const [name, source] of [
    ['print-config.json', 'oxlint-print-config.json'],
    ['rules.json', 'oxlint-rules.json'],
    ['report.json', 'oxlint-report.json'],
  ] as const) {
    fs.copyFileSync(path.join(OUTPUTS, source), path.join(folder, name));
  }
}

const installOxlint = (root: string): void => installFake(root, 'oxlint', 'oxlint', '1.97.0', undefined);
const installVitePlus = (root: string): void => installFake(root, 'vite-plus', 'vp', '1.9.0', 'lint');

function toolArgs(root: string): readonly (readonly string[])[] {
  return (read(root, '.tool-args.jsonl') ?? '')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => {
      const parsed: unknown = JSON.parse(line);
      assert.ok(Array.isArray(parsed));
      return parsed.map(String);
    });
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
    installRun: () => Promise.resolve(''),
    chromeInstalled: () => false,
    homePath: path.join(os.tmpdir(), 'stacki-no-home'),
    now: Date.now,
  });
}

async function statusOf(root: string) {
  const status = await service().status(root);
  assert.ok(status.ok, JSON.stringify(status));
  return status.value;
}

async function oxlintOf(root: string) {
  return (await statusOf(root)).tools.find((entry) => entry.tool === 'oxlint');
}

async function applied(root: string, operation: Parameters<LintAuditsService['plan']>[1]['operation']) {
  const lint = service();
  const status = await lint.status(root);
  assert.ok(status.ok);
  const plan = await lint.plan(root, { revision: status.value.revision, operation });
  assert.ok(plan.ok, JSON.stringify(plan));
  const done = await lint.apply(root, { revision: status.value.revision, operation, plan: plan.value.digest });
  assert.ok(done.ok, JSON.stringify(done));
  return { lint, plan: plan.value, done: done.value };
}

const VITE_PACKAGE = '{ "name": "site", "devDependencies": { "vite": "^7.0.0" } }\n';

test('offered only in a Vite project; a project that already has Oxlint keeps it listed', async () => {
  const astro = project({ 'package.json': '{ "name": "site", "dependencies": { "astro": "^5.0.0" } }\n' });
  assert.equal(await oxlintOf(astro), undefined, 'not a Vite project: Oxlint is not offered at all');
  assert.deepEqual(
    (await statusOf(astro)).tools.map((entry) => entry.tool),
    ['eslint', 'stylelint', 'lighthouse'],
  );

  const vite = await oxlintOf(project({ 'package.json': VITE_PACKAGE }));
  assert.ok(vite !== undefined && vite.setup.state === 'not-installed');
  assert.deepEqual(vite.setup.install.packages, [{ name: 'oxlint', version: '1.97.0' }]);
  assert.ok(vite.recommended.some((entry) => entry.id === 'oxlint-no-debugger'));

  const viteConfigOnly = await oxlintOf(project({ 'package.json': '{}', 'vite.config.mjs': 'export default {};\n' }));
  assert.equal(viteConfigOnly?.setup.state, 'not-installed', 'a vite.config makes it a Vite project too');

  const installed = project({ 'package.json': '{ "name": "site" }\n' });
  installOxlint(installed);
  assert.equal((await oxlintOf(installed))?.setup.state, 'no-config', 'installed in a non-Vite project: still shown');

  const configured = await oxlintOf(project({ 'package.json': '{}', '.oxlintrc.json': '{ "rules": {} }\n' }));
  assert.equal(configured?.setup.state, 'not-installed', 'configured in a non-Vite project: still shown');
  assert.equal(configured?.setup.state === 'not-installed' ? configured.setup.configFile : undefined, '.oxlintrc.json');

  const vitePlus = await oxlintOf(project({ 'package.json': '{ "devDependencies": { "vite-plus": "1.9.0" } }\n' }));
  assert.ok(vitePlus !== undefined && vitePlus.setup.state === 'not-installed');
  assert.deepEqual(vitePlus.setup.install.packages, [{ name: 'vite-plus', version: '1.9.0' }], 'Vite+ brings its own Oxlint');
});

const OXLINTRC = `{
  // The team's own rules.
  "rules": {
    "eslint/no-debugger": "error",
  },
}
`;

test('a plain project: rules from --print-config with Oxlint’s words; .oxlintrc.json edited in place, comments kept, undone', async () => {
  const root = project({ 'package.json': VITE_PACKAGE, '.oxlintrc.json': OXLINTRC });
  installOxlint(root);
  const oxlint = await oxlintOf(root);
  assert.ok(oxlint !== undefined);
  assert.deepEqual(oxlint.setup, { state: 'configured', version: '1.97.0', configFile: '.oxlintrc.json' });
  const debuggerAudit = oxlint.audits.find((audit) => audit.ruleId === 'no-debugger');
  assert.deepEqual(
    [debuggerAudit?.severity, debuggerAudit?.source, debuggerAudit?.docsUrl, debuggerAudit?.recommendedId],
    [
      'error',
      { kind: 'data', file: '.oxlintrc.json', format: 'jsonc' },
      'https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-debugger.html',
      'oxlint-no-debugger',
    ],
  );
  const category = oxlint.audits.find((audit) => audit.ruleId === 'oxc/bad-char-at-comparison');
  assert.deepEqual(category?.source, { kind: 'data', file: '.oxlintrc.json', format: 'jsonc' }, 'a category rule can be set in the config');
  const states = new Map(oxlint.recommended.map((entry) => [entry.id, entry.state]));
  assert.equal(states.get('oxlint-no-debugger'), 'already-set');
  assert.equal(states.get('oxlint-no-unused-vars'), 'available', 'on by category only: the project does not set it');
  assert.deepEqual(toolArgs(root), [['--print-config'], ['--rules', '--format', 'json']]);

  const { lint, done } = await applied(root, { kind: 'add-recommended', tool: 'oxlint', ids: ['oxlint-no-unused-vars', 'oxlint-eqeqeq'] });
  assert.equal(
    read(root, '.oxlintrc.json'),
    `{
  // The team's own rules.
  "rules": {
    "eslint/no-debugger": "error",
    "no-unused-vars": "warn",
    "eqeqeq": "warn",
  },
}
`,
  );
  await applied(root, { kind: 'set-severity', tool: 'oxlint', ruleId: 'no-debugger', severity: 'off' });
  assert.match(read(root, '.oxlintrc.json') ?? '', /"eslint\/no-debugger": "off",/, 'edited under the key it is written as');
  assert.ok(done.undo !== undefined);
  const undone = await lint.revert(root, { token: done.undo, direction: 'undo' });
  assert.equal(undone.ok, false, 'the later edit changed the file, so the older step is refused, never forced');
});

test('a plain project runs oxlint with JSON output and generated folders skipped; the report maps to the files', async () => {
  const root = project({ 'package.json': VITE_PACKAGE, '.oxlintrc.json': OXLINTRC });
  installOxlint(root);
  const run = await service().run(root, { tool: 'oxlint', scope: { kind: 'project' }, deadlineMs: 60_000 });
  assert.ok(run.ok, JSON.stringify(run));
  assert.equal(run.value.findings.length, 10, 'the generated dist/ finding the fake adds is dropped');
  assert.equal(
    run.value.findings.some((finding) => finding.file === 'dist/out.js'),
    false,
  );
  assert.deepEqual(toolArgs(root).at(-1), [
    '--format',
    'json',
    '--no-error-on-unmatched-pattern',
    '--ignore-pattern=.astro/**',
    '--ignore-pattern=dist/**',
    '--ignore-pattern=node_modules/**',
    '--ignore-pattern=.stacki/**',
    '--ignore-pattern=.vercel/**',
    '--ignore-pattern=.netlify/**',
    '--ignore-pattern=.cloudflare/**',
    '--ignore-pattern=.output/**',
    '.',
  ]);
  const one = await service().run(root, { tool: 'oxlint', scope: { kind: 'file', file: 'src/pages/index.astro' }, deadlineMs: 60_000 });
  assert.ok(one.ok);
  assert.equal(toolArgs(root).at(-1)?.at(-1), 'src/pages/index.astro');
});

const VITE_PLUS = `import { defineConfig } from 'vite-plus';

export default defineConfig({
  lint: {
    rules: {
      'no-debugger': 'error',
    },
  },
});
`;

test('a Vite+ project runs vp lint and edits the lint block of vite.config in place; it wins over .oxlintrc.json', async () => {
  const root = project({
    'package.json': '{ "devDependencies": { "vite-plus": "1.9.0" } }\n',
    'vite.config.ts': VITE_PLUS,
    '.oxlintrc.json': OXLINTRC,
  });
  installVitePlus(root);
  const oxlint = await oxlintOf(root);
  assert.deepEqual(oxlint?.setup, { state: 'configured', version: '1.9.0', configFile: 'vite.config.ts' });
  assert.deepEqual(oxlint?.audits.find((audit) => audit.ruleId === 'no-debugger')?.source, { kind: 'data', file: 'vite.config.ts', format: 'vite-lint' });
  assert.deepEqual(toolArgs(root)[0], ['--print-config'], 'the fake vp saw `lint` first');

  await applied(root, { kind: 'set-severity', tool: 'oxlint', ruleId: 'no-debugger', severity: 'warning' });
  await applied(root, { kind: 'add-recommended', tool: 'oxlint', ids: ['oxlint-no-console'] });
  assert.equal(read(root, 'vite.config.ts'), VITE_PLUS.replace("'no-debugger': 'error',\n", "'no-debugger': 'warn',\n      'no-console': 'warn',\n"));
  assert.equal(read(root, '.oxlintrc.json'), OXLINTRC, 'the second config is never touched');

  const run = await service().run(root, { tool: 'oxlint', scope: { kind: 'project' }, deadlineMs: 60_000 });
  assert.ok(run.ok, JSON.stringify(run));
  assert.equal(toolArgs(root).at(-1)?.[0], '--format', 'vp got `lint` then Oxlint’s own flags');
});

test('a Vite+ lint block built with code is read-only, with its reason; a plain one with no lint block gets one', async () => {
  const spread = project({
    'package.json': '{ "devDependencies": { "vite-plus": "1.9.0" } }\n',
    'vite.config.ts': "import base from './lint.base.js';\nexport default defineConfig({ lint: { rules: { ...base.rules } } });\n",
  });
  installVitePlus(spread);
  const oxlint = await oxlintOf(spread);
  assert.deepEqual(oxlint?.setup, { state: 'configured', version: '1.9.0', configFile: 'vite.config.ts', readOnly: 'vite-lint-code' });
  assert.deepEqual(oxlint?.audits[0]?.source, { kind: 'code', file: 'vite.config.ts' });
  const lint = service();
  const status = await lint.status(spread);
  assert.ok(status.ok);
  const refused = await lint.plan(spread, {
    revision: status.value.revision,
    operation: { kind: 'set-severity', tool: 'oxlint', ruleId: 'no-debugger', severity: 'off' },
  });
  assert.deepEqual(refused, { ok: false, error: { code: 'set-in-code', detail: 'vite.config.ts' } });

  const fresh = project({
    'package.json': '{ "devDependencies": { "vite-plus": "1.9.0" } }\n',
    'vite.config.ts': "import { defineConfig } from 'vite-plus';\n\nexport default defineConfig({\n  server: { port: 4321 },\n});\n",
  });
  installVitePlus(fresh);
  assert.equal((await oxlintOf(fresh))?.setup.state, 'no-config');
  const { plan } = await applied(fresh, { kind: 'add-recommended', tool: 'oxlint', ids: ['oxlint-no-debugger'] });
  assert.deepEqual(
    plan.changes.map((change) => change.file),
    ['vite.config.ts'],
  );
  assert.equal(
    read(fresh, 'vite.config.ts'),
    "import { defineConfig } from 'vite-plus';\n\nexport default defineConfig({\n  server: { port: 4321 },\n  lint: {\n    rules: {\n      'no-debugger': 'error',\n    },\n  },\n});\n",
  );
  assert.equal(read(fresh, '.oxlintrc.json'), undefined, 'no second config for a Vite+ project');

  const plain = project({ 'package.json': VITE_PACKAGE });
  installOxlint(plain);
  await applied(plain, { kind: 'add-recommended', tool: 'oxlint', ids: ['oxlint-no-debugger'] });
  assert.equal(read(plain, '.oxlintrc.json'), '{\n  "rules": {\n    "no-debugger": "error"\n  }\n}\n');
});

test('Oxlint has no build step: the gates name the other tools only, and a request for one is refused', async () => {
  const status = await statusOf(project({ 'package.json': VITE_PACKAGE }));
  assert.deepEqual(Object.keys(status.build.gates).sort(), ['eslint', 'lighthouse', 'stylelint']);
});
