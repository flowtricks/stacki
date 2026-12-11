// Goal: every lint-audits request main receives and every reply the renderer receives passes one parser
// (docs/contracts.md, "Lint audits"): known-good shapes pass, each known-bad shape throws, lists are not capped.
// Methodology: the request parsers through `parseIpcPayload` (the IPC inventory main uses), the reply parsers directly,
// with one valid sample per shape and each field corrupted in turn.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';
import {
  parseLintApplied,
  parseLintAuditsStatus,
  parseLintFinding,
  parseLintPlan,
  parseLintResult,
  parseLintRun,
} from '#dist/shared/properties/lintAudits/lintAuditsReplies.js';
import { LINT_AUDITS_LIMITS } from '#dist/shared/properties/lintAudits/lintAuditsLimits.js';
import { lintAuditNamesText, parseLintAuditNames, withLintAuditName } from '#dist/shared/properties/lintAudits/lintAuditNames.js';

const DIGEST = 'a'.repeat(64);

function run(request: unknown): unknown {
  return parseIpcPayload('lintAudits:run', { projectPath: '/site', request });
}

function plan(operation: unknown): unknown {
  return parseIpcPayload('lintAudits:plan', { projectPath: '/site', request: { revision: DIGEST, operation } });
}

test('a run names a tool, a scope inside the project and a deadline within the outside-world bounds', () => {
  assert.deepEqual(run({ tool: 'stylelint', scope: { kind: 'project' }, deadlineMs: 5_000 }), {
    projectPath: '/site',
    request: { tool: 'stylelint', scope: { kind: 'project' }, deadlineMs: 5_000 },
  });
  const bad: unknown[] = [
    { tool: 'prettier', scope: { kind: 'project' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'folder' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'file', file: '../outside.js' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'file', file: '/abs.js' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'file', file: 'src\\a.js' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'file', file: 'C:/a.js' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'file', file: 'src//a.js' }, deadlineMs: 5_000 },
    { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: LINT_AUDITS_LIMITS.deadlineMsMin - 1 },
    { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: LINT_AUDITS_LIMITS.deadlineMsMax + 1 },
    { tool: 'eslint', scope: { kind: 'project' }, deadlineMs: 1.5e3 + 0.5 },
    { tool: 'eslint', scope: { kind: 'project' } },
  ];
  for (const request of bad) {
    assert.throws(() => run(request), JSON.stringify(request));
  }
});

test('operations: each kind with its fields; bad severities, ids and options are refused', () => {
  assert.deepEqual(plan({ kind: 'set-options', tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', options: [{ elements: ['img'] }] }), {
    projectPath: '/site',
    request: { revision: DIGEST, operation: { kind: 'set-options', tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', options: [{ elements: ['img'] }] } },
  });
  plan({ kind: 'remove-rule', tool: 'lighthouse', ruleId: 'categories:seo' });
  plan({ kind: 'install', tool: 'stylelint', recommendedIds: [] });
  plan({ kind: 'add-rule', tool: 'eslint', ruleId: 'curly', severity: 'warning', options: ['all'] });
  plan({ kind: 'set-build-gate', tool: 'lighthouse', gate: 'off' });
  assert.deepEqual(plan({ kind: 'set-build-gate', tool: 'eslint', gate: 'on' }), {
    projectPath: '/site',
    request: { revision: DIGEST, operation: { kind: 'set-build-gate', tool: 'eslint', gate: 'on' } },
  });
  const bad: unknown[] = [
    { kind: 'add-recommended', tool: 'eslint', ids: [] },
    { kind: 'add-recommended', tool: 'eslint', ids: ['Image Alt'] },
    { kind: 'add-recommended', tool: 'eslint', ids: ['a', 'a'] },
    { kind: 'set-severity', tool: 'eslint', ruleId: 'eqeqeq', severity: 'warn' },
    { kind: 'set-severity', tool: 'eslint', ruleId: '', severity: 'off' },
    { kind: 'set-severity', tool: 'eslint', ruleId: 'two words', severity: 'off' },
    { kind: 'set-severity', tool: 'eslint', ruleId: 'line\nbreak', severity: 'off' },
    { kind: 'add-rule', tool: 'eslint', ruleId: 'curly', severity: 'off', options: [] },
    { kind: 'set-options', tool: 'eslint', ruleId: 'curly', options: [Number.NaN] },
    { kind: 'set-options', tool: 'eslint', ruleId: 'curly', options: 'all' },
    { kind: 'rename-rule', tool: 'eslint', ruleId: 'curly' },
    { kind: 'remove-rule', tool: 'sonar', ruleId: 'curly' },
    { kind: 'set-build-gate', tool: 'eslint', gate: true },
    { kind: 'set-build-gate', tool: 'eslint', gate: 'partly' },
    { kind: 'set-build-gate', tool: 'eslint' },
    { kind: 'set-build-gate', tool: 'prettier', gate: 'on' },
  ];
  for (const operation of bad) {
    assert.throws(() => plan(operation), JSON.stringify(operation));
  }
  assert.throws(() =>
    parseIpcPayload('lintAudits:plan', {
      projectPath: '/site',
      request: { revision: 'short', operation: { kind: 'remove-rule', tool: 'eslint', ruleId: 'x' } },
    }),
  );
});

test('an add carries chosen severities only as error or warning, and only for the ids it adds', () => {
  const operation = { kind: 'add-recommended', tool: 'eslint', ids: ['image-alt-text', 'no-console'], severities: { 'image-alt-text': 'warning' } };
  assert.deepEqual(plan(operation), { projectPath: '/site', request: { revision: DIGEST, operation } });
  // Left out, the add is exactly the one it was before choices existed.
  assert.deepEqual(plan({ kind: 'add-recommended', tool: 'eslint', ids: ['no-console'] }), {
    projectPath: '/site',
    request: { revision: DIGEST, operation: { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'] } },
  });
  // An empty map names nothing and is accepted as it is.
  plan({ kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: {} });
  // A recommended id spelled like an Object member is an ordinary key.
  assert.deepEqual(plan({ kind: 'add-recommended', tool: 'eslint', ids: ['constructor'], severities: { constructor: 'error' } }), {
    projectPath: '/site',
    request: { revision: DIGEST, operation: { kind: 'add-recommended', tool: 'eslint', ids: ['constructor'], severities: { constructor: 'error' } } },
  });
  const bad: unknown[] = [
    // Off is not a severity a rule is added at: an unwanted rule is left out of `ids`.
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: { 'no-console': 'off' } },
    // The tool's own spelling is mapped by Stacki, never sent.
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: { 'no-console': 'warn' } },
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: { 'no-console': 2 } },
    // A choice for a rule the add does not name.
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: { 'no-eval': 'error' } },
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: { 'No Console': 'error' } },
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: [['no-console', 'error']] },
    { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: 'error' },
  ];
  for (const operation of bad) {
    assert.throws(() => plan(operation), JSON.stringify(operation));
  }
});

test('apply carries the plan digest and the wiring approval only as "approved"; revert a token and a direction', () => {
  const base = { revision: DIGEST, plan: DIGEST, operation: { kind: 'remove-rule', tool: 'eslint', ruleId: 'x' } };
  assert.deepEqual(parseIpcPayload('lintAudits:apply', { projectPath: '/site', request: base }), { projectPath: '/site', request: base });
  assert.throws(() => parseIpcPayload('lintAudits:apply', { projectPath: '/site', request: { ...base, wiring: true } }));
  assert.throws(() => parseIpcPayload('lintAudits:apply', { projectPath: '/site', request: { ...base, plan: undefined } }));
  assert.throws(() => parseIpcPayload('lintAudits:revert', { projectPath: '/site', request: { token: 'not a token', direction: 'undo' } }));
  assert.throws(() => parseIpcPayload('lintAudits:revert', { projectPath: '/site', request: { token: '0123456789abcdef', direction: 'sideways' } }));
});

const FINDING = {
  tool: 'eslint',
  ruleId: 'no-console',
  severity: 'warning',
  message: 'Unexpected console statement.',
  file: 'src/app.js',
  line: 3,
  column: 3,
  fixable: false,
  category: 'code',
  icon: 'braces',
};

const AUDIT = {
  tool: 'stylelint',
  ruleId: 'color-no-hex',
  severity: 'warning',
  enabled: true,
  options: [true],
  source: { kind: 'stacki', file: 'stylelint.stacki.json' },
  category: 'css',
  icon: 'droplet',
  priority: 'medium',
  title: 'color-no-hex',
  fixable: false,
  recommendedId: 'no-hex-colors',
};

const STATUS = {
  revision: DIGEST,
  tools: [
    {
      tool: 'stylelint',
      setup: {
        state: 'needs-wiring',
        version: '18.2.0',
        configFile: 'stylelint.config.js',
        wiring: { file: 'stylelint.config.js', managedFile: 'stylelint.stacki.json', snippet: 'extends', mode: 'manual' },
      },
      audits: [AUDIT],
      recommended: [
        {
          id: 'no-hex-colors',
          tool: 'stylelint',
          ruleId: 'color-no-hex',
          title: 'Colors come from variables',
          why: 'Why.',
          category: 'css',
          icon: 'droplet',
          state: 'already-set',
          currentSeverity: 'warning',
          severity: 'warning',
          missingPackages: [],
        },
      ],
    },
    { tool: 'lighthouse', setup: { state: 'needs-chrome', version: '0.16.1' }, audits: [], recommended: [] },
    {
      tool: 'eslint',
      setup: {
        state: 'not-installed',
        install: { manager: 'npm', section: 'devDependencies', packages: [{ name: 'eslint', version: '10.16.0' }], command: 'npm install' },
      },
      audits: [],
      recommended: [],
    },
  ],
  build: {
    manager: 'pnpm',
    gates: {
      eslint: { state: 'on', script: 'lint', removable: true },
      stylelint: {
        state: 'manual',
        reason: 'complex-build',
        script: { name: 'lint:css', command: 'stylelint "**/*.{css,astro}"', exists: false },
        run: 'pnpm run lint:css',
      },
      lighthouse: { state: 'unavailable', reason: 'not-installed' },
    },
  },
};

test('status, findings, runs, plans and applied writes read back; each corrupt field throws', () => {
  assert.deepEqual(parseLintFinding(FINDING), FINDING);
  assert.deepEqual(parseLintAuditsStatus(STATUS), STATUS);
  const corruptions: readonly (readonly [string, unknown])[] = [
    ['severity', 'off'],
    ['line', 0],
    ['file', '../x'],
    ['icon', 'rocket'],
    ['category', 'style'],
    ['docsUrl', 'javascript:alert(1)'],
    ['fixable', 'no'],
  ];
  for (const [key, value] of corruptions) {
    assert.throws(() => parseLintFinding({ ...FINDING, [key]: value }), key);
  }
  assert.throws(
    () => parseLintAuditsStatus({ ...STATUS, tools: [{ ...STATUS.tools[0], audits: [{ ...AUDIT, enabled: false }] }] }),
    'enabled matches severity',
  );
  assert.throws(() => parseLintAuditsStatus({ ...STATUS, tools: [{ ...STATUS.tools[1], setup: { state: 'broken' } }] }));
  assert.throws(() => parseLintAuditsStatus({ ...STATUS, revision: 'x' }));
  const many = Array.from({ length: 50_000 }, (_, index) => ({ ...FINDING, line: index + 1 }));
  const runReply = parseLintRun({ tool: 'eslint', scope: { kind: 'project' }, runId: 3, findings: many, silences: [], fileCount: 1, tookMs: 12 });
  assert.equal(runReply.findings.length, 50_000);
  const planReply = {
    operation: { kind: 'add-recommended', tool: 'eslint', ids: ['image-alt-text'], severities: { 'image-alt-text': 'warning' } },
    revision: DIGEST,
    digest: DIGEST,
    changes: [{ file: 'eslint.stacki.json', line: 1, removed: [], added: ['{'], more: 0, created: true }],
    skipped: [{ ruleId: 'no-console', reason: 'already-set', severity: 'warning' }],
    wiring: {
      file: 'eslint.config.mjs',
      managedFile: 'eslint.stacki.mjs',
      snippet: "import stackiAudits from './eslint.stacki.mjs';",
      mode: 'apply',
      change: { file: 'eslint.config.mjs', line: 1, removed: [], added: ['x'], more: 0, created: false },
    },
  };
  assert.deepEqual(parseLintPlan(planReply), planReply);
  assert.throws(() => parseLintPlan({ ...planReply, skipped: [{ ruleId: 'x', reason: 'replaced', severity: 'error' }] }));
  assert.deepEqual(parseLintApplied({ status: STATUS }), { status: STATUS });
  assert.throws(() => parseLintApplied({ status: STATUS, undo: 'nope nope' }));
});

// `needs-update` (an older include offered an update) was retired: a project's own setup is used as it is.
test('the retired needs-update setup state is refused, as any unknown state', () => {
  const setup = {
    state: 'needs-update',
    version: '10.16.0',
    configFile: 'eslint.config.mjs',
    managedFile: 'eslint.stacki.json',
    recommendedIds: [],
    missingPackages: [],
  };
  assert.throws(() => parseLintAuditsStatus({ ...STATUS, tools: [{ ...STATUS.tools[0], setup }] }), /unknown setup state/);
});

test('the build step: every state reads back; unknown states, reasons, managers and multi-line commands throw', () => {
  const states: readonly unknown[] = [
    { state: 'on', removable: false },
    { state: 'on', script: 'prebuild', removable: false },
    { state: 'off' },
    { state: 'partly', reason: 'script-missing', script: 'lint' },
    { state: 'partly', reason: 'pre-script-skipped', script: 'prebuild' },
    { state: 'manual', reason: 'no-build', script: { name: 'lint', command: 'eslint .', exists: true }, run: 'yarn lint' },
    { state: 'unavailable', reason: 'no-package-json' },
  ];
  for (const gate of states) {
    const status = { ...STATUS, build: { ...STATUS.build, gates: { ...STATUS.build.gates, eslint: gate } } };
    assert.deepEqual(parseLintAuditsStatus(status), status);
  }
  const bad: readonly unknown[] = [
    { state: 'maybe' },
    { state: 'on' },
    { state: 'on', script: '', removable: true },
    { state: 'partly', reason: 'gone', script: 'lint' },
    { state: 'manual', reason: 'no-build', script: { name: 'lint', command: 'eslint .\nrm -rf /', exists: false }, run: 'npm run lint' },
    { state: 'manual', reason: 'no-build', script: { name: 'lint', command: 'eslint .', exists: false }, run: '' },
    { state: 'unavailable', reason: 'busy' },
  ];
  for (const gate of bad) {
    assert.throws(() => parseLintAuditsStatus({ ...STATUS, build: { ...STATUS.build, gates: { ...STATUS.build.gates, eslint: gate } } }), JSON.stringify(gate));
  }
  assert.throws(() => parseLintAuditsStatus({ ...STATUS, build: { ...STATUS.build, manager: 'deno' } }));
  assert.throws(() => parseLintAuditsStatus({ ...STATUS, build: { manager: 'npm', gates: { eslint: { state: 'off' } } } }), 'every tool has a gate');
  assert.throws(() => parseLintAuditsStatus({ revision: STATUS.revision, tools: STATUS.tools }), 'a status says what the build runs');
  const offPlan = {
    operation: { kind: 'set-build-gate', tool: 'eslint', gate: 'off' },
    revision: DIGEST,
    digest: DIGEST,
    changes: [
      {
        file: 'package.json',
        line: 6,
        removed: ['    "build": "npm run lint && astro build"'],
        added: ['    "build": "astro build"'],
        more: 0,
        created: false,
      },
    ],
    skipped: [],
    kept: [{ script: 'lint', reason: 'changed' }],
  };
  assert.deepEqual(parseLintPlan(offPlan), offPlan);
  assert.throws(() => parseLintPlan({ ...offPlan, kept: [{ script: 'lint', reason: 'liked' }] }));
});

test('a reply is ok with a value, or an error with a known code', () => {
  assert.deepEqual(parseLintResult({ ok: false, error: { code: 'needs-chrome' } }, parseLintRun), { ok: false, error: { code: 'needs-chrome' } });
  assert.deepEqual(parseLintResult({ ok: false, error: { code: 'set-in-code', detail: 'eslint.config.js' } }, parseLintRun), {
    ok: false,
    error: { code: 'set-in-code', detail: 'eslint.config.js' },
  });
  assert.throws(() => parseLintResult({ ok: false, error: { code: 'oops' } }, parseLintRun));
  assert.throws(() => parseLintResult({ value: 1 }, parseLintRun));
});

test('a rename names one rule with one line of text, or leaves the name out to take it back', () => {
  const named = { kind: 'set-name', tool: 'eslint', ruleId: 'lumos/grid-breakpoints', name: 'Grid breakpoints' };
  assert.deepEqual(plan(named), { projectPath: '/site', request: { revision: DIGEST, operation: named } });
  plan({ kind: 'set-name', tool: 'eslint', ruleId: 'lumos/grid-breakpoints' });
  // A name is the person's content: any length.
  plan({ ...named, name: 'a'.repeat(100_000) });
  for (const name of ['', '   ', ' padded ', 'two\nlines', 'two\u2028lines', 7]) {
    assert.throws(() => plan({ ...named, name }), JSON.stringify(name));
  }
});

test('the names file: a good one parses and round-trips; each bad shape throws; an emptied one is no file', () => {
  const text = '{\n  "version": 1,\n  "names": {\n    "eslint": {\n      "lumos/grid-breakpoints": "Grid breakpoints"\n    }\n  }\n}\n';
  const names = parseLintAuditNames(JSON.parse(text));
  assert.equal(names.get('eslint')?.get('lumos/grid-breakpoints'), 'Grid breakpoints');
  assert.equal(lintAuditNamesText(names), text);
  assert.equal(lintAuditNamesText(withLintAuditName(names, 'eslint', 'lumos/grid-breakpoints', undefined)), undefined);
  const both = withLintAuditName(names, 'stylelint', 'color-no-hex', 'Brand colors');
  assert.equal(both.get('stylelint')?.get('color-no-hex'), 'Brand colors');
  assert.equal(both.get('eslint')?.size, 1);
  const bad: unknown[] = [
    undefined,
    [],
    {},
    { version: 2, names: {} },
    { version: 1 },
    { version: 1, names: [] },
    { version: 1, names: { prettier: {} } },
    { version: 1, names: { eslint: [] } },
    { version: 1, names: { eslint: { curly: '' } } },
    { version: 1, names: { eslint: { curly: 3 } } },
    { version: 1, names: { eslint: { curly: 'two\nlines' } } },
  ];
  for (const input of bad) {
    assert.throws(() => parseLintAuditNames(input), JSON.stringify(input));
  }
});
