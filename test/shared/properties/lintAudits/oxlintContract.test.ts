// Goal: Oxlint's outputs are read at the boundary and its rules planned the way docs/lint-audits.md ("Oxlint") says:
// a report becomes findings with the config's spelling of each rule (`eslint(no-debugger)` → `no-debugger`,
// `typescript(x)` → `typescript/x`), a file Oxlint could not parse is one `parse-error`, a finding in a generated folder
// is dropped, advice reads as a warning, and every shape Oxlint never prints is refused `output-invalid`; its
// `--print-config` severities (`deny`, `allow`, `warn`) and plugin spellings (`jsx_a11y`) normalize; every recommended
// Oxlint rule exists in Oxlint's own rule list; and the plan edits `.oxlintrc.json` or a Vite+ lint block in place,
// writes a rule that only a category turns on as a new entry, refuses one written as code, and creates `.oxlintrc.json`
// (or a Vite+ lint block) when there is no config.
// Methodology: CAPTURED outputs of Oxlint 1.97.0 (2026-12-07) on a probe project (an .astro page with a frontmatter and a
// `<script>`, a .ts with a syntax error, .js and .ts files): oxlint-report.json (`--format json`), oxlint-print-config.json
// (`--print-config` with a `.oxlintrc.json` holding comments, `deny` and `off`), oxlint-rules.json (`--rules --format
// json`, every rule, trimmed to the fields Stacki reads). Bad shapes are hand-made. Plans are pure (planRuleOperation).
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseOxlintPrintConfig, parseOxlintReport, parseOxlintRules } from '#dist/shared/properties/lintAudits/lintToolOutput.js';
import { oxlintRuleId, oxlintSeverity } from '#dist/shared/properties/lintAudits/lintRuleFacts.js';
import { RECOMMENDED_AUDITS, packagesFor } from '#dist/shared/properties/lintAudits/lintRecommended.js';
import { planRuleOperation, projectSetsRule, type LintConfigModel } from '#dist/shared/properties/lintAudits/lintRulePlan.js';
import { parseLintOperation } from '#dist/shared/properties/lintAudits/lintAuditsRequests.js';
import { parseLintAuditsStatus } from '#dist/shared/properties/lintAudits/lintAuditsReplies.js';

const OUTPUTS = path.join(process.cwd(), 'test/fixtures/lintAudits/outputs');
const ROOT = '/Users/someone/site';

function canned(name: string): unknown {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.join(OUTPUTS, name), 'utf8'));
  return parsed;
}

test('a real Oxlint report: rule ids in the config’s spelling, places in the file’s own lines, a parse error as one row', () => {
  const report = parseOxlintReport(canned('oxlint-report.json'), [ROOT]);
  assert.ok(report.ok, JSON.stringify(report));
  const rows = report.value.findings.map((finding) => [finding.ruleId, finding.severity, finding.file, finding.line, finding.column]);
  assert.deepEqual(rows, [
    ['parse-error', 'error', 'src/scripts/a.ts', 5, 1],
    // The .astro frontmatter (line 5) and its <script> (line 13, 14) at their place in the .astro file itself.
    ['no-debugger', 'error', 'src/pages/index.astro', 5, 1],
    ['eqeqeq', 'warning', 'src/pages/index.astro', 13, 17],
    ['no-console', 'warning', 'src/pages/index.astro', 13, 25],
    ['no-debugger', 'error', 'src/pages/index.astro', 14, 7],
    ['no-alert', 'error', 'src/scripts/b.js', 2, 1],
    ['oxc/bad-char-at-comparison', 'warning', 'src/scripts/c.ts', 2, 5],
    ['unicorn/no-new-array', 'warning', 'src/scripts/c.ts', 3, 11],
    ['typescript/no-duplicate-enum-values', 'warning', 'src/scripts/c.ts', 4, 14],
    ['unicorn/no-useless-spread', 'warning', 'src/scripts/c.ts', 5, 19],
  ]);
  assert.equal(report.value.fileCount, 5, 'Oxlint’s own count of the files it read, those with no finding too');
  const debuggerRow = report.value.findings.find((finding) => finding.ruleId === 'no-debugger');
  assert.equal(debuggerRow?.docsUrl, 'https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-debugger.html');
  assert.equal(debuggerRow?.tool, 'oxlint');
  assert.equal(debuggerRow?.category, 'code');
  assert.equal(report.value.findings[0]?.docsUrl, undefined, 'a parse error has no rule and no link');
});

test('an Oxlint report drops generated folders, reads advice as a warning, and keeps no path outside the project', () => {
  const report = parseOxlintReport(
    {
      diagnostics: [
        { message: 'a', code: 'eslint(no-alert)', severity: 'error', filename: 'dist/out.js', labels: [{ span: { line: 1, column: 1 } }] },
        { message: 'b', code: 'eslint(no-alert)', severity: 'error', filename: '.stacki/canvas/x.astro', labels: [] },
        { message: 'c', code: 'jsx-a11y(alt-text)', severity: 'advice', filename: './src/a.jsx', labels: [{ span: { line: 2, column: 3 } }] },
        { message: 'd', code: 'eslint(no-alert)', severity: 'warning', filename: '../elsewhere.js', labels: [] },
        { message: 'e', code: 'eslint(no-alert)', severity: 'warning', filename: `${ROOT}/src/abs.js`, labels: [] },
      ],
      number_of_files: 5,
    },
    [ROOT],
  );
  assert.ok(report.ok, JSON.stringify(report));
  assert.deepEqual(
    report.value.findings.map((finding) => [finding.ruleId, finding.severity, finding.file, finding.category]),
    [
      ['jsx-a11y/alt-text', 'warning', 'src/a.jsx', 'accessibility'],
      ['no-alert', 'warning', undefined, 'code'],
      ['no-alert', 'warning', 'src/abs.js', 'code'],
    ],
  );
  assert.equal(report.value.fileCount, 3, 'the two generated files are taken out of the count');
});

test('every shape Oxlint never prints is output-invalid, never a crash', () => {
  const bad: readonly unknown[] = [
    undefined,
    'Failed to parse oxlint configuration file.',
    [],
    { diagnostics: 'none' },
    { diagnostics: [{ message: 'x', severity: 'loud', filename: 'a.js' }] },
    { diagnostics: [{ message: 'x', severity: 'error' }] },
    { diagnostics: [{ severity: 'error', filename: 'a.js' }] },
    { diagnostics: [], number_of_files: -1 },
  ];
  for (const input of bad) {
    const report = parseOxlintReport(input, [ROOT]);
    assert.equal(report.ok, false, JSON.stringify(input));
    assert.ok(!report.ok);
    assert.equal(report.error.code, 'output-invalid');
  }
  assert.equal(parseOxlintPrintConfig({ rules: { 'no-debugger': 'loud' } }).ok, false);
  assert.equal(parseOxlintPrintConfig('text').ok, false);
  assert.equal(parseOxlintRules({ rules: [] }).ok, false);
  assert.equal(parseOxlintRules([{ scope: 'eslint' }]).ok, false);
});

test('a real --print-config: deny, warn and allow read as error, warning and off; options kept; spellings normalized', () => {
  const printed = parseOxlintPrintConfig(canned('oxlint-print-config.json'));
  assert.ok(printed.ok, JSON.stringify(printed));
  const rules = printed.value.rules;
  assert.deepEqual(rules.get('no-debugger'), { severity: 'error', options: [] });
  assert.deepEqual(rules.get('no-console'), { severity: 'warning', options: [] });
  assert.deepEqual(rules.get('no-unused-vars'), { severity: 'off', options: [] });
  assert.deepEqual(rules.get('eqeqeq'), { severity: 'warning', options: ['smart'] });
  assert.equal(rules.has('oxc/bad-char-at-comparison'), true, 'a correctness rule its category turns on is listed');
  const plugins = parseOxlintPrintConfig({ rules: { 'jsx_a11y/alt-text': 'deny', 'react_perf/jsx-no-new-object-as-prop': 'warn', 'eslint/no-var': 2 } });
  assert.ok(plugins.ok);
  assert.deepEqual([...plugins.value.rules.keys()], ['jsx-a11y/alt-text', 'react-perf/jsx-no-new-object-as-prop', 'no-var']);
});

test('rule spellings and severities: one id per rule, whatever the tool or the config writes', () => {
  assert.equal(oxlintRuleId('eslint(no-debugger)'), 'no-debugger');
  assert.equal(oxlintRuleId('eslint/no-debugger'), 'no-debugger');
  assert.equal(oxlintRuleId('no-debugger'), 'no-debugger');
  assert.equal(oxlintRuleId('typescript(no-explicit-any)'), 'typescript/no-explicit-any');
  assert.equal(oxlintRuleId('@typescript-eslint/no-explicit-any'), 'typescript/no-explicit-any');
  assert.equal(oxlintRuleId('jsx_a11y/alt-text'), 'jsx-a11y/alt-text');
  assert.equal(oxlintRuleId('jsx-a11y(alt-text)'), 'jsx-a11y/alt-text');
  assert.equal(oxlintSeverity('deny'), 'error');
  assert.equal(oxlintSeverity('allow'), 'off');
  assert.equal(oxlintSeverity('warn'), 'warning');
  assert.equal(oxlintSeverity(2), 'error');
  assert.equal(oxlintSeverity('loud'), undefined);
});

test('the rule list gives links and fixability; every recommended Oxlint rule is one Oxlint 1.97.0 has', () => {
  const listed = parseOxlintRules(canned('oxlint-rules.json'));
  assert.ok(listed.ok, JSON.stringify(listed));
  assert.equal(listed.value.size, 889);
  assert.deepEqual(listed.value.get('no-debugger'), {
    docsUrl: 'https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-debugger.html',
    fixable: false,
  });
  assert.equal(listed.value.get('prefer-const')?.fixable, true, 'conditional_fix fixes');
  assert.equal(listed.value.has('jsx-a11y/alt-text'), true, 'the scope jsx_a11y reads as the config’s jsx-a11y');
  const oxlint = RECOMMENDED_AUDITS.filter((entry) => entry.tool === 'oxlint');
  assert.ok(oxlint.length > 0);
  for (const entry of oxlint) {
    assert.equal(listed.value.has(entry.ruleId), true, `${entry.ruleId} exists in Oxlint 1.97.0`);
    // Oxlint reads scripts, not .astro markup: no accessibility or markup entry is recommended for it.
    assert.equal(entry.category, 'code', entry.id);
    assert.deepEqual(entry.needs, [], `${entry.id} needs only Oxlint`);
  }
  assert.deepEqual(packagesFor('oxlint', oxlint), [{ name: 'oxlint', version: '1.97.0' }]);
  assert.deepEqual(
    packagesFor('oxlint', oxlint, 'vite-plus'),
    [{ name: 'vite-plus', version: '1.9.0' }],
    'a Vite+ project installs vite-plus, not a second Oxlint',
  );
});

type Model = LintConfigModel;

function model(fields: { readonly config?: Model['config']; readonly effective?: Model['effective']; readonly vitePlusConfig?: string }): Model {
  return {
    tool: 'oxlint',
    config: undefined,
    eslintSystem: 'flat',
    managed: undefined,
    effective: new Map(),
    stylelintDefaultSeverity: 'error',
    eslintPlugins: new Set(),
    ...fields,
  };
}

const OXLINTRC = { form: 'data', file: '.oxlintrc.json', format: 'jsonc', data: { rules: { 'eslint/no-debugger': 'error' } } } as const;

test('an Oxlint data config: a rule is edited under the key it is written as; a category rule gets an entry of its own', () => {
  const effective = new Map([
    ['no-debugger', { severity: 'error' as const, options: [] }],
    ['no-unused-vars', { severity: 'warning' as const, options: [] }],
  ]);
  const plain = model({ config: OXLINTRC, effective });
  const edited = planRuleOperation(plain, { kind: 'set-severity', tool: 'oxlint', ruleId: 'no-debugger', severity: 'warning' });
  assert.ok(edited.ok, JSON.stringify(edited));
  assert.deepEqual(edited.value.files, [
    { kind: 'data', file: '.oxlintrc.json', format: 'jsonc', prefix: [], edits: [{ path: ['rules', 'eslint/no-debugger'], value: 'warn' }] },
  ]);
  const inherited = planRuleOperation(plain, { kind: 'set-severity', tool: 'oxlint', ruleId: 'no-unused-vars', severity: 'off' });
  assert.ok(inherited.ok);
  assert.deepEqual(inherited.value.files[0], {
    kind: 'data',
    file: '.oxlintrc.json',
    format: 'jsonc',
    prefix: [],
    edits: [{ path: ['rules', 'no-unused-vars'], value: 'off' }],
  });
  const removeInherited = planRuleOperation(plain, { kind: 'remove-rule', tool: 'oxlint', ruleId: 'no-unused-vars' });
  assert.deepEqual(removeInherited, { ok: false, error: { code: 'unsupported', detail: 'no-unused-vars' } });
  assert.equal(projectSetsRule(plain, 'no-debugger'), true, 'written in the config');
  assert.equal(projectSetsRule(plain, 'no-unused-vars'), false, 'only its category turns it on');
  const added = planRuleOperation(plain, { kind: 'add-recommended', tool: 'oxlint', ids: ['oxlint-no-debugger', 'oxlint-no-unused-vars'] });
  assert.ok(added.ok);
  assert.deepEqual(added.value.skipped, [{ ruleId: 'no-debugger', reason: 'already-set', severity: 'error' }]);
  assert.deepEqual(added.value.files, [
    { kind: 'data', file: '.oxlintrc.json', format: 'jsonc', prefix: [], edits: [{ path: ['rules', 'no-unused-vars'], value: 'warn' }] },
  ]);
  assert.equal(added.value.needsWiring, false, 'Oxlint has no include to wire');
});

test('a Vite+ lint block is edited under lint; one built with code is refused; no config creates one', () => {
  const vite = model({ config: { form: 'data', file: 'vite.config.ts', format: 'vite-lint', data: { rules: {} } } });
  const added = planRuleOperation(vite, { kind: 'add-rule', tool: 'oxlint', ruleId: 'eqeqeq', severity: 'error', options: ['smart'] });
  assert.ok(added.ok);
  assert.deepEqual(added.value.files, [
    { kind: 'data', file: 'vite.config.ts', format: 'vite-lint', prefix: ['lint'], edits: [{ path: ['rules', 'eqeqeq'], value: ['error', 'smart'] }] },
  ]);
  const code = model({ config: { form: 'code', file: 'vite.config.ts' }, effective: new Map([['no-debugger', { severity: 'error', options: [] }]]) });
  assert.deepEqual(planRuleOperation(code, { kind: 'add-rule', tool: 'oxlint', ruleId: 'eqeqeq', severity: 'error', options: [] }), {
    ok: false,
    error: { code: 'set-in-code', detail: 'vite.config.ts' },
  });
  assert.deepEqual(planRuleOperation(code, { kind: 'set-severity', tool: 'oxlint', ruleId: 'no-debugger', severity: 'off' }), {
    ok: false,
    error: { code: 'set-in-code', detail: 'vite.config.ts' },
  });
  const none = planRuleOperation(model({}), {
    kind: 'add-recommended',
    tool: 'oxlint',
    ids: ['oxlint-no-debugger'],
    severities: { 'oxlint-no-debugger': 'warning' },
  });
  assert.ok(none.ok);
  assert.deepEqual(none.value.files, [{ kind: 'text', file: '.oxlintrc.json', text: '{\n  "rules": {\n    "no-debugger": "warn"\n  }\n}\n' }]);
  const vitePlus = planRuleOperation(model({ vitePlusConfig: 'vite.config.ts' }), { kind: 'add-recommended', tool: 'oxlint', ids: ['oxlint-no-debugger'] });
  assert.ok(vitePlus.ok);
  assert.deepEqual(vitePlus.value.files, [
    { kind: 'data', file: 'vite.config.ts', format: 'vite-lint', prefix: ['lint'], edits: [{ path: ['rules', 'no-debugger'], value: 'error' }] },
  ]);
});

test('the contract: Oxlint is a tool, its read-only reason round-trips, and it has no build step', () => {
  assert.deepEqual(parseLintOperation({ kind: 'set-severity', tool: 'oxlint', ruleId: 'no-debugger', severity: 'off' }), {
    kind: 'set-severity',
    tool: 'oxlint',
    ruleId: 'no-debugger',
    severity: 'off',
  });
  assert.throws(() => parseLintOperation({ kind: 'set-build-gate', tool: 'oxlint', gate: 'on' }), /no build step/);
  const unavailable = { state: 'unavailable', reason: 'not-installed' };
  const status = parseLintAuditsStatus({
    revision: 'a'.repeat(64),
    tools: [
      {
        tool: 'oxlint',
        setup: { state: 'configured', version: '1.9.0', configFile: 'vite.config.ts', readOnly: 'vite-lint-code' },
        audits: [],
        recommended: [],
      },
    ],
    build: { manager: 'npm', gates: { eslint: unavailable, stylelint: unavailable, lighthouse: unavailable } },
  });
  assert.deepEqual(status.tools[0]?.setup, { state: 'configured', version: '1.9.0', configFile: 'vite.config.ts', readOnly: 'vite-lint-code' });
  assert.throws(() =>
    parseLintAuditsStatus({
      revision: 'a'.repeat(64),
      tools: [{ tool: 'oxlint', setup: { state: 'configured', version: '1', configFile: 'x.json', readOnly: 'because' }, audits: [], recommended: [] }],
      build: { manager: 'npm', gates: { eslint: unavailable, stylelint: unavailable, lighthouse: unavailable } },
    }),
  );
});
