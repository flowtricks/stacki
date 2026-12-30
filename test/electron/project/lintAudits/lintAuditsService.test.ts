// Goal: the lint-audits service does what docs/lint-audits.md promises on a real project folder: it reports each setup
// state (not installed, no config, configured, needs wiring, needs Chrome, config error); it plans every change as a
// dry run, writes it only on apply (and only the plan the person saw), undoes and redoes it byte for byte; it edits a
// JSON, YAML or package.json config in place without touching anything else; it never rewrites a config written as
// code unless the wiring was approved, and then only by the lines it showed; it never replaces a rule the project
// already sets; it installs only on apply, through the safe installer, with the exact pinned packages; and a run of a
// tool reads its JSON, is stopped by a newer run of the same tool (whose late answer is dropped) or by cancel.
// Methodology: temporary projects only (never a real site, never a browser). Each tool is a FAKE: a tiny Node script
// installed as node_modules/<package> with its own `bin`, answering `--print-config` and a run with the canned outputs
// in test/fixtures/lintAudits/outputs (ESLint's captured from ESLint 10.16.0, the others hand-written from the tools'
// documented shapes). The fake ESLint also has the API entry Stacki's describe step imports. Chrome is a switch on the
// host; the package manager is a recording stand-in that writes the packages it was asked for.
import { LINT_GENERATED_GLOBS } from '#dist/shared/properties/lintAudits/lintGenerated.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LintAuditsService } from '#dist/electron/project/lintAudits/lintAuditsService.js';
import { editLintConfigText } from '#dist/electron/properties/lintAudits/lintConfigText.js';
import { silencedText } from '#dist/electron/properties/lintAudits/lintSilenceWrite.js';
import { err, ok } from '#dist/shared/core/result.js';
import { holdTemporary } from '../../../helpers/heldFolder.ts';

const OUTPUTS = path.join(process.cwd(), 'test/fixtures/lintAudits/outputs');
const FLAT_FIXTURE = path.join(process.cwd(), 'test/fixtures/lintAudits/eslint-flat');

function project(files: Readonly<Record<string, string>>, prefix = 'stacki-lint-audits-'): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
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

function canned(name: string): string {
  return fs.readFileSync(path.join(OUTPUTS, name), 'utf8');
}

/** Installs a stand-in tool: package.json with a bin, the bin script, and its canned answers beside it. */
function installFake(root: string, packageName: string, bin: string, version: string, script: string, extra: Readonly<Record<string, string>> = {}): void {
  const folder = path.join(root, 'node_modules', ...packageName.split('/'));
  fs.mkdirSync(path.join(folder, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: packageName, version, bin: { [bin]: 'bin/tool.js' }, main: 'lib/api.js' }));
  fs.writeFileSync(path.join(folder, 'bin', 'tool.js'), script);
  for (const [name, text] of Object.entries(extra)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
}

// The fake ESLint: `--print-config` answers the captured config; a run answers the captured report (its `<root>` made
// this project) and exits 1 as ESLint does when it found problems. A `slow` file in the project makes a run wait, and
// `broken` makes `--print-config` fail the way a config with a syntax error does.
const FAKE_ESLINT = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const here = path.dirname(__dirname);
if (args.includes('--print-config')) {
  if (fs.existsSync('broken')) { process.stderr.write('Oops! Something went wrong: SyntaxError in ' + process.cwd() + '/eslint.config.mjs\\n'); process.exit(2); }
  process.stdout.write(fs.readFileSync(path.join(here, 'print-config.json'), 'utf8'));
  process.exit(0);
}
const answer = () => {
  // The folder as JSON writes it: a Windows path's backslashes (and a quote anywhere) are escaped, as ESLint escapes them.
  process.stdout.write(fs.readFileSync(path.join(here, 'report.json'), 'utf8').split('<root>').join(JSON.stringify(process.cwd()).slice(1, -1)));
  process.exit(1);
};
if (fs.existsSync('slow')) { setTimeout(answer, 20000); } else { answer(); }
`;

// The API entry the describe step imports: rule meta from the captured describe output.
const FAKE_ESLINT_API = `
const fs = require('node:fs');
const path = require('node:path');
const described = JSON.parse(fs.readFileSync(path.join(path.dirname(__dirname), 'describe.json'), 'utf8'));
class ESLint {
  async calculateConfigForFile() {
    const rules = {};
    const plugin = { rules: {} };
    for (const [id, meta] of Object.entries(described)) {
      rules[id] = 'error';
      plugin.rules[id] = { meta: { docs: { description: meta.description, url: meta.url }, fixable: meta.fixable } };
    }
    return { rules, plugins: { '@': plugin } };
  }
}
module.exports = { ESLint };
`;

const FAKE_STYLELINT = `
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const here = path.dirname(__dirname);
if (args.includes('--print-config')) {
  process.stdout.write(fs.readFileSync(path.join(here, 'print-config.json'), 'utf8'));
  process.exit(0);
}
const output = args[args.indexOf('--output-file') + 1];
fs.writeFileSync(output, fs.readFileSync(path.join(here, 'report.json'), 'utf8').split('<root>').join(JSON.stringify(process.cwd()).slice(1, -1)));
process.exit(2);
`;

const FAKE_LHCI = `
const fs = require('node:fs');
const path = require('node:path');
const here = path.dirname(__dirname);
if (process.argv[2] !== 'autorun') { process.exit(64); }
fs.mkdirSync('.lighthouseci', { recursive: true });
fs.writeFileSync('.lighthouseci/arguments.json', JSON.stringify(process.argv.slice(2)));
fs.writeFileSync('.lighthouseci/lhr-1700000000000.json', fs.readFileSync(path.join(here, 'lhr.json'), 'utf8'));
fs.writeFileSync('.lighthouseci/assertion-results.json', fs.readFileSync(path.join(here, 'assertions.json'), 'utf8'));
process.exit(1);
`;

function installEslint(root: string): void {
  installFake(root, 'eslint', 'eslint', '10.16.0', FAKE_ESLINT, {
    'print-config.json': canned('eslint-print-config.json'),
    'report.json': canned('eslint-report.json'),
    'describe.json': canned('eslint-describe.json'),
    'lib/api.js': FAKE_ESLINT_API,
  });
}

function installStylelint(root: string): void {
  installFake(root, 'stylelint', 'stylelint', '18.2.0', FAKE_STYLELINT, {
    'print-config.json': canned('stylelint-print-config.json'),
    'report.json': canned('stylelint-report.json'),
  });
}

function installLhci(root: string): void {
  installFake(root, '@lhci/cli', 'lhci', '0.16.1', FAKE_LHCI, {
    'lhr.json': canned('lighthouse-lhr.json'),
    'assertions.json': canned('lighthouse-assertion-results.json'),
  });
}

/** A text port with the app's rules (textSteps.ts): write only while the file holds `before`; create only where none is. */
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

interface InstallCall {
  readonly program: string;
  readonly args: readonly string[];
}

function service(options: { readonly chrome?: boolean; readonly installs?: InstallCall[] } = {}) {
  const installs = options.installs ?? [];
  return new LintAuditsService({
    nodeBin: () => process.execPath,
    port: filePort,
    editData: editLintConfigText,
    silenceText: silencedText,
    // The stand-in package manager: records the command and "installs" each named package.
    installRun: (program, args, cwd) => {
      installs.push({ program, args });
      for (const target of args.filter((argument) => /^(@[^@/]+\/)?[^@/-][^@]*@\d/.test(argument))) {
        const at = target.lastIndexOf('@');
        const name = target.slice(0, at);
        const folder = path.join(cwd, 'node_modules', ...name.split('/'));
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name, version: target.slice(at + 1) }));
      }
      return Promise.resolve('');
    },
    chromeInstalled: () => options.chrome ?? false,
    homePath: path.join(os.tmpdir(), 'stacki-no-home'),
    now: Date.now,
  });
}

async function statusOf(lint: LintAuditsService, root: string) {
  const status = await lint.status(root);
  assert.ok(status.ok, JSON.stringify(status));
  return status.value;
}

function toolOf(status: Awaited<ReturnType<typeof statusOf>>, tool: 'eslint' | 'stylelint' | 'lighthouse') {
  const found = status.tools.find((entry) => entry.tool === tool);
  assert.ok(found !== undefined);
  return found;
}

test('setup states: not installed (with the install plan), no config, needs Chrome, config error', async () => {
  const lint = service();
  const bare = project({ 'package.json': '{ "name": "site" }\n' });
  const nothing = await statusOf(lint, bare);
  for (const tool of nothing.tools) {
    assert.equal(tool.setup.state, 'not-installed', tool.tool);
    assert.equal(
      tool.recommended.every((entry) => entry.state === 'available'),
      true,
    );
  }
  const eslintSetup = toolOf(nothing, 'eslint').setup;
  assert.ok(eslintSetup.state === 'not-installed');
  assert.deepEqual(eslintSetup.install.packages, [{ name: 'eslint', version: '10.16.0' }]);
  assert.equal(eslintSetup.install.command, 'npm install eslint@10.16.0 --save-dev --save-exact --no-audit --no-fund --ignore-scripts');

  installEslint(bare);
  assert.equal(toolOf(await statusOf(lint, bare), 'eslint').setup.state, 'no-config');

  const lighthouse = project({
    'package.json': '{}',
    'lighthouserc.json': '{ "ci": { "assert": { "assertions": { "categories:seo": ["error", { "minScore": 0.9 }] } } } }\n',
  });
  installLhci(lighthouse);
  const measured = toolOf(await statusOf(lint, lighthouse), 'lighthouse');
  assert.equal(measured.setup.state, 'needs-chrome');
  assert.deepEqual(
    measured.audits.map((audit) => [audit.ruleId, audit.severity, audit.category, audit.icon, audit.source.kind, audit.recommendedId]),
    [['categories:seo', 'error', 'seo', 'tag', 'data', 'seo-score']],
  );
  assert.equal(toolOf(await statusOf(service({ chrome: true }), lighthouse), 'lighthouse').setup.state, 'configured');

  const broken = project({ 'package.json': '{}', 'eslint.config.mjs': 'export default [;\n', broken: '' });
  installEslint(broken);
  const failed = toolOf(await statusOf(lint, broken), 'eslint').setup;
  assert.equal(failed.state, 'config-error');
  assert.ok(failed.state === 'config-error');
  assert.match(failed.detail, /SyntaxError in eslint\.config\.mjs/, 'the project path is taken out of the complaint');
});

test('a configured ESLint lists its rules with the tool’s own words, derived category, icon and priority', async () => {
  const root = project({
    'package.json': read(FLAT_FIXTURE, 'package.json') ?? '',
    'eslint.config.mjs': read(FLAT_FIXTURE, 'eslint.config.mjs.txt') ?? '',
    'src/app.js': read(FLAT_FIXTURE, 'src/app.js.txt') ?? '',
  });
  installEslint(root);
  const eslint = toolOf(await statusOf(service(), root), 'eslint');
  assert.equal(eslint.setup.state, 'configured');
  const console = eslint.audits.find((audit) => audit.ruleId === 'no-console');
  assert.deepEqual(console, {
    tool: 'eslint',
    ruleId: 'no-console',
    severity: 'warning',
    enabled: true,
    options: [{}],
    source: { kind: 'code', file: 'eslint.config.mjs' },
    category: 'code',
    icon: 'braces',
    priority: 'medium',
    title: 'Disallow the use of `console`',
    docsUrl: 'https://eslint.org/docs/latest/rules/no-console',
    fixable: false,
    recommendedId: 'no-console',
  });
  assert.equal(eslint.audits.find((audit) => audit.ruleId === 'eqeqeq')?.fixable, true);
  // The project's own no-console is "already set", with its severity; it is never offered to replace.
  assert.deepEqual(
    eslint.recommended.filter((entry) => entry.state === 'already-set').map((entry) => [entry.id, entry.currentSeverity]),
    [['no-console', 'warning']],
  );
});

test('needs wiring: a flat config written as code is untouched until the person approves the exact lines', async () => {
  const configText = read(FLAT_FIXTURE, 'eslint.config.mjs.txt') ?? '';
  const root = project({ 'package.json': '{}', 'eslint.config.mjs': configText });
  installEslint(root);
  const lint = service();
  const before = await statusOf(lint, root);
  const operation = { kind: 'add-recommended', tool: 'eslint', ids: ['no-console', 'no-browser-dialogs', 'no-debugger'] } as const;
  const planned = await lint.plan(root, { revision: before.revision, operation });
  assert.ok(planned.ok);
  assert.deepEqual(planned.value.skipped, [{ ruleId: 'no-console', reason: 'already-set', severity: 'warning' }]);
  assert.deepEqual(
    planned.value.changes.map((change) => [change.file, change.created]),
    [
      ['eslint.stacki.json', true],
      ['eslint.stacki.mjs', true],
    ],
  );
  const wiring = planned.value.wiring;
  assert.ok(wiring !== undefined);
  assert.equal(wiring.mode, 'apply');
  assert.equal(wiring.file, 'eslint.config.mjs');
  assert.equal(wiring.change?.added[0], "import stackiAudits from './eslint.stacki.mjs';", 'the import line, shown before it is written');
  assert.ok(wiring.change?.added.includes('  ...stackiAudits,'), 'and the entry, last in the list');
  assert.equal(read(root, 'eslint.stacki.json'), undefined, 'a plan writes nothing');

  // Applied without the approval: Stacki's files are written, the person's config is not.
  const applied = await lint.apply(root, { revision: before.revision, operation, plan: planned.value.digest });
  assert.ok(applied.ok, JSON.stringify(applied));
  assert.equal(read(root, 'eslint.config.mjs'), configText);
  assert.deepEqual(JSON.parse(read(root, 'eslint.stacki.json') ?? ''), { rules: { 'no-alert': 'error', 'no-debugger': 'error' } });
  const waiting = toolOf(applied.value.status, 'eslint');
  assert.equal(waiting.setup.state, 'needs-wiring');
  assert.ok(waiting.setup.state === 'needs-wiring');
  assert.equal(waiting.setup.wiring.mode, 'apply');
  assert.equal(
    waiting.audits.find((audit) => audit.ruleId === 'no-alert')?.source.kind,
    'stacki',
    'rules written in the include are listed even before the tool reads them',
  );

  // Approved: exactly the two lines are added, and every byte of the person's own config stays.
  const next = await lint.plan(root, { revision: applied.value.status.revision, operation: { kind: 'add-recommended', tool: 'eslint', ids: ['no-eval'] } });
  assert.ok(next.ok);
  const wired = await lint.apply(root, {
    revision: applied.value.status.revision,
    operation: { kind: 'add-recommended', tool: 'eslint', ids: ['no-eval'] },
    plan: next.value.digest,
    wiring: 'approved',
  });
  assert.ok(wired.ok, JSON.stringify(wired));
  const after = read(root, 'eslint.config.mjs') ?? '';
  assert.match(after, /^import stackiAudits from '\.\/eslint\.stacki\.mjs';\n\n/);
  assert.match(after, /  \},\n  \.\.\.stackiAudits,\n\];\n$/);
  assert.equal(after, `import stackiAudits from './eslint.stacki.mjs';\n\n${configText.replace(/\n\];\n$/, '\n  ...stackiAudits,\n];\n')}`);
  const removedLines = configText.split('\n').filter((line) => !after.split('\n').includes(line));
  assert.deepEqual(removedLines, [], 'no line of the person’s config was rewritten');
  assert.equal(toolOf(wired.value.status, 'eslint').setup.state, 'configured');

  // Undo puts back every file, the config included, byte for byte; redo writes them again.
  assert.ok(wired.value.undo !== undefined);
  const undone = await lint.revert(root, { token: wired.value.undo, direction: 'undo' });
  assert.ok(undone.ok);
  assert.equal(read(root, 'eslint.config.mjs'), configText);
  assert.deepEqual(JSON.parse(read(root, 'eslint.stacki.json') ?? ''), { rules: { 'no-alert': 'error', 'no-debugger': 'error' } });
  const redone = await lint.revert(root, { token: wired.value.undo, direction: 'redo' });
  assert.ok(redone.ok);
  assert.equal(read(root, 'eslint.config.mjs'), after);
});

test('renaming writes only .stacki/audit-names.json, even for a rule set in code; clearing removes it; undo restores', async () => {
  const configText = read(FLAT_FIXTURE, 'eslint.config.mjs.txt') ?? '';
  const root = project({ 'package.json': '{}', 'eslint.config.mjs': configText });
  installEslint(root);
  const lint = service();
  const status = await statusOf(lint, root);
  const file = '.stacki/audit-names.json';
  const nameOf = (value: typeof status): string | undefined => toolOf(value, 'eslint').audits.find((audit) => audit.ruleId === 'no-console')?.name;
  assert.equal(nameOf(status), undefined);

  const operation = { kind: 'set-name', tool: 'eslint', ruleId: 'no-console', name: 'No stray logging' } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok, JSON.stringify(planned));
  assert.deepEqual(
    planned.value.changes.map((change) => [change.file, change.created]),
    [[file, true]],
  );
  assert.equal(read(root, file), undefined, 'a plan writes nothing');
  const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
  assert.ok(applied.ok, JSON.stringify(applied));
  assert.deepEqual(JSON.parse(read(root, file) ?? ''), { version: 1, names: { eslint: { 'no-console': 'No stray logging' } } });
  assert.equal(read(root, 'eslint.config.mjs'), configText, 'the config is never touched');
  assert.equal(nameOf(applied.value.status), 'No stray logging');
  const again = await lint.plan(root, { revision: applied.value.status.revision, operation });
  assert.ok(!again.ok);
  assert.equal(again.error.code, 'nothing-to-do');

  const cleared = { kind: 'set-name', tool: 'eslint', ruleId: 'no-console' } as const;
  const clearing = await lint.plan(root, { revision: applied.value.status.revision, operation: cleared });
  assert.ok(clearing.ok);
  const removed = await lint.apply(root, { revision: applied.value.status.revision, operation: cleared, plan: clearing.value.digest });
  assert.ok(removed.ok, JSON.stringify(removed));
  assert.equal(read(root, file), undefined, 'no name left, no file');
  assert.equal(nameOf(removed.value.status), undefined);
  assert.ok(removed.value.undo !== undefined);
  const undone = await lint.revert(root, { token: removed.value.undo, direction: 'undo' });
  assert.ok(undone.ok);
  assert.equal(nameOf(undone.value.status), 'No stray logging');

  // A file Stacki cannot read renames nothing, and is never written over.
  fs.writeFileSync(path.join(root, file), '{ "version": 1,\n');
  const broken = await statusOf(lint, root);
  assert.equal(nameOf(broken), undefined);
  const refused = await lint.plan(root, { revision: broken.revision, operation });
  assert.ok(!refused.ok);
  assert.deepEqual(refused.error, { code: 'unreadable', detail: file });
  assert.equal(read(root, file), '{ "version": 1,\n');
});

test('JSON, YAML and package.json configs are edited in place: only the rule entry changes; undo restores the bytes', async () => {
  const yaml = '# House style.\ndefaultSeverity: warning\nrules:\n  color-named: never # brand colors only\n  selector-max-id: 0\n';
  const cases: readonly (readonly [string, string, string])[] = [
    ['.stylelintrc.json', '{\n  "defaultSeverity": "warning",\n  "rules": {\n    "color-named": "never",\n    "selector-max-id": 0\n  }\n}\n', 'json'],
    ['.stylelintrc.yaml', yaml, 'yaml'],
    ['package.json', '{\n  "name": "site",\n  "stylelint": {\n    "rules": { "color-named": "never", "selector-max-id": 0 }\n  }\n}\n', 'package'],
  ];
  for (const [file, text, kind] of cases) {
    const root = project({ ...(file === 'package.json' ? {} : { 'package.json': '{}' }), [file]: text });
    installStylelint(root);
    const lint = service();
    const status = await statusOf(lint, root);
    const audit = toolOf(status, 'stylelint').audits.find((entry) => entry.ruleId === 'selector-max-id');
    assert.equal(audit?.source.kind, 'data', kind);
    const operation = { kind: 'set-severity', tool: 'stylelint', ruleId: 'selector-max-id', severity: 'error' } as const;
    const planned = await lint.plan(root, { revision: status.revision, operation });
    assert.ok(planned.ok, kind);
    assert.equal(planned.value.wiring, undefined, kind);
    assert.equal(planned.value.changes.length, 1);
    const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
    assert.ok(applied.ok, kind);
    const after = read(root, file) ?? '';
    // Every byte before the rule is the person's, untouched; the rule now says its severity.
    const key = kind === 'yaml' ? 'selector-max-id:' : '"selector-max-id"';
    assert.equal(after.slice(0, after.indexOf(key)), text.slice(0, text.indexOf(key)), kind);
    const written = toolOf(applied.value.status, 'stylelint').audits.find((entry) => entry.ruleId === 'selector-max-id');
    assert.equal(written?.source.kind, 'data', kind);
    if (kind === 'yaml') {
      assert.match(after, /^# House style\.\n/);
      assert.match(after, /color-named: never # brand colors only/);
    }
    assert.ok(applied.value.undo !== undefined);
    const undone = await lint.revert(root, { token: applied.value.undo, direction: 'undo' });
    assert.ok(undone.ok, kind);
    assert.equal(read(root, file), text, kind);
  }
});

test('Lighthouse CI data config: recommended assertions written in place; one already set is never replaced', async () => {
  const text =
    '{\n  "ci": {\n    "collect": { "staticDistDir": "dist" },\n    "assert": {\n      "assertions": {\n        "categories:seo": ["warn", { "minScore": 0.5 }]\n      }\n    }\n  }\n}\n';
  const root = project({ 'package.json': '{}', 'lighthouserc.json': text });
  installLhci(root);
  const lint = service({ chrome: true });
  const status = await statusOf(lint, root);
  const operation = { kind: 'add-recommended', tool: 'lighthouse', ids: ['seo-score', 'largest-paint'] } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok);
  assert.deepEqual(planned.value.skipped, [{ ruleId: 'categories:seo', reason: 'already-set', severity: 'warning' }]);
  const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
  assert.ok(applied.ok);
  const written: unknown = JSON.parse(read(root, 'lighthouserc.json') ?? '');
  assert.deepEqual(written, {
    ci: {
      collect: { staticDistDir: 'dist' },
      assert: { assertions: { 'categories:seo': ['warn', { minScore: 0.5 }], 'largest-contentful-paint': ['warn', { maxNumericValue: 2500 }] } },
    },
  });
  assert.match(read(root, 'lighthouserc.json') ?? '', /^\{\n  "ci": \{\n    "collect": \{ "staticDistDir": "dist" \},/);
});

test('chosen severities: each tool plans, writes, undoes and redoes the severity the person picked', async () => {
  const cases = [
    {
      tool: 'eslint',
      files: { 'package.json': '{}' },
      install: installEslint,
      ids: ['no-browser-dialogs', 'no-debugger'],
      severities: { 'no-browser-dialogs': 'warning' },
      file: 'eslint.stacki.json',
      shown: '"no-alert": "warn"',
      written: { rules: { 'no-alert': 'warn', 'no-debugger': 'error' } },
      chrome: false,
    },
    {
      tool: 'stylelint',
      files: { 'package.json': '{}', '.stylelintrc.json': '{ "extends": ["./stylelint.stacki.json"] }\n' },
      install: installStylelint,
      // The fake's printed config has `defaultSeverity: warning`, so a rule chosen as error says so in its entry.
      ids: ['no-important'],
      severities: { 'no-important': 'error' },
      file: 'stylelint.stacki.json',
      shown: '"severity": "error"',
      written: {
        ignoreFiles: LINT_GENERATED_GLOBS,
        overrides: [{ files: ['**/*.astro', '**/*.html'], customSyntax: 'postcss-html' }],
        rules: { 'declaration-no-important': [true, { severity: 'error' }] },
      },
      chrome: false,
    },
    {
      tool: 'lighthouse',
      files: { 'package.json': '{}', 'lighthouserc.json': '{\n  "ci": {\n    "assert": {\n      "assertions": {}\n    }\n  }\n}\n' },
      install: installLhci,
      ids: ['largest-paint'],
      severities: { 'largest-paint': 'error' },
      file: 'lighthouserc.json',
      shown: '"error",',
      written: { ci: { assert: { assertions: { 'largest-contentful-paint': ['error', { maxNumericValue: 2500 }] } } } },
      chrome: true,
    },
  ] as const;
  for (const entry of cases) {
    const root = project(entry.files);
    entry.install(root);
    const lint = service({ chrome: entry.chrome });
    const status = await statusOf(lint, root);
    const before = read(root, entry.file);
    const operation = { kind: 'add-recommended', tool: entry.tool, ids: entry.ids, severities: entry.severities } as const;
    const planned = await lint.plan(root, { revision: status.revision, operation });
    assert.ok(planned.ok, `${entry.tool}: ${JSON.stringify(planned)}`);
    assert.deepEqual(planned.value.operation, operation, `${entry.tool}: the plan carries the choices`);
    const lines = planned.value.changes.filter((change) => change.file === entry.file).flatMap((change) => change.added);
    assert.ok(
      lines.some((line) => line.includes(entry.shown)),
      `${entry.tool}: the dry run shows the chosen severity (${lines.join(' | ')})`,
    );
    assert.equal(read(root, entry.file), before, `${entry.tool}: a plan writes nothing`);
    const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
    assert.ok(applied.ok, `${entry.tool}: ${JSON.stringify(applied)}`);
    assert.deepEqual(JSON.parse(read(root, entry.file) ?? ''), entry.written, entry.tool);
    const after = read(root, entry.file);
    assert.ok(applied.value.undo !== undefined);
    const undone = await lint.revert(root, { token: applied.value.undo, direction: 'undo' });
    assert.ok(undone.ok, entry.tool);
    assert.equal(read(root, entry.file), before, `${entry.tool}: undo restores the bytes`);
    const redone = await lint.revert(root, { token: applied.value.undo, direction: 'redo' });
    assert.ok(redone.ok, entry.tool);
    assert.equal(read(root, entry.file), after, `${entry.tool}: redo writes the chosen severity again`);
  }
});

test('an apply runs only the plan the person saw, on the files they saw', async () => {
  const root = project({ 'package.json': '{}', '.stylelintrc.json': '{ "rules": { "color-named": "never" } }\n' });
  installStylelint(root);
  const lint = service();
  const status = await statusOf(lint, root);
  const operation = { kind: 'add-recommended', tool: 'stylelint', ids: ['no-important'] } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok);
  assert.deepEqual(await lint.apply(root, { revision: status.revision, operation, plan: 'f'.repeat(64) }), { ok: false, error: { code: 'plan-changed' } });
  fs.writeFileSync(path.join(root, '.stylelintrc.json'), '{ "rules": {} }\n');
  assert.deepEqual(await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest }), { ok: false, error: { code: 'changed' } });
  assert.equal(read(root, 'stylelint.stacki.json'), undefined);
  assert.deepEqual(await lint.revert(root, { token: '00000000-0000-4000-8000-000000000000', direction: 'undo' }), { ok: false, error: { code: 'undo-gone' } });
});

test('a rule set in code is refused, not rewritten', async () => {
  const root = project({ 'package.json': '{}', 'eslint.config.mjs': read(FLAT_FIXTURE, 'eslint.config.mjs.txt') ?? '' });
  installEslint(root);
  const lint = service();
  const status = await statusOf(lint, root);
  const refused = await lint.plan(root, { revision: status.revision, operation: { kind: 'set-severity', tool: 'eslint', ruleId: 'eqeqeq', severity: 'off' } });
  assert.deepEqual(refused, { ok: false, error: { code: 'set-in-code', detail: 'eslint.config.mjs' } });
});

test('install: a plan names the exact packages; only an apply runs the project’s package manager, scripts blocked', async () => {
  const root = project({ 'package.json': '{\n  "name": "site",\n  "devDependencies": {}\n}\n' });
  const installs: InstallCall[] = [];
  const lint = service({ installs });
  const status = await statusOf(lint, root);
  const operation = { kind: 'install', tool: 'stylelint', recommendedIds: ['sizes-use-variables'] } as const;
  const planned = await lint.plan(root, { revision: status.revision, operation });
  assert.ok(planned.ok);
  assert.deepEqual(planned.value.install?.packages, [
    { name: 'stylelint', version: '18.2.0' },
    { name: 'postcss-html', version: '2.0.1' },
    { name: 'stylelint-declaration-strict-value', version: '1.13.0' },
  ]);
  assert.equal(installs.length, 0, 'planning installs nothing');
  const applied = await lint.apply(root, { revision: status.revision, operation, plan: planned.value.digest });
  assert.ok(applied.ok, JSON.stringify(applied));
  assert.equal(installs.length, 1);
  assert.equal(installs[0]?.program, 'npm');
  assert.ok(installs[0]?.args.includes('--ignore-scripts'));
  assert.ok(installs[0]?.args.includes('stylelint-declaration-strict-value@1.13.0'));
  const again = await lint.plan(root, { revision: applied.value.status.revision, operation });
  assert.ok(again.ok);
  assert.deepEqual(again.value.install?.packages, [], 'nothing left to install');
});

// Windows holds the folder of Stylelint's report for a moment after Stylelint has ended.
test('a Stylelint run is answered though the folder of its report cannot be removed yet', async (context) => {
  const root = project({ 'package.json': '{}', '.stylelintrc.json': '{}' });
  installStylelint(root);
  const held = holdTemporary(context, 'stacki-stylelint-');
  const styles = await service().run(root, { tool: 'stylelint', scope: { kind: 'project' }, deadlineMs: 30_000 });
  assert.ok(styles.ok, JSON.stringify(styles));
  assert.equal(held.refused.length > 0, true, 'the removal was refused');
  held.release();
});

test('runs: ESLint and Stylelint reports become findings; Lighthouse needs Chrome and measures pages, not files', async () => {
  const root = project({ 'package.json': '{}', 'eslint.config.mjs': 'export default [];\n', '.stylelintrc.json': '{}', 'lighthouserc.json': '{}' });
  installEslint(root);
  installStylelint(root);
  installLhci(root);
  const lint = service();
  const eslint = await lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 30_000 });
  assert.ok(eslint.ok, JSON.stringify(eslint));
  assert.deepEqual(
    eslint.value.findings.map((finding) => [finding.ruleId, finding.file, finding.line]),
    [
      ['no-unused-vars', 'src/app.js', 1],
      ['eqeqeq', 'src/app.js', 2],
      ['no-console', 'src/app.js', 3],
    ],
  );
  const styles = await lint.run(root, { tool: 'stylelint', scope: { kind: 'file', file: 'src/styles/global.css' }, deadlineMs: 30_000 });
  assert.ok(styles.ok, JSON.stringify(styles));
  assert.equal(styles.value.findings[0]?.file, 'src/styles/global.css');
  assert.ok(styles.value.runId > eslint.value.runId, 'run ids only grow');
  assert.deepEqual(await lint.run(root, { tool: 'lighthouse', scope: { kind: 'project' }, deadlineMs: 30_000 }), {
    ok: false,
    error: { code: 'needs-chrome' },
  });
  const chrome = service({ chrome: true });
  assert.equal((await chrome.run(root, { tool: 'lighthouse', scope: { kind: 'file', file: 'src/a.astro' }, deadlineMs: 30_000 })).ok, false);
  const measured = await chrome.run(root, { tool: 'lighthouse', scope: { kind: 'project' }, deadlineMs: 30_000 });
  assert.ok(measured.ok, JSON.stringify(measured));
  assert.deepEqual(
    measured.value.findings.map((finding) => [finding.ruleId, finding.severity, finding.selector]),
    [
      ['largest-contentful-paint', 'warning', undefined],
      ['categories:accessibility', 'error', undefined],
      ['color-contrast', 'error', 'main > p.lede'],
    ],
  );
  assert.deepEqual(await lint.run(project({ 'package.json': '{}' }), { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 30_000 }), {
    ok: false,
    error: { code: 'not-installed' },
  });
});

// The fakes once spliced the project folder into their JSON as it is, so on Windows, where every path holds a
// backslash, ESLint's report was not JSON and both run tests failed on the Windows runner every night (runs
// 47834293320 and 48083910039: "ESLint report: The report is not an object"). A quote is the character a macOS or
// Linux folder name can hold that JSON must escape, so this case fails on every system when a fake writes the folder
// unescaped, and proves the real reading keeps such a folder's files inside the project.
test('runs: a project folder whose path JSON escapes (a backslash on Windows, a quote elsewhere) still gets its findings', async () => {
  const prefix = process.platform === 'win32' ? 'stacki-lint-audits-' : 'stacki-lint "audits"-';
  const root = project({ 'package.json': '{}', 'eslint.config.mjs': 'export default [];\n', '.stylelintrc.json': '{}' }, prefix);
  assert.ok(JSON.stringify(root).length > root.length + 2, 'the folder holds a character JSON escapes');
  installEslint(root);
  installStylelint(root);
  const lint = service();
  const eslint = await lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 30_000 });
  assert.ok(eslint.ok, JSON.stringify(eslint));
  assert.deepEqual([...new Set(eslint.value.findings.map((finding) => finding.file))], ['src/app.js']);
  const styles = await lint.run(root, { tool: 'stylelint', scope: { kind: 'project' }, deadlineMs: 30_000 });
  assert.ok(styles.ok, JSON.stringify(styles));
  assert.equal(styles.value.findings[0]?.file, 'src/styles/global.css');
});

test('Lighthouse measures each page once, unless the project’s config says how many times', async () => {
  const cases = [
    { config: { 'lighthouserc.json': '{}' }, expected: ['autorun', '--collect.numberOfRuns=1'], what: 'no collect settings' },
    {
      config: { 'lighthouserc.json': '{ "ci": { "collect": { "staticDistDir": "dist" } } }' },
      expected: ['autorun', '--collect.numberOfRuns=1'],
      what: 'collect without a run count',
    },
    { config: { 'lighthouserc.json': '{ "ci": { "collect": { "numberOfRuns": 5 } } }' }, expected: ['autorun'], what: 'a run count in JSON' },
    { config: { 'lighthouserc.cjs': 'module.exports = { ci: { collect: { numberOfRuns: 2 } } };\n' }, expected: ['autorun'], what: 'a run count in code' },
    { config: { 'lighthouserc.cjs': 'module.exports = { ci: {} };\n' }, expected: ['autorun', '--collect.numberOfRuns=1'], what: 'code without one' },
  ] as const;
  for (const { config, expected, what } of cases) {
    const root = project({ 'package.json': '{}', ...config });
    installLhci(root);
    const measured = await service({ chrome: true }).run(root, { tool: 'lighthouse', scope: { kind: 'project' }, deadlineMs: 30_000 });
    assert.ok(measured.ok, `${what}: ${JSON.stringify(measured)}`);
    const passed: unknown = JSON.parse(read(root, '.lighthouseci/arguments.json') ?? 'null');
    assert.deepEqual(passed, expected, what);
  }
});

test('never two runs of a tool at once: a newer run stops the older, whose late answer is dropped; cancel stops one', async () => {
  const root = project({ 'package.json': '{}', 'eslint.config.mjs': 'export default [];\n', slow: '' });
  installEslint(root);
  const lint = service();
  const older = lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 60_000 });
  // Let the first process start before the second replaces it.
  await new Promise((resolve) => setImmediate(resolve));
  fs.rmSync(path.join(root, 'slow'));
  const newer = await lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 60_000 });
  assert.ok(newer.ok, JSON.stringify(newer));
  assert.deepEqual(await older, { ok: false, error: { code: 'cancelled' } });

  fs.writeFileSync(path.join(root, 'slow'), '');
  const stopped = lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 60_000 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(lint.cancel(root, { tool: 'eslint' }), { ok: true, value: { cancelled: true } });
  assert.deepEqual(await stopped, { ok: false, error: { code: 'cancelled' } });
  assert.deepEqual(lint.cancel(root, { tool: 'eslint' }), { ok: true, value: { cancelled: false } });

  const timed = await lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 1_000 });
  assert.deepEqual(timed, { ok: false, error: { code: 'timeout' } });
});

// A setup an older Stacki wrote: its loader has no ignores and no TypeScript parser, and the parser was never installed.
// The project has its own setup, so Stacki uses it as it is (owner's decision): the status reads `configured` with its
// audits, nothing is installed and no update is offered. Stacki's next change to its own include rewrites its files as
// this version writes them; the person's config does not change.
test('an older setup is used as it is: set up, never offered an update; Stacki\u2019s next change rewrites its own files', async () => {
  const oldLoader = [
    "import { readFileSync } from 'node:fs';",
    "import pluginAstro from 'eslint-plugin-astro';",
    '',
    "const settings = JSON.parse(readFileSync(new URL('./eslint.stacki.json', import.meta.url), 'utf8'));",
    '',
    'export default [',
    '  ...pluginAstro.configs.base,',
    '  { plugins: { "astro": pluginAstro }, rules: settings.rules },',
    '];',
    '',
  ].join('\n');
  const config = "import stackiAudits from './eslint.stacki.mjs';\n\nexport default [...stackiAudits];\n";
  const root = project({
    'package.json': '{}',
    'eslint.config.mjs': config,
    'eslint.stacki.json': `${JSON.stringify({ rules: { 'astro/jsx-a11y/alt-text': 'error' } }, undefined, 2)}\n`,
    'eslint.stacki.mjs': oldLoader,
  });
  installEslint(root);
  for (const name of ['eslint-plugin-astro', 'eslint-plugin-jsx-a11y-x']) {
    fs.mkdirSync(path.join(root, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0' }));
  }
  const installs: InstallCall[] = [];
  const lint = service({ installs });
  const status = await statusOf(lint, root);
  const before = toolOf(status, 'eslint');
  assert.equal(before.setup.state, 'configured');
  assert.ok(before.setup.state === 'configured');
  assert.equal(before.setup.managedFile, 'eslint.stacki.json');
  assert.ok(
    before.audits.some((entry) => entry.ruleId === 'astro/jsx-a11y/alt-text' && entry.enabled),
    'its audits are listed and counted',
  );
  assert.equal(installs.length, 0, 'nothing is installed by reading the status');

  // Stacki's next change to its include rewrites its files for the rules they hold.
  const rewrite = { kind: 'set-severity', tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', severity: 'error' } as const;
  const rewritePlan = await lint.plan(root, { revision: status.revision, operation: rewrite });
  assert.ok(rewritePlan.ok, JSON.stringify(rewritePlan));
  const rewritten = await lint.apply(root, { revision: status.revision, operation: rewrite, plan: rewritePlan.value.digest });
  assert.ok(rewritten.ok, JSON.stringify(rewritten));
  const loader = read(root, 'eslint.stacki.mjs') ?? '';
  assert.match(loader, /\{ ignores: \[".astro\/\*\*"/);
  assert.match(loader, /@typescript-eslint\/parser/);
  assert.equal(read(root, 'eslint.config.mjs'), config);
  assert.equal(toolOf(rewritten.value.status, 'eslint').setup.state, 'configured');
});

// Silencing (docs/lint-audits.md, "Silencing"): the comment is planned as a dry run, written only on apply, undone byte
// for byte; a run lists every disable comment in its files (one written by hand too, outside generated folders); a
// Restore takes the rule back out; a comment that moved since the list was read is refused, never guessed.
test('silence: plan, apply, the run lists it with hand-written ones, Restore and Undo put the file back', async () => {
  const video = '<section>\n  <video src="a.mp4"></video>\n</section>\n';
  const root = project({
    'package.json': '{}',
    'eslint.config.mjs': 'export default [];\n',
    'src/components/Video.astro': video,
    'src/app.js': '// eslint-disable-next-line no-alert -- Written by hand\nalert(1);\n',
    'dist/app.js': '// eslint-disable-next-line no-alert\nalert(1);\n',
  });
  installEslint(root);
  const lint = service();
  const { revision } = await statusOf(lint, root);
  const operation = {
    kind: 'silence',
    tool: 'eslint',
    ruleId: 'astro/jsx-a11y/media-has-caption',
    file: 'src/components/Video.astro',
    line: 2,
    scope: 'line',
    reason: 'Captions come from the CMS',
  } as const;
  const plan = await lint.plan(root, { revision, operation });
  assert.ok(plan.ok, JSON.stringify(plan));
  assert.deepEqual(plan.value.changes[0]?.added, ['  {/* eslint-disable-next-line astro/jsx-a11y/media-has-caption -- Captions come from the CMS */}']);
  assert.equal(fs.readFileSync(path.join(root, 'src/components/Video.astro'), 'utf8'), video, 'a plan writes nothing');
  const applied = await lint.apply(root, { revision, operation, plan: plan.value.digest });
  assert.ok(applied.ok, JSON.stringify(applied));
  const silenced = fs.readFileSync(path.join(root, 'src/components/Video.astro'), 'utf8');
  assert.match(silenced, /\{\/\* eslint-disable-next-line astro\/jsx-a11y\/media-has-caption -- Captions come from the CMS \*\/\}\n {2}<video/);
  const run = await lint.run(root, { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 30_000 });
  assert.ok(run.ok, JSON.stringify(run));
  assert.deepEqual(
    run.value.silences.map((silence) => [silence.file, silence.ruleId, silence.kind, silence.reason]),
    [
      ['src/app.js', 'no-alert', 'spot', 'Written by hand'],
      ['src/components/Video.astro', 'astro/jsx-a11y/media-has-caption', 'spot', 'Captions come from the CMS'],
    ],
    'a hand-written comment is listed; a generated folder is not',
  );
  const one = await lint.run(root, { tool: 'eslint', scope: { kind: 'file', file: 'src/app.js' }, deadlineMs: 30_000 });
  assert.ok(one.ok);
  assert.deepEqual(
    one.value.silences.map((silence) => silence.file),
    ['src/app.js'],
    'a file run lists that file',
  );
  const handWritten = run.value.silences[0];
  assert.ok(handWritten !== undefined);
  const status = await statusOf(lint, root);
  const restore = { kind: 'unsilence', tool: 'eslint', ruleId: 'no-alert', file: 'src/app.js', lines: handWritten.lines } as const;
  const restorePlan = await lint.plan(root, { revision: status.revision, operation: restore });
  assert.ok(restorePlan.ok, JSON.stringify(restorePlan));
  const restored = await lint.apply(root, { revision: status.revision, operation: restore, plan: restorePlan.value.digest });
  assert.ok(restored.ok);
  assert.equal(fs.readFileSync(path.join(root, 'src/app.js'), 'utf8'), 'alert(1);\n', 'Restore takes the comment out');
  const moved = await lint.plan(root, { revision: status.revision, operation: restore });
  assert.deepEqual(moved, { ok: false, error: { code: 'changed', detail: 'src/app.js' } }, 'a comment no longer there is refused');
  assert.ok(applied.value.undo !== undefined);
  const undone = await lint.revert(root, { token: applied.value.undo, direction: 'undo' });
  assert.ok(undone.ok);
  assert.equal(fs.readFileSync(path.join(root, 'src/components/Video.astro'), 'utf8'), video, 'Undo puts the file back byte for byte');
  const nowhere = await lint.plan(root, { revision: status.revision, operation: { ...operation, tool: 'oxlint' } });
  assert.deepEqual(nowhere, { ok: false, error: { code: 'unsupported', detail: 'silence-place' } }, 'Oxlint never reads markup: no place');
});
