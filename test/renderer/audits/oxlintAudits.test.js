// Goal: Oxlint shows in the Audits panel and in Settings → Audits exactly where main offers it (docs/lint-audits.md,
// "Oxlint"): a status without Oxlint (a non-Vite project) names it nowhere, not in the tool rows, the picker or the
// Settings tabs; a status with it draws its row with the Central braces icon (no Oxlint artwork) and an (i) that says
// markup rules need ESLint with eslint-plugin-astro; a Vite+ lint block built with code says Stacki only reads it; the
// picker's Oxlint group carries the same (i); its findings list with the Oxlint tag and go to the file's line; its
// Settings tab has no "Run when the site builds" card; and runOxlint is a run like ESLint's, only where it is offered.
// Method: bundle the real modules with esbuild and mount the real AuditsPanel and AuditsSettings in jsdom over a FAKE
// main (an in-memory lint-audits service answering the channels with contract-shaped values), as lintAudits.test.js
// does. No tool, browser or project on disk is touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/oxlint-audits-ui.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { default as AuditsPanel } from './src/features/audits/AuditsPanel';",
      "export { AuditsSettings } from './src/app/settings/AuditsSettings';",
      "export { ConfirmHost } from './src/ui/ConfirmDialog';",
      "export { resetAuditState } from './src/features/audits/auditStore';",
      "export { resetLintAuditsState, updateLintAuditsState } from './src/features/audits/lint/lintAuditsStore';",
      "export { refreshLintStatus, runLintTool } from './src/features/audits/lint/useLintAuditRunner';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
      "export { setActualRole } from './src/lib/currentRole';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
      "export { ENGLISH_TRANSLATE } from './shared/properties/i18n/englishTranslator';",
    ].join('\n'),
    resolveDir: path.dirname(repoPath('package.json')),
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/', pretendToBeVisual: true });
require('../../helpers/popupDom').installPopupDOM(dom.window);
global.window = dom.window;
for (const name of [
  'document',
  'navigator',
  'HTMLElement',
  'HTMLInputElement',
  'Element',
  'Node',
  'Event',
  'KeyboardEvent',
  'MouseEvent',
  'getComputedStyle',
  'localStorage',
]) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
dom.window.cancelAnimationFrame = (handle) => clearTimeout(handle);
global.requestAnimationFrame = dom.window.requestAnimationFrame;
global.cancelAnimationFrame = dom.window.cancelAnimationFrame;
global.ResizeObserver = class {
  observe() {}
  disconnect() {}
};
dom.window.HTMLElement.prototype.scrollIntoView = () => {};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const lint = require(output);

const PROJECT = '/site';
const DIGEST = 'a'.repeat(64);
const ASTRO_INFO = 'Oxlint checks the scripts in .astro files, not their markup. Markup and accessibility rules need ESLint with eslint-plugin-astro.';

// ----- contract-shaped fixtures -----

const install = (names) => ({
  manager: 'npm',
  section: 'devDependencies',
  packages: names.map((name) => ({ name, version: '1.0.0' })),
  command: `npm install --save-dev ${names.map((name) => `${name}@1.0.0`).join(' ')}`,
});
const tool = (name, setup, audits = [], recommended = []) => ({ tool: name, setup, audits, recommended });
const recommendedEntry = (tool, id, ruleId) => ({
  id,
  tool,
  ruleId,
  title: `Title of ${ruleId}`,
  why: `Why ${ruleId} matters.`,
  category: 'code',
  icon: 'braces',
  state: 'available',
  severity: 'error',
  missingPackages: [],
});
const oxlintAudit = (ruleId, source) => ({
  tool: 'oxlint',
  ruleId,
  severity: 'error',
  enabled: true,
  options: [],
  source,
  category: 'code',
  icon: 'braces',
  priority: 'high',
  title: ruleId,
  docsUrl: `https://oxc.rs/docs/guide/usage/linter/rules/eslint/${ruleId}.html`,
  fixable: false,
});

/** Main's answer for a project that is not a Vite project: Oxlint is left out. */
function nonViteStatus() {
  return {
    revision: DIGEST,
    tools: [
      tool('eslint', { state: 'not-installed', install: install(['eslint']) }, [], [recommendedEntry('eslint', 'no-debugger', 'no-debugger')]),
      tool('stylelint', { state: 'not-installed', install: install(['stylelint']) }, [], [recommendedEntry('stylelint', 'stylelint-no-hex', 'color-no-hex')]),
      tool(
        'lighthouse',
        { state: 'not-installed', install: install(['@lhci/cli']) },
        [],
        [recommendedEntry('lighthouse', 'lh-perf', 'categories:performance')],
      ),
    ],
  };
}

/** A Vite project: Oxlint offered and not installed yet, like the other tools. */
function viteStatus() {
  const base = nonViteStatus();
  return {
    ...base,
    tools: [
      base.tools[0],
      tool('oxlint', { state: 'not-installed', install: install(['oxlint']) }, [], [recommendedEntry('oxlint', 'oxlint-no-debugger', 'no-debugger')]),
      ...base.tools.slice(1),
    ],
  };
}

/** A Vite+ project whose lint block is built with code: configured, read-only, with its reason. */
function vitePlusCodeStatus() {
  const base = nonViteStatus();
  return {
    ...base,
    tools: [
      tool('eslint', { state: 'no-config', version: '10.16.0' }),
      tool('oxlint', { state: 'configured', version: '1.9.0', configFile: 'vite.config.ts', readOnly: 'vite-lint-code' }, [
        oxlintAudit('no-debugger', { kind: 'code', file: 'vite.config.ts' }),
      ]),
      ...base.tools.slice(1),
    ],
  };
}

const OXLINT_FINDING = {
  tool: 'oxlint',
  ruleId: 'no-debugger',
  severity: 'error',
  message: '`debugger` statement is not allowed',
  file: 'src/scripts/menu.ts',
  line: 14,
  column: 7,
  fixable: false,
  category: 'code',
  icon: 'braces',
};

// ----- the fake main -----

const withBuild = (status) => ({
  ...status,
  build: { manager: 'npm', gates: { eslint: { state: 'off' }, stylelint: { state: 'off' }, lighthouse: { state: 'off' } } },
});
const main = { status: nonViteStatus(), calls: [] };
window.avb = new Proxy(
  {
    lintAuditsStatus: async () => {
      main.calls.push(['status']);
      return { ok: true, value: withBuild(main.status) };
    },
    runLintAudits: async ({ request }) => {
      main.calls.push(['run', request.tool, request.scope.kind]);
      return { ok: true, value: { tool: request.tool, scope: request.scope, runId: 1, findings: [OXLINT_FINDING], silences: [], fileCount: 1, tookMs: 5 } };
    },
    cancelLintAudits: async () => ({ ok: true, value: { cancelled: true } }),
    planLintAudits: async ({ request }) => {
      main.calls.push(['plan', request.operation]);
      return { ok: false, error: { code: 'set-in-code', detail: 'vite.config.ts' } };
    },
    openExternal: async () => ({ ok: true }),
    projectMetadata: async () => ({ ok: true, value: {} }),
    writeProjectMetadata: async (input) => ({ ok: true, value: { source: input.write.source } }),
    listApps: async () => ({ ok: true, value: [] }),
    readPage: async () => ({}),
  },
  { get: (known, name) => known[name] ?? (String(name).startsWith('on') ? () => () => {} : async () => ({})) },
);

const toasts = [];
lint.subscribeErrorToasts(
  (notice) => toasts.push(notice),
  () => {},
);
lint.setActualRole(lint.ADMIN_VIEW);

// ----- helpers -----

const settle = () => act(async () => new Promise((resolve) => setImmediate(resolve)));
async function settleMany(count = 4) {
  for (let index = 0; index < count; index += 1) {
    await settle();
  }
}
const byText = (selector, text, scope = document) => [...scope.querySelectorAll(selector)].find((element) => element.textContent.trim() === text);
const byTextStart = (selector, text, scope = document) => [...scope.querySelectorAll(selector)].find((element) => element.textContent.trim().startsWith(text));
async function click(element, what) {
  assert.ok(element, `${what} is drawn`);
  await act(async () => element.click());
  await settleMany();
}

const reveals = [];
function panelProps() {
  return {
    project: { path: PROJECT, name: 'site' },
    fixDeps: () => ({}),
    onReveal: (...args) => reveals.push(args),
    onHover: () => {},
    onCreatePage: () => {},
    routes: ['/'],
    showToast: (message, kind) => toasts.push({ message, kind }),
    measure: () => ({ projectPath: PROJECT, devUrl: undefined, current: undefined, pages: [{ route: '/', file: 'src/pages/index.astro' }] }),
    pages: () => [{ route: '/', file: 'src/pages/index.astro' }],
    sources: () => ({ current: undefined, all: [] }),
    onConfigure: () => {},
  };
}

let root;
let container;
async function mount(element) {
  if (root !== undefined) {
    await act(async () => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(React.createElement(React.Fragment, undefined, element, React.createElement(lint.ConfirmHost))));
  await settleMany();
}

async function loadProject(status, oxlintFindings = []) {
  main.status = status;
  main.calls.length = 0;
  toasts.length = 0;
  reveals.length = 0;
  lint.resetAuditState(PROJECT);
  lint.resetLintAuditsState(PROJECT);
  await act(async () => lint.refreshLintStatus(PROJECT, lint.ENGLISH_TRANSLATE));
  const idle = { running: false, findings: [], silences: [], finishedAt: 1, problem: undefined };
  await act(async () =>
    lint.updateLintAuditsState((current) => ({
      ...current,
      runs: { eslint: idle, oxlint: { ...idle, findings: oxlintFindings }, stylelint: idle, lighthouse: idle },
    })),
  );
}

// ----- tests -----

test('a non-Vite project names Oxlint nowhere: no tool row, no picker group, no Settings tab, no run', async () => {
  await loadProject(nonViteStatus());
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  assert.equal(document.body.textContent.includes('Oxlint'), false, 'the panel never says Oxlint');
  await click(byText('button', 'Add recommended audits', document.querySelector('[data-lint-empty]')), 'Add recommended audits');
  const picker = document.querySelector('.lint-picker-dialog');
  assert.ok(picker);
  assert.deepEqual(
    [...picker.querySelectorAll('.lint-picker-group h5')].map((heading) => heading.textContent),
    ['ESLint', 'Stylelint', 'Lighthouse'],
  );
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  assert.deepEqual(
    [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent),
    ['Stacki', 'ESLint', 'Stylelint', 'Lighthouse'],
  );
  await act(async () => lint.runLintTool(PROJECT, 'oxlint', { kind: 'project' }, lint.ENGLISH_TRANSLATE));
  assert.equal(
    main.calls.some((call) => call[0] === 'run'),
    false,
    'a tool main does not offer never runs',
  );
});

test('a Vite project offers Oxlint: its group in the picker says what it cannot check, with the Central braces icon', async () => {
  await loadProject(viteStatus());
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await click(byText('button', 'Add recommended audits', document.querySelector('[data-lint-empty]')), 'Add recommended audits');
  const picker = document.querySelector('.lint-picker-dialog');
  const groups = [...picker.querySelectorAll('.lint-picker-group')];
  assert.deepEqual(
    groups.map((group) => group.querySelector('h5').textContent),
    ['ESLint', 'Oxlint', 'Stylelint', 'Lighthouse'],
  );
  const oxlint = groups[1];
  assert.ok(oxlint.textContent.includes(ASTRO_INFO), 'the (i) says markup rules need ESLint with eslint-plugin-astro');
  assert.equal(oxlint.querySelector('[title]') ?? undefined, undefined, 'no native title tooltip');
  const mark = oxlint.querySelector('[data-tool-logo="oxlint"]');
  assert.ok(mark, 'a mark beside the name');
  assert.ok(mark.querySelector('svg[data-central-icon]'), 'drawn from the Central icon set, not Oxlint’s own artwork');
  assert.equal(groups[0].textContent.includes(ASTRO_INFO), false, 'only Oxlint’s group says it');
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  assert.deepEqual(
    [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent),
    ['Stacki', 'ESLint', 'Oxlint', 'Stylelint', 'Lighthouse'],
  );
});

test('a Vite+ lint block built with code: the row says Stacki only reads it, the rule is locked, and no build card is drawn', async () => {
  await loadProject(vitePlusCodeStatus(), [OXLINT_FINDING]);
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  await click(byTextStart('[role="tab"]', 'Oxlint'), 'the Oxlint tab');
  const row = document.querySelector('.lint-tool-row[data-lint-tool="oxlint"]');
  assert.ok(row, 'Oxlint’s setup row');
  assert.match(row.textContent, /The lint block in vite\.config\.ts is built with code, so Stacki only reads it\./);
  assert.ok(row.textContent.includes(ASTRO_INFO));
  assert.equal(document.querySelector('[data-lint-build="oxlint"]') ?? undefined, undefined, 'Oxlint has no "Run when the site builds" card');
  const settings = document.querySelector('[data-lint-settings="oxlint"]');
  const rule = settings.querySelector('.lint-audit-row[data-lint-rule="no-debugger"]');
  assert.ok(rule.querySelector('.lint-readonly'), 'a rule in a lint block built with code is read-only');
  assert.match(rule.querySelector('.lint-readonly').getAttribute('data-tooltip'), /vite\.config\.ts/);
  assert.equal(toasts.length, 0, 'nothing failed');
});

test('Oxlint’s findings list with their tool tag and open the file at the line', async () => {
  await loadProject(vitePlusCodeStatus(), [OXLINT_FINDING]);
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const rule = document.querySelector('[data-lint-rule="oxlint:no-debugger"]');
  assert.ok(rule, 'the Oxlint rule is listed');
  assert.equal(rule.querySelector('.lint-source-tag').textContent, 'Oxlint');
  await click(rule.querySelector('.audits-row'), 'the Oxlint rule');
  assert.match(rule.textContent, /menu\.ts:14:7/);
  await click(rule.querySelector('.lint-occurrence-row'), 'the Oxlint finding');
  assert.deepEqual(reveals.at(-1), ['src/scripts/menu.ts', undefined, undefined, { tag: 'file', line: 14, column: 7 }]);
  await act(async () => lint.runLintTool(PROJECT, 'oxlint', { kind: 'project' }, lint.ENGLISH_TRANSLATE));
  assert.deepEqual(
    main.calls.filter((call) => call[0] === 'run'),
    [['run', 'oxlint', 'project']],
    'offered and configured: it runs like ESLint',
  );
});
