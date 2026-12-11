// Goal: the project's own ESLint, Stylelint and Lighthouse CI audits work in the Audits panel and in Settings → Audits as
// docs/lint-audits.md says. The pure parts: findings group by tool and rule under the panel's priorities and categories;
// a line becomes the element that holds it; a measured page becomes its route; "Your own audit" becomes the tool's rule
// (a second entry added to a rule the project has, never replacing it; a rule set in code refused); the friendly option
// fields round-trip. The screens: every setup state draws its row and its one next step (Install shows the packages first;
// Finish setup shows the lines and writes nothing on Not now; a config error shows the tool's words; no Chrome is said
// plainly); a project with nothing set up sees one "Add recommended audits" card; the recommended picker ticks what can be
// added, shows "Already set" rows ticked and disabled, plans before it writes, reports what is skipped and never replaces
// it, and offers Undo; findings of all three tools list with their tool, message and place, and go where they point;
// each addable row's severity is a choice (Error or Warning, the red and orange tags with their icons) carried by the add
// only where it differs, shown in the footer and the review; a rule with thousands of findings draws in batches; Settings changes a severity, removes a rule and adds one of your
// own, each after its dry run and with Undo; a rule set in code is read-only and says where to change it; failures are
// toasts, never text added to a screen; a late run answer is dropped.
// Method: bundle the real modules with esbuild and mount the real AuditsPanel and AuditsSettings in jsdom over a FAKE
// main: an in-memory lint-audits service that answers the six channels with contract-shaped values and records every
// call. No tool, browser or project on disk is touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const output = repoPath('node_modules/.stacki-test/lint-audits-ui.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { default as AuditsPanel } from './src/features/audits/AuditsPanel';",
      "export { AuditsSettings } from './src/app/settings/AuditsSettings';",
      "export { requestAuditsTool } from './src/app/settings/auditsToolRequest';",
      "export { ConfirmHost } from './src/ui/ConfirmDialog';",
      "export { resetAuditState, updateAuditState, auditState } from './src/features/audits/auditStore';",
      "export { claimFirstLighthouseRun, lintAuditsState, resetLintAuditsState, updateLintAuditsState } from './src/features/audits/lint/lintAuditsStore';",
      "export { refreshLintStatus, runLintTool } from './src/features/audits/lint/useLintAuditRunner';",
      "export { lintView, groupByRule } from './src/features/audits/lint/lintView';",
      "export { offsetOfLine, trailAtOffset, pageOfAddress } from './src/features/audits/lint/lintPlaces';",
      "export { customRuleOperation, checkCustomRule, EMPTY_CUSTOM_RULE_FORM } from './src/features/audits/lint/lintCustomRule';",
      "export { optionField, optionsWithField, fieldText } from './src/features/audits/lint/lintOptionFields';",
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
const PLAN_DIGEST = 'b'.repeat(64);

// ----- contract-shaped fixtures -----

const audit = (tool, ruleId, extra = {}) => ({
  tool,
  ruleId,
  severity: 'error',
  enabled: true,
  options: [],
  source: { kind: 'stacki', file: tool === 'eslint' ? 'eslint.stacki.json' : 'stylelint.stacki.json' },
  category: 'accessibility',
  icon: 'image',
  priority: 'high',
  title: ruleId,
  fixable: false,
  ...extra,
});
const recommended = (tool, id, ruleId, extra = {}) => ({
  id,
  tool,
  ruleId,
  title: `Title of ${ruleId}`,
  why: `Why ${ruleId} matters.`,
  category: 'accessibility',
  icon: 'image',
  state: 'available',
  severity: 'error',
  missingPackages: [],
  ...extra,
});
const install = (names) => ({
  manager: 'npm',
  section: 'devDependencies',
  packages: names.map((name) => ({ name, version: '1.0.0' })),
  command: `npm install --save-dev ${names.map((name) => `${name}@1.0.0`).join(' ')}`,
});
const tool = (name, setup, audits = [], recs = []) => ({ tool: name, setup, audits, recommended: recs });
const finding = (tool, ruleId, extra = {}) => ({
  tool,
  ruleId,
  severity: 'error',
  message: `${ruleId} found`,
  fixable: false,
  category: 'accessibility',
  icon: 'image',
  ...extra,
});

const WIRING_CHANGE = { file: 'eslint.config.mjs', line: 1, removed: [], added: ["import stackiAudits from './eslint.stacki.mjs';"], more: 0, created: false };

/** A project with nothing set up: every tool not installed or without a config. */
function unsetStatus() {
  return {
    revision: DIGEST,
    tools: [
      tool(
        'eslint',
        { state: 'not-installed', install: install(['eslint']) },
        [],
        [
          recommended('eslint', 'eslint-alt', 'astro/jsx-a11y/alt-text', { missingPackages: [{ name: 'eslint-plugin-astro', version: '3.2.3' }] }),
          recommended('eslint', 'eslint-no-alert', 'no-alert', { category: 'code', icon: 'braces', severity: 'warning' }),
          recommended('eslint', 'eslint-no-eval', 'no-eval', { category: 'code', icon: 'braces' }),
        ],
      ),
      tool(
        'stylelint',
        { state: 'no-config', version: '18.2.0' },
        [],
        [
          recommended('stylelint', 'stylelint-no-hex', 'color-no-hex', { category: 'css', icon: 'droplet' }),
          recommended('stylelint', 'stylelint-no-important', 'declaration-no-important', { category: 'css', icon: 'layers', severity: 'warning' }),
        ],
      ),
      tool(
        'lighthouse',
        { state: 'not-installed', install: install(['@lhci/cli']) },
        [],
        [recommended('lighthouse', 'lh-perf', 'categories:performance', { category: 'performance', icon: 'gauge' })],
      ),
    ],
  };
}

/** A project set up with all three tools, a rule set in code, one already-set recommended rule. */
function configuredStatus() {
  return {
    revision: DIGEST,
    tools: [
      tool(
        'eslint',
        { state: 'configured', version: '10.16.0', configFile: 'eslint.config.mjs', managedFile: 'eslint.stacki.json' },
        [
          audit('eslint', 'astro/jsx-a11y/alt-text', { title: 'Enforce alt text', docsUrl: 'https://example.test/alt-text', recommendedId: 'eslint-alt' }),
          audit('eslint', 'no-console', {
            severity: 'warning',
            priority: 'medium',
            category: 'code',
            icon: 'braces',
            source: { kind: 'code', file: 'eslint.config.mjs' },
          }),
          audit('eslint', 'no-debugger', { severity: 'off', enabled: false, priority: 'low', category: 'code', icon: 'braces' }),
        ],
        [
          recommended('eslint', 'eslint-alt', 'astro/jsx-a11y/alt-text', { state: 'already-set', currentSeverity: 'warning' }),
          recommended('eslint', 'eslint-no-alert', 'no-alert', { category: 'code', icon: 'braces', severity: 'warning' }),
          recommended('eslint', 'eslint-no-eval', 'no-eval', { category: 'code', icon: 'braces' }),
        ],
      ),
      tool(
        'stylelint',
        { state: 'configured', version: '18.2.0', configFile: '.stylelintrc.json', managedFile: 'stylelint.stacki.json' },
        [
          audit('stylelint', 'color-no-hex', {
            category: 'css',
            icon: 'droplet',
            severity: 'warning',
            priority: 'medium',
            source: { kind: 'data', file: '.stylelintrc.json', format: 'json' },
          }),
        ],
        [recommended('stylelint', 'stylelint-no-hex', 'color-no-hex', { state: 'already-set', currentSeverity: 'warning', category: 'css', icon: 'droplet' })],
      ),
      tool(
        'lighthouse',
        { state: 'configured', version: '0.16.1', configFile: 'lighthouserc.json' },
        [
          audit('lighthouse', 'categories:performance', {
            category: 'performance',
            icon: 'gauge',
            options: [{ minScore: 0.9 }],
            source: { kind: 'data', file: 'lighthouserc.json', format: 'json' },
          }),
        ],
        [],
      ),
    ],
  };
}

const FINDINGS = {
  eslint: [finding('eslint', 'astro/jsx-a11y/alt-text', { file: 'src/pages/index.astro', line: 4, column: 3, message: 'img elements must have an alt prop.' })],
  stylelint: [
    finding('stylelint', 'color-no-hex', {
      severity: 'warning',
      file: 'src/styles/site.css',
      line: 2,
      column: 10,
      message: 'Unexpected hex color "#fff"',
      category: 'css',
      icon: 'droplet',
    }),
  ],
  lighthouse: [
    finding('lighthouse', 'categories:performance', {
      page: 'http://localhost:4321/about/',
      message: 'Performance score 0.62 is below 0.9',
      measured: 'expected >= 0.9, found 0.62',
      category: 'performance',
      icon: 'gauge',
    }),
  ],
};

// ----- the fake main -----

/** What the build runs: nothing yet, for every status these tests use (BuildGateSection has its own suite). */
const withBuild = (status) =>
  status.build === undefined
    ? { ...status, build: { manager: 'npm', gates: { eslint: { state: 'off' }, stylelint: { state: 'off' }, lighthouse: { state: 'off' } } } }
    : status;

const main = {
  status: unsetStatus(),
  calls: [],
  /** Overrides for one plan, by operation kind. */
  planAnswer: undefined,
  runAnswer: undefined,
  /** True: every write moves the project's revision, and an apply made against an older one is refused, as the real main does. */
  movingRevision: false,
  writes: 0,
  /** Pages and components on disk, by absolute path, for readPage. */
  pages: new Map(),
};
/** A revision is a sha-256 hex: each write changes its last digit. */
const revisionAfter = (writes) => DIGEST.slice(0, DIGEST.length - 1) + String(writes % 10);
let undoCount = 0;
function planFor(operation) {
  if (main.planAnswer !== undefined) {
    return main.planAnswer(operation);
  }
  const base = { operation, revision: main.movingRevision ? revisionAfter(main.writes) : DIGEST, digest: PLAN_DIGEST, changes: [], skipped: [] };
  switch (operation.kind) {
    case 'install':
      return { ok: true, value: { ...base, install: install(operation.tool === 'lighthouse' ? ['@lhci/cli'] : ['eslint', 'eslint-plugin-astro']) } };
    case 'add-recommended':
      return {
        ok: true,
        value: {
          ...base,
          changes: [
            { file: `${operation.tool}.stacki.json`, line: 1, removed: [], added: operation.ids.map((id) => `"${id}": "error"`), more: 0, created: true },
          ],
        },
      };
    default:
      return {
        ok: true,
        value: { ...base, changes: [{ file: 'eslint.stacki.json', line: 3, removed: ['"x": "error"'], added: ['"x": "warn"'], more: 0, created: false }] },
      };
  }
}
window.avb = new Proxy(
  {
    lintAuditsStatus: async () => {
      main.calls.push(['status']);
      return { ok: true, value: withBuild(main.status) };
    },
    runLintAudits: async ({ request }) => {
      main.calls.push(['run', request.tool, request.scope.kind]);
      if (main.runAnswer !== undefined) {
        return main.runAnswer(request);
      }
      return {
        ok: true,
        value: { tool: request.tool, scope: request.scope, runId: 1, findings: FINDINGS[request.tool], silences: [], fileCount: 1, tookMs: 5 },
      };
    },
    cancelLintAudits: async () => ({ ok: true, value: { cancelled: true } }),
    planLintAudits: async ({ request }) => {
      main.calls.push(['plan', request.operation]);
      return planFor(request.operation);
    },
    applyLintAudits: async ({ request }) => {
      main.calls.push(['apply', request.operation, request.wiring]);
      if (main.movingRevision && request.revision !== revisionAfter(main.writes)) {
        return { ok: false, error: { code: 'changed' } };
      }
      main.writes += 1;
      undoCount += 1;
      return {
        ok: true,
        value: { status: withBuild(main.status), ...(request.operation.kind === 'install' ? {} : { undo: `abcdef${String(undoCount).padStart(2, '0')}` }) },
      };
    },
    revertLintAudits: async ({ request }) => {
      main.calls.push(['revert', request.token, request.direction]);
      return { ok: true, value: { status: withBuild(main.status), undo: request.token } };
    },
    openExternal: async (url) => {
      main.calls.push(['external', url]);
      return { ok: true };
    },
    projectMetadata: async () => ({ ok: true, value: {} }),
    writeProjectMetadata: async (input) => ({ ok: true, value: { source: input.write.source } }),
    listApps: async () => ({ ok: true, value: [] }),
    // A page or component on disk, read as main reads it (the parser, with source offsets); any other answers nothing.
    readPage: async (file) => {
      const source = main.pages.get(file);
      return source === undefined ? {} : { ...parsePage(source, { locs: true }), source, checksum: DIGEST };
    },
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
async function typeInto(input, value) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
}

const reveals = [];
function panelProps() {
  return {
    project: { path: PROJECT, name: 'site' },
    fixDeps: () => ({}),
    onReveal: (...args) => reveals.push(args),
    onHover: () => {},
    onCreatePage: () => {},
    routes: ['/', '/about'],
    showToast: (message, kind) => toasts.push({ message, kind }),
    measure: () => ({
      projectPath: PROJECT,
      devUrl: undefined,
      current: undefined,
      pages: [
        { route: '/', file: 'src/pages/index.astro' },
        { route: '/about', file: 'src/pages/about.astro' },
      ],
    }),
    pages: () => [
      { route: '/', file: 'src/pages/index.astro' },
      { route: '/about', file: 'src/pages/about.astro' },
      { route: '/404', file: 'src/pages/404.astro' },
      { route: '/blog/[slug]', file: 'src/pages/blog/[slug].astro' },
    ],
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

/**
 * A project's state as the runner leaves it: the status read, each static tool run, and Lighthouse CI's first run already
 * started (the panel was opened before), so these tests see only what they ask for. `firstOpen` leaves that first run to
 * the panel, with no Lighthouse results yet.
 */
async function loadProject(status, runs = {}, { firstOpen = false } = {}) {
  if (firstOpen && root !== undefined) {
    // The panel opens later, by the test: one left from the test before would start the run during the status read.
    await act(async () => root.unmount());
    root = undefined;
  }
  main.status = status;
  main.calls.length = 0;
  toasts.length = 0;
  reveals.length = 0;
  lint.resetAuditState(PROJECT);
  lint.resetLintAuditsState(PROJECT);
  if (!firstOpen) {
    // Claimed before the status read, which would let a panel still mounted from the test before start it.
    assert.equal(lint.claimFirstLighthouseRun(PROJECT), true);
  }
  await act(async () => lint.refreshLintStatus(PROJECT, lint.ENGLISH_TRANSLATE));
  await act(async () =>
    lint.updateLintAuditsState((current) => ({
      ...current,
      runs: {
        eslint: { running: false, findings: runs.eslint ?? [], silences: runs.eslintSilences ?? [], finishedAt: 1, problem: undefined },
        oxlint: { running: false, findings: runs.oxlint ?? [], silences: [], finishedAt: 1, problem: undefined },
        stylelint: { running: false, findings: runs.stylelint ?? [], silences: [], finishedAt: 1, problem: undefined },
        lighthouse: { running: false, findings: runs.lighthouse ?? [], silences: [], finishedAt: firstOpen ? undefined : 1, problem: undefined },
      },
    })),
  );
}

const callsOf = (kind) => main.calls.filter((call) => call[0] === kind);

// ----- pure parts -----

test('the panel names a rule by the person’s own name for it, before any other title', () => {
  const status = configuredStatus();
  status.tools[0].audits[0].name = 'Every image says what it shows';
  const [rule] = lint.groupByRule(FINDINGS.eslint, status.tools);
  assert.equal(rule.title, 'Every image says what it shows');
});

test('findings group by tool and rule under the panel priorities, counted by category, with lint-only categories', () => {
  const findings = [
    ...FINDINGS.eslint,
    ...FINDINGS.eslint,
    ...FINDINGS.stylelint,
    ...FINDINGS.lighthouse,
    finding('eslint', 'no-console', { category: 'code', icon: 'braces', severity: 'warning' }),
  ];
  const view = lint.lintView({ findings, tools: configuredStatus().tools, filter: 'all', search: '' });
  assert.equal(view.counts.all, 5);
  assert.equal(view.counts.accessibility, 2);
  assert.equal(view.counts.tokens, 1, 'CSS findings count under Design tokens');
  assert.equal(view.counts.performance, 1);
  assert.deepEqual(
    view.lintCategories.map((entry) => [entry.category, entry.count]),
    [['code', 1]],
    'code findings get a category of their own, listed only while there are some',
  );
  assert.deepEqual(
    view.groups.high.map((rule) => [rule.key, rule.findings.length, rule.title]),
    [
      ['lint:eslint:astro/jsx-a11y/alt-text', 2, 'Title of astro/jsx-a11y/alt-text'],
      ['lint:lighthouse:categories:performance', 1, 'categories:performance'],
    ],
    'a recommended rule shows Stacki’s plain title; the priority comes from the tool’s status',
  );
  assert.deepEqual(
    view.groups.medium.map((rule) => rule.key),
    ['lint:stylelint:color-no-hex', 'lint:eslint:no-console'],
  );
  const filtered = lint.lintView({ findings, tools: [], filter: 'tokens', search: '' });
  assert.equal(filtered.shownCount, 1);
  const searched = lint.lintView({ findings, tools: [], filter: 'all', search: 'hex site.css' });
  assert.equal(searched.shownCount, 1, 'search reads the message, the rule and the place');
  assert.equal(lint.lintView({ findings: [], tools: [], filter: 'all', search: '' }).shownCount, 0);
});

test('a line becomes the deepest element that holds it, and a measured page its route', () => {
  const source = '---\n---\n<main>\n  <img src="a.png">\n</main>\n';
  const imgStart = source.indexOf('<img');
  const nodes = [
    {
      kind: 'element',
      tag: 'main',
      start: source.indexOf('<main>'),
      end: source.indexOf('</main>') + 7,
      children: [{ kind: 'element', tag: 'img', start: imgStart, end: imgStart + 18, children: [] }],
    },
  ];
  assert.equal(lint.offsetOfLine(source, 4), source.indexOf('  <img'));
  assert.equal(lint.offsetOfLine(source, 99), source.length, 'a line past the end is the end');
  assert.deepEqual(lint.trailAtOffset(nodes, lint.offsetOfLine(source, 4) + 2), [0, 0]);
  assert.deepEqual(lint.trailAtOffset(nodes, lint.offsetOfLine(source, 3)), [0]);
  assert.equal(lint.trailAtOffset(nodes, 0), undefined, 'the frontmatter holds no element');
  // The address forms in full: lintPlaces.test.js.
  const pages = [
    { route: '/', file: 'index.astro' },
    { route: '/about', file: 'about.astro' },
  ];
  assert.equal(lint.pageOfAddress('http://localhost:4321/about/', pages)?.file, 'about.astro');
  assert.equal(lint.pageOfAddress('http://localhost:4321/', pages)?.file, 'index.astro');
  assert.equal(lint.pageOfAddress('http://localhost:4321/gone/', pages), undefined);
});

test('your own audit becomes the tool’s rule; a second one adds to the rule; code and bad input are refused', () => {
  const form = { ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'value', target: 'color', detail: 'red', message: 'Use a variable' };
  const added = lint.customRuleOperation('stylelint', form, undefined);
  assert.deepEqual(added, {
    ok: true,
    value: {
      kind: 'add-rule',
      tool: 'stylelint',
      ruleId: 'declaration-property-value-disallowed-list',
      severity: 'warning',
      options: [{ color: ['red'] }, { message: 'Use a variable' }],
    },
  });
  const existing = { options: [{ color: ['blue'], margin: ['/px$/'] }, { message: 'Kept' }], source: { kind: 'stacki', file: 'stylelint.stacki.json' } };
  const merged = lint.customRuleOperation('stylelint', form, existing);
  assert.deepEqual(merged.value, {
    kind: 'set-options',
    tool: 'stylelint',
    ruleId: 'declaration-property-value-disallowed-list',
    options: [{ color: ['blue', 'red'], margin: ['/px$/'] }, { message: 'Kept' }],
  });
  const inCode = lint.customRuleOperation('stylelint', form, { ...existing, source: { kind: 'code', file: 'stylelint.config.js' } });
  assert.deepEqual(inCode.error, { field: 'rule', reason: 'set-in-code', file: 'stylelint.config.js' });
  const imports = lint.customRuleOperation(
    'eslint',
    { ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'import', target: 'lodash', message: 'Use the platform' },
    {
      options: [{ paths: [{ name: 'moment' }] }],
      source: { kind: 'data', file: '.eslintrc.json', format: 'json' },
    },
  );
  assert.deepEqual(imports.value.options, [{ paths: [{ name: 'moment' }, { name: 'lodash', message: 'Use the platform' }] }]);
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'unit', target: '' }).error, { field: 'target', reason: 'empty' });
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'score', detail: '120' }).error, { field: 'detail', reason: 'score' });
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'score', detail: '90' }).value, [{ minScore: 0.9 }]);
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'rule', target: 'max nesting', detail: '' }).error, {
    field: 'target',
    reason: 'spaces',
  });
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'rule', target: 'max-nesting-depth', detail: '{' }).error, {
    field: 'detail',
    reason: 'json',
  });
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'rule', target: 'max-nesting-depth', detail: '{"a":1}' }).error, {
    field: 'detail',
    reason: 'not-list',
  });
  assert.deepEqual(lint.checkCustomRule({ ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'rule', target: 'max-nesting-depth', detail: '[3]' }).value, [3]);
  const rule = lint.customRuleOperation('stylelint', { ...lint.EMPTY_CUSTOM_RULE_FORM, kind: 'rule', target: 'max-nesting-depth', detail: '[3]' }, existing);
  assert.equal(rule.error.reason, 'already-set', 'a rule by name the project already sets is never replaced');
});

test('friendly option fields round-trip and refuse what the rule does not take', () => {
  const score = { tool: 'lighthouse', options: [{ minScore: 0.9, aggregationMethod: 'median' }] };
  const field = lint.optionField(score);
  assert.deepEqual(field, { kind: 'min-score', percent: 90 });
  assert.equal(lint.fieldText(field), '90');
  assert.deepEqual(lint.optionsWithField(score, field, '75'), [{ minScore: 0.75, aggregationMethod: 'median' }], 'other options are kept');
  assert.equal(lint.optionsWithField(score, field, '150'), undefined);
  const depth = { tool: 'stylelint', options: [3, { ignore: ['blockless-at-rules'] }] };
  assert.deepEqual(lint.optionField(depth), { kind: 'number', value: 3 });
  assert.deepEqual(lint.optionsWithField(depth, lint.optionField(depth), '4'), [4, { ignore: ['blockless-at-rules'] }]);
  assert.equal(lint.optionsWithField(depth, lint.optionField(depth), '2.5'), undefined);
  const units = { tool: 'stylelint', options: [['rem', '%']] };
  assert.deepEqual(lint.optionField(units), { kind: 'words', words: ['rem', '%'] });
  assert.deepEqual(lint.optionsWithField(units, lint.optionField(units), 'rem, em, rem'), [['rem', 'em']]);
  assert.equal(lint.optionField({ tool: 'eslint', options: [{ allow: ['warn'] }] }), undefined, 'any other shape is edited as code');
});

// ----- the panel -----

test('nothing set up: one calm card; the picker ticks the default set, plans (install first) and writes only after review', async () => {
  await loadProject(unsetStatus());
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const card = document.querySelector('[data-lint-empty]');
  assert.ok(card, 'the Add recommended audits card shows');
  assert.equal(document.querySelectorAll('.lint-tool-row').length, 0, 'no wall of tool rows when nothing is set up');
  const button = byText('button', 'Add recommended audits', card);
  assert.ok(button.classList.contains('primary'), 'the card’s action is the blue primary');
  await click(button, 'Add recommended audits');
  const picker = document.querySelector('.lint-picker-dialog');
  assert.ok(picker, 'the picker opens');
  const rows = [...picker.querySelectorAll('[role="checkbox"]')];
  assert.equal(rows.length, 6);
  assert.ok(
    rows.every((row) => row.getAttribute('aria-checked') === 'true'),
    'every addable row starts ticked: one click adds the default set',
  );
  assert.equal(picker.querySelector('.lint-picker-count-text').textContent, '6 audits will be added');
  await click(rows[1], 'the no-alert row');
  assert.equal(picker.querySelector('.lint-picker-count-text').textContent, '5 audits will be added');
  assert.equal(callsOf('apply').length, 0, 'nothing is written while choosing');
  await click(byText('button', 'Review changes'), 'Review changes');
  const plans = callsOf('plan').map((call) => call[1]);
  assert.deepEqual(
    plans.map((operation) => [operation.tool, operation.kind, operation.recommendedIds ?? operation.ids]),
    [
      ['eslint', 'install', ['eslint-alt', 'eslint-no-eval']],
      ['stylelint', 'add-recommended', ['stylelint-no-hex', 'stylelint-no-important']],
      ['lighthouse', 'install', ['lh-perf']],
    ],
    'a tool not installed, or a rule whose plugin is missing, installs first; the rest are planned as adds',
  );
  const review = document.querySelector('.lint-picker-dialog');
  assert.deepEqual(
    [...review.querySelectorAll('[data-review-tool]')].map((section) => [
      section.getAttribute('data-review-tool'),
      section.getAttribute('data-review-kind'),
      section.querySelector('[data-tool-logo]')?.getAttribute('data-tool-logo'),
      section.querySelector('.lint-plan-chip').textContent,
      section.querySelector('[data-installs-first]')?.textContent,
    ]),
    [
      ['eslint', 'install', 'eslint', '2 audits', 'Installs first'],
      ['stylelint', 'add', 'stylelint', '2 audits', undefined],
      ['lighthouse', 'install', 'lighthouse', '1 audit', 'Installs first'],
    ],
    'each tool’s header is its mark, its name, a quiet count, and "Installs first" only where it installs',
  );
  assert.ok(
    [...review.querySelectorAll('[data-tool-logo]')].every((logo) => logo.getAttribute('aria-hidden') === 'true'),
    'the marks are decorative: the name beside each is the accessible text',
  );
  assert.deepEqual(
    [...review.querySelectorAll('[data-package]')].map((row) => row.getAttribute('data-package')),
    ['eslint', 'eslint-plugin-astro', '@lhci/cli'],
    'the install’s packages are listed by name, with their versions',
  );
  assert.doesNotMatch(review.textContent, /npm install --save-dev/, 'the command, which repeats the list, starts folded');
  const toggle = review.querySelector('[data-command-toggle]');
  assert.equal(toggle.textContent, 'Show command');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  await click(toggle, 'Show command');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(toggle.textContent, 'Hide command');
  assert.match(
    review.querySelector('.lint-plan-command').textContent,
    /npm install --save-dev eslint@1\.0\.0 eslint-plugin-astro@1\.0\.0/,
    'opened, the command shows',
  );
  const notes = review.querySelectorAll('[data-install-note]');
  assert.equal(notes.length, 1, 'how an install is kept safe is said once, not per tool');
  assert.match(notes[0].textContent, /Install scripts are blocked/);
  assert.equal(review.querySelector('[data-review-apply]').textContent, 'Install 3 packages', 'the main button says what it does');
  assert.equal(callsOf('apply').length, 0, 'still nothing written');
  main.calls.length = 0;
  await click(byText('button', 'Install 3 packages'), 'Install 3 packages');
  assert.deepEqual(
    callsOf('apply').map((call) => call[1].kind),
    ['install', 'install'],
    'the installs run; the adds are planned again against the installed tools and shown before they are written',
  );
  assert.ok(document.querySelector('.lint-picker-dialog'), 'the review shows again');
  assert.equal(callsOf('plan').length, 4, 'three reviewed plans, and the second install planned again after the first moved the revision');
});

test('installing several tools in one go plans each again after the one before it, so a moved revision never refuses it', async () => {
  main.movingRevision = true;
  main.writes = 0;
  try {
    await loadProject(unsetStatus());
    await mount(React.createElement(lint.AuditsPanel, panelProps()));
    await click(byText('button', 'Add recommended audits', document.querySelector('[data-lint-empty]')), 'Add recommended audits');
    await click(byText('button', 'Review changes'), 'Review changes');
    main.calls.length = 0;
    await click(byText('button', 'Install 3 packages'), 'Install 3 packages');
    assert.deepEqual(
      callsOf('apply').map((call) => call[1].kind),
      ['install', 'install'],
      'both installs ran: the second was planned again against the revision the first left (it would be refused as changed otherwise)',
    );
    assert.deepEqual(
      callsOf('plan').map((call) => call[1].kind),
      ['install', 'install', 'add-recommended', 'install'],
      'the second install is planned again (the first is the reviewed plan), then the review plans the three tools afresh',
    );
  } finally {
    main.movingRevision = false;
  }
});

test('rules the project already sets are shown "Already set", ticked and disabled, reported as skipped and never replaced; Undo reverts', async () => {
  await loadProject(configuredStatus());
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await click(document.querySelector('.panel-header .more-menu-button'), 'the panel ⋯');
  await click(byText('[role="menuitem"]', 'Recommended audits…'), 'Recommended audits…');
  const picker = document.querySelector('.lint-picker-dialog');
  const set = [...picker.querySelectorAll('[role="checkbox"]')].filter((row) => row.disabled);
  assert.equal(set.length, 2);
  assert.ok(set.every((row) => row.getAttribute('aria-checked') === 'true'));
  const setRow = set[0].closest('.lint-picker-row');
  assert.match(setRow.textContent, /Already set · Warning/, 'with the project’s own severity');
  assert.equal(setRow.querySelector('.dd-trigger') ?? undefined, undefined, 'an already-set row has no severity choice');
  assert.equal(setRow.querySelector('.lint-severity-tag').getAttribute('data-severity'), 'warning', 'its severity is the read-only tag');
  assert.equal(picker.querySelector('.lint-picker-count-text').textContent, '2 audits will be added', 'only what can be added is counted');
  main.planAnswer = (operation) => ({
    ok: true,
    value: {
      operation,
      revision: DIGEST,
      digest: PLAN_DIGEST,
      changes: [{ file: 'eslint.stacki.json', line: 2, removed: [], added: ['"no-alert": "warn"'], more: 0, created: false }],
      // `no-eval` was set in the project meanwhile: the plan leaves it alone.
      skipped: [{ ruleId: 'no-eval', reason: 'already-set', severity: 'warning' }],
    },
  });
  await click(byText('button', 'Review changes'), 'Review changes');
  const review = document.querySelector('.lint-picker-dialog');
  assert.match(review.textContent, /1 rule is already set and is left alone/);
  assert.equal(review.querySelector('[data-review-tool="eslint"] .lint-plan-chip').textContent, '1 audit', 'the count says what is really added');
  assert.equal(review.querySelectorAll('[data-install-note]').length, 0, 'nothing installs, so no install note');
  assert.match(review.textContent, /kept as it is: Warning/);
  assert.match(review.textContent, /eslint\.stacki\.json/, 'the file and its lines are shown');
  await click(byText('.modal-footer button', 'Add 1 audit'), 'Add 1 audit');
  main.planAnswer = undefined;
  const applies = callsOf('apply');
  assert.equal(applies.length, 1);
  assert.deepEqual(
    applies[0][1],
    { kind: 'add-recommended', tool: 'eslint', ids: ['eslint-no-alert', 'eslint-no-eval'] },
    'only the picked entries; a rule shown as already set is never sent',
  );
  const done = toasts.find((toast) => toast.message === '1 audit added');
  assert.ok(done, 'a toast says what was added');
  assert.equal(done.recovery[0].label, 'Undo');
  await act(async () => done.recovery[0].run());
  await settleMany();
  assert.deepEqual(callsOf('revert')[0].slice(2), ['undo']);
});

/** The severity tags a scope draws, as [severity, words, Central icon] (the icon proves the tag is not a bare word). */
function tagsIn(scope) {
  return [...scope.querySelectorAll('.lint-severity-tag')].map((tag) => [
    tag.getAttribute('data-severity'),
    tag.textContent.trim(),
    tag.querySelector('svg')?.getAttribute('data-central-icon'),
  ]);
}

async function openPicker() {
  await loadProject(configuredStatus());
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await click(document.querySelector('.panel-header .more-menu-button'), 'the panel ⋯');
  await click(byText('[role="menuitem"]', 'Recommended audits…'), 'Recommended audits…');
  return document.querySelector('.lint-picker-dialog');
}

test('the picker: each addable row chooses Error or Warning before it is added; the add, footer and review carry the choice', async () => {
  const picker = await openPicker();
  const row = (id) => picker.querySelector(`[data-recommended="${id}"]`);
  const trigger = (id) => row(id).querySelector('.dd-trigger');
  // The trigger is the recommended severity's tag: its word, its icon and its color class.
  assert.equal(trigger('eslint-no-alert').textContent, 'Warning');
  assert.ok(trigger('eslint-no-alert').classList.contains('warning'));
  assert.equal(trigger('eslint-no-alert').querySelector('svg').getAttribute('data-central-icon'), 'warning');
  assert.equal(trigger('eslint-no-eval').textContent, 'Error');
  assert.ok(trigger('eslint-no-eval').classList.contains('error'));
  assert.equal(trigger('eslint-no-eval').querySelector('svg').getAttribute('data-central-icon'), 'exclamationCircle');
  assert.equal(trigger('eslint-no-eval').getAttribute('aria-label'), 'How loud “Title of no-eval” is');
  assert.deepEqual(
    tagsIn(picker.querySelector('.lint-picker-count')),
    [
      ['error', '1', 'exclamationCircle'],
      ['warning', '1', 'warning'],
    ],
    'the footer counts each severity',
  );

  await click(trigger('eslint-no-eval'), 'no-eval’s severity');
  const options = [...document.querySelectorAll('.lint-severity-menu [role="option"]')];
  assert.deepEqual(
    options.map((option) => tagsIn(option)[0]),
    [
      ['error', 'Error', 'exclamationCircle'],
      ['warning', 'Warning', 'warning'],
    ],
    'Error and Warning as the tags with their icons; no Off before a rule is added (an unticked row is not added)',
  );
  assert.equal(options[1].querySelector('.dd-description').textContent, 'Shown, but a build still passes');
  assert.ok(options[0].querySelector('.dd-check svg'), 'the check ends the chosen row');
  assert.equal(options[1].querySelector('.dd-check svg') ?? undefined, undefined);
  await click(options[1], 'Warning');
  assert.equal(trigger('eslint-no-eval').textContent, 'Warning');
  assert.equal(row('eslint-no-eval').querySelector('[role="checkbox"]').getAttribute('aria-checked'), 'true', 'changing the severity keeps the tick');
  assert.equal(picker.querySelector('.lint-picker-count-text').textContent, '2 audits will be added');
  assert.deepEqual(tagsIn(picker.querySelector('.lint-picker-count')), [['warning', '2', 'warning']]);

  // Unticking a row keeps its choice but sends nothing for it; ticking it again brings the choice back.
  await click(row('eslint-no-alert').querySelector('[role="checkbox"]'), 'untick no-alert');
  assert.equal(trigger('eslint-no-alert').textContent, 'Warning', 'unticking leaves the severity alone');
  await click(trigger('eslint-no-alert'), 'no-alert’s severity');
  await click(document.querySelectorAll('.lint-severity-menu [role="option"]')[0], 'Error');
  assert.equal(row('eslint-no-alert').querySelector('[role="checkbox"]').getAttribute('aria-checked'), 'false', 'changing the severity does not tick');
  main.calls.length = 0;
  await click(byText('button', 'Review changes'), 'Review changes');
  assert.deepEqual(
    callsOf('plan').map((call) => call[1]),
    [{ kind: 'add-recommended', tool: 'eslint', ids: ['eslint-no-eval'], severities: { 'eslint-no-eval': 'warning' } }],
    'only the ticked row is sent, with the severity chosen for it',
  );
  const review = document.querySelector('.lint-picker-dialog');
  assert.deepEqual(
    [...review.querySelectorAll('[data-added-rule]')].map((item) => [item.getAttribute('data-added-rule'), tagsIn(item)[0][0]]),
    [['no-eval', 'warning']],
    'the review lists each added rule at its chosen severity',
  );
  await click(byText('button', 'Back'), 'Back');
  await click(row('eslint-no-alert').querySelector('[role="checkbox"]'), 'tick no-alert again');
  main.calls.length = 0;
  await click(byText('button', 'Review changes'), 'Review changes');
  await click(document.querySelector('[data-review-apply]'), 'Add 2 audits');
  assert.deepEqual(
    callsOf('apply').map((call) => call[1]),
    [
      {
        kind: 'add-recommended',
        tool: 'eslint',
        ids: ['eslint-no-alert', 'eslint-no-eval'],
        severities: { 'eslint-no-alert': 'error', 'eslint-no-eval': 'warning' },
      },
    ],
    'Apply writes the operation the review planned, choices and all',
  );
});

test('the picker: a choice set back to the recommended severity is not sent; the keyboard picks a severity', async () => {
  const picker = await openPicker();
  const trigger = picker.querySelector('[data-recommended="eslint-no-alert"] .dd-trigger');
  const key = (target, name) =>
    act(async () => void target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
  // Keyboard: Enter opens, the arrows move, Enter picks; the trigger names the open menu.
  await key(trigger, 'Enter');
  await settleMany();
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  await key(trigger, 'ArrowUp');
  await settleMany();
  await key(trigger, 'Enter');
  await settleMany();
  assert.equal(trigger.textContent, 'Error', 'ArrowUp then Enter picked Error');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  await click(trigger, 'no-alert’s severity');
  await click(document.querySelectorAll('.lint-severity-menu [role="option"]')[1], 'Warning');
  main.calls.length = 0;
  await click(byText('button', 'Review changes'), 'Review changes');
  assert.deepEqual(
    callsOf('plan').map((call) => call[1]),
    [{ kind: 'add-recommended', tool: 'eslint', ids: ['eslint-no-alert', 'eslint-no-eval'] }],
    'back at its recommended severity, nothing is carried',
  );
});

test('findings of all three tools list with their tool, message and place, and go where they point', async () => {
  await loadProject(configuredStatus(), FINDINGS);
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const rules = [...document.querySelectorAll('[data-lint-rule]')];
  assert.deepEqual(
    rules.map((row) => row.getAttribute('data-lint-rule')),
    ['eslint:astro/jsx-a11y/alt-text', 'lighthouse:categories:performance', 'stylelint:color-no-hex'],
    'high first, then medium, as Stacki’s own rules',
  );
  assert.deepEqual(
    rules.map((row) => row.querySelector('.lint-source-tag').textContent),
    ['ESLint', 'Lighthouse', 'Stylelint'],
  );
  assert.equal(document.querySelector('.audits-pill').textContent, '3', 'the header count includes the tools’ findings');
  // Stylelint: a stylesheet opens as code at the line.
  await click(rules[2].querySelector('.audits-row'), 'the Stylelint rule');
  assert.match(rules[2].textContent, /Unexpected hex color "#fff"/);
  assert.match(rules[2].textContent, /site\.css:2:10/);
  await click(rules[2].querySelector('.lint-occurrence-row'), 'the Stylelint finding');
  assert.deepEqual(reveals.at(-1), ['src/styles/site.css', undefined, undefined, { tag: 'file', line: 2, column: 10 }]);
  // Lighthouse: the measured page opens.
  await click(rules[1].querySelector('.audits-row'), 'the Lighthouse rule');
  assert.match(rules[1].textContent, /expected >= 0\.9, found 0\.62/);
  await click(rules[1].querySelector('.lint-occurrence-row'), 'the Lighthouse finding');
  assert.deepEqual(reveals.at(-1).slice(0, 2), ['src/pages/about.astro', undefined]);
  // ESLint in a page: the page opens (no tree read here, so nothing to select), with docs one click away.
  await click(rules[0].querySelector('.audits-row'), 'the ESLint rule');
  await click(rules[0].querySelector('.lint-occurrence-row'), 'the ESLint finding');
  assert.deepEqual(reveals.at(-1).slice(0, 2), ['src/pages/index.astro', undefined]);
  // The rule's description lives in the (i) tip, not in a paragraph; the Docs link stays visible in the row.
  const about = rules[0].querySelector('.lint-rule-about');
  assert.equal(rules[0].querySelector('.lint-rule-description') ?? undefined, undefined, 'no description paragraph');
  const hint = about.querySelector('button.settings-info');
  assert.ok(hint, 'the (i) hint sits in the rule id row');
  const described = document.getElementById(hint.getAttribute('aria-describedby'));
  assert.equal(described.textContent, 'Why astro/jsx-a11y/alt-text matters.', 'the hint carries the description for the tip and screen readers');
  assert.ok(about.querySelector('.lint-docs-link'), 'Docs stays visible');
  assert.ok(rules[0].querySelector('.lint-occurrence-row'), 'the findings follow directly');
  await click(rules[0].querySelector('.lint-docs-link'), 'Docs');
  assert.deepEqual(callsOf('external')[0], ['external', 'https://example.test/alt-text']);
  // After its first run Lighthouse is on demand: its row offers Rescan; the static tools show no button.
  const lighthouse = document.querySelector('[data-lint-tool="lighthouse"]');
  assert.equal(byText('button', 'Run', lighthouse), undefined, 'results exist: Rescan, not Run');
  main.calls.length = 0;
  await click(byText('button', 'Rescan', lighthouse), 'Rescan');
  assert.deepEqual(callsOf('run'), [['run', 'lighthouse', 'project']]);
  assert.equal(document.querySelector('[data-lint-tool="eslint"] button.lint-tool-button') ?? undefined, undefined);
});

test('Lighthouse runs by itself the first time the panel opens on a project; never again until Rescan', async () => {
  // First open: the panel starts one run over the project; the row shows Stop while it measures.
  await loadProject(configuredStatus(), FINDINGS, { firstOpen: true });
  let release;
  main.runAnswer = (request) =>
    new Promise((resolve) => {
      release = () =>
        resolve({
          ok: true,
          value: { tool: request.tool, scope: request.scope, runId: 7, findings: FINDINGS.lighthouse, silences: [], fileCount: 1, tookMs: 5 },
        });
    });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await waitFor({ what: 'the first Lighthouse run', read: () => callsOf('run').length, until: (count) => count === 1 });
  assert.deepEqual(callsOf('run'), [['run', 'lighthouse', 'project']]);
  const row = () => document.querySelector('[data-lint-tool="lighthouse"]');
  assert.ok(byText('button', 'Stop', row()), 'Stop while it measures: ');
  // Stop, close and reopen the panel: nothing starts by itself, and with no results yet the row offers Run.
  await click(byText('button', 'Stop', row()), 'Stop');
  release();
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  assert.equal(callsOf('run').length, 1, 'reopening after Stop does not measure again');
  assert.ok(byText('button', 'Run', row()), 'no results yet: Run');
  // Run finishes; the row then offers Rescan, and reopening keeps the results without a new run.
  main.runAnswer = undefined;
  await click(byText('button', 'Run', row()), 'Run');
  await waitFor({ what: 'Rescan once measured', read: () => byText('button', 'Rescan', row()), until: (button) => button !== undefined });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  assert.equal(callsOf('run').length, 2, 'only the first open and the person’s Run measured');
  await click(byText('button', 'Rescan', row()), 'Rescan');
  assert.equal(callsOf('run').length, 3);
  // Re-audit reads the setup again: still no run by itself.
  await act(async () => lint.refreshLintStatus(PROJECT, lint.ENGLISH_TRANSLATE));
  await settleMany();
  assert.equal(callsOf('run').length, 3);
});

test('Lighthouse does not run by itself where it cannot run; once set up, the first open still runs it', async () => {
  const unset = unsetStatus();
  await loadProject(unset, {}, { firstOpen: true });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  assert.deepEqual(callsOf('run'), [], 'not installed: nothing to measure');
  const noChrome = {
    ...configuredStatus(),
    tools: configuredStatus().tools.map((entry) =>
      entry.tool === 'lighthouse' ? { ...entry, setup: { state: 'needs-chrome', version: '0.16.1', configFile: 'lighthouserc.json' } } : entry,
    ),
  };
  await loadProject(noChrome, {}, { firstOpen: true });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  assert.deepEqual(callsOf('run'), [], 'no Chrome: nothing to measure');
  // Chrome found (the setup read again): the panel, still open, measures once.
  main.status = configuredStatus();
  await act(async () => lint.refreshLintStatus(PROJECT, lint.ENGLISH_TRANSLATE));
  await waitFor({ what: 'the first Lighthouse run', read: () => callsOf('run').length, until: (count) => count === 1 });
  assert.deepEqual(callsOf('run'), [['run', 'lighthouse', 'project']]);
});

test('"Audit again" measures with Lighthouse too, once at a time, keeping the last results until the new ones arrive', async () => {
  await loadProject(configuredStatus(), FINDINGS);
  let release;
  main.runAnswer = (request) =>
    new Promise((resolve) => {
      release = () => resolve({ ok: true, value: { tool: request.tool, scope: request.scope, runId: 8, findings: [], silences: [], fileCount: 1, tookMs: 5 } });
    });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  assert.deepEqual(callsOf('run'), [], 'opening the panel again measures nothing');
  const row = () => document.querySelector('[data-lint-tool="lighthouse"]');
  const again = () => document.querySelector('button[aria-label="Audit again"]');
  const listed = () => document.querySelector('[data-lint-rule="lighthouse:categories:performance"]');
  const request = lint.auditState().request;
  await click(again(), 'Audit again');
  assert.deepEqual(callsOf('run'), [['run', 'lighthouse', 'project']]);
  assert.equal(lint.auditState().request, request + 1, 'the other audits are asked for too');
  assert.ok(byText('button', 'Stop', row()), 'the row shows it measuring');
  assert.ok(listed(), 'the last results stay while it measures');
  await click(again(), 'Audit again, while it measures');
  assert.equal(callsOf('run').length, 1, 'no second run beside the first');
  await act(async () => release());
  await waitFor({ what: 'the new results', read: listed, until: (rule) => rule === null });
  assert.ok(byText('button', 'Rescan', row()), 'measured: Rescan');
});

test('"Audit again" starts no Lighthouse run where it cannot run', async () => {
  await loadProject(unsetStatus());
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await click(document.querySelector('button[aria-label="Audit again"]'), 'Audit again');
  assert.deepEqual(callsOf('run'), []);
});

test('a new project gets its own first Lighthouse run', async () => {
  await loadProject(configuredStatus(), {}, { firstOpen: true });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await waitFor({ what: 'the first project’s run', read: () => callsOf('run').length, until: (count) => count === 1 });
  // Another project opens with the panel open: the store resets, the setup is read, and that project measures once.
  const other = '/projects/other';
  await act(async () => lint.resetLintAuditsState(other));
  await act(async () => lint.refreshLintStatus(other, lint.ENGLISH_TRANSLATE));
  await mount(React.createElement(lint.AuditsPanel, { ...panelProps(), project: { path: other, name: 'other' } }));
  await waitFor({ what: 'the second project’s run', read: () => callsOf('run').length, until: (count) => count === 2 });
  assert.equal(callsOf('run').length, 2);
});

test('a finding goes to the exact code it names: a block, a script, the frontmatter, an element; a page by any address', async () => {
  const component = [
    '---',
    'var title = "Hi";',
    '---',
    '<section class="wrap">',
    '  <h2>{title}</h2>',
    '</section>',
    '<style>',
    '  .wrap {',
    '    &.split { & > :first-child { order: 2; } }',
    '  }',
    '</style>',
    '<style is:global>',
    '  .wrap {',
    '    &.card {',
    '      & > :first-child { padding: 0; }',
    '      & > :first-child { margin: 0; }',
    '    }',
    '  }',
    '</style>',
    '<script>',
    '  if (window.x == 1) {}',
    '</script>',
    '',
  ].join('\n');
  main.pages.set(`${PROJECT}/src/components/Wrap.astro`, component);
  const file = 'src/components/Wrap.astro';
  // The n-th (1-based) line holding `text`, and the column where it starts, as a tool reports them.
  const lineOf = (text, nth = 1) => {
    const lines = component.split('\n');
    const index = lines.map((line, at) => (line.includes(text) ? at : -1)).filter((at) => at >= 0)[nth - 1];
    return { line: index + 1, column: lines[index].indexOf(text) + 1 };
  };
  const duplicate = lineOf('& > :first-child', 3);
  const equals = lineOf('==');
  const at = (place, extra) => ({ file, line: place.line, column: place.column, ...extra });
  await loadProject(configuredStatus(), {
    stylelint: [
      finding('stylelint', 'no-duplicate-selectors', {
        ...at(duplicate, { endLine: duplicate.line, endColumn: duplicate.column + 16 }),
        message: 'Duplicate selector "& > :first-child", first used at line 15',
        category: 'css',
        icon: 'braces',
      }),
    ],
    eslint: [
      finding('eslint', 'eqeqeq', { ...at(equals), message: "Expected '===' and instead saw '=='." }),
      finding('eslint', 'no-var', { file, line: 2, column: 1, endLine: 2, endColumn: 4, message: 'Unexpected var.' }),
      finding('eslint', 'astro/jsx-a11y/heading-has-content', { ...at(lineOf('<h2>')), message: 'Headings must have content.' }),
    ],
    lighthouse: ['/index.html', 'http://localhost:61234/404.html', '/blog/hello/index.html', '/gone/index.html'].map((page) =>
      finding('lighthouse', 'render-blocking-insight', { page, message: 'Nothing blocks the first paint', category: 'performance', icon: 'gauge' }),
    ),
  });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const ruleOf = (key) => document.querySelector(`[data-lint-rule="${key}"]`);
  const go = async (key, index = 0, selector = '.lint-occurrence-row') => {
    if (!ruleOf(key).classList.contains('open')) {
      await click(ruleOf(key).querySelector('.audits-row'), key);
    }
    await click(ruleOf(key).querySelectorAll(selector)[index], `${key} #${index}`);
    await waitFor({ what: `${key} goes somewhere`, read: () => reveals.length, until: (count) => count > 0 });
    return reveals.at(-1);
  };
  const blockText = (trail) => {
    const nodes = parsePage(component, { locs: true }).model.nodes;
    return nodes[trail[0]].inner;
  };

  // The real duplicate, in the second (is:global) block, at its own selector: the block's code, not the first block's look-alike.
  reveals.length = 0;
  const [dupFile, dupTrail, dupProp, dupCode] = await go('stylelint:no-duplicate-selectors');
  assert.equal(dupFile, file);
  assert.equal(dupProp, undefined);
  assert.equal(dupCode.tag, 'style-block');
  assert.deepEqual(dupCode.path, dupTrail, 'the block is selected and its code shown');
  const inner = blockText(dupTrail);
  assert.match(inner, /&\.card/, 'the block the duplicate is in');
  assert.ok(inner.slice(dupCode.offset).startsWith('& > :first-child { margin: 0; }'), 'the offset is the second use');
  assert.equal(inner.slice(dupCode.offset, dupCode.end), '& > :first-child', 'the range is the selector');

  reveals.length = 0;
  const [, scriptTrail, , scriptCode] = await go('eslint:eqeqeq');
  assert.equal(scriptCode.tag, 'style-block', 'a script block is a block too');
  assert.ok(blockText(scriptTrail).slice(scriptCode.offset).startsWith('== 1'));

  reveals.length = 0;
  assert.deepEqual(await go('eslint:no-var'), [file, undefined, undefined, { tag: 'frontmatter', line: 1, lineLast: 1, column: 1 }]);

  reveals.length = 0;
  const [, headingTrail, , headingCode] = await go('eslint:astro/jsx-a11y/heading-has-content');
  assert.deepEqual(headingTrail, [0, 0], 'markup selects its element');
  assert.equal(headingCode, undefined, 'and opens no code');

  // Lighthouse: every address form opens the page that serves it; its heading goes too; none says so in a toast.
  const lighthouse = 'lighthouse:render-blocking-insight';
  reveals.length = 0;
  assert.deepEqual(await go(lighthouse, 0), ['src/pages/index.astro', undefined, undefined, undefined]);
  assert.deepEqual((await go(lighthouse, 1)).slice(0, 2), ['src/pages/404.astro', undefined]);
  assert.deepEqual((await go(lighthouse, 2)).slice(0, 2), ['src/pages/blog/[slug].astro', undefined], 'a template serves its addresses');
  reveals.length = 0;
  toasts.length = 0;
  await click(ruleOf(lighthouse).querySelectorAll('.lint-occurrence-row')[3], 'the page no file serves');
  assert.equal(reveals.length, 0, 'nothing opens');
  assert.deepEqual(
    toasts.map((toast) => toast.message),
    ['No page in this project serves /gone/index.html'],
  );
  // Last: a heading click also closes its group.
  reveals.length = 0;
  await go(lighthouse, 1, '.audits-group-row');
  assert.deepEqual(reveals.at(-1).slice(0, 2), ['src/pages/404.astro', undefined], 'the page’s heading goes to it too');
  // The rule's own controls never go anywhere.
  reveals.length = 0;
  for (const control of ruleOf(lighthouse).querySelectorAll('.lint-rule-about button')) {
    await click(control, 'a control in the rule’s about row');
  }
  assert.equal(reveals.length, 0, 'the (i) and Docs do not jump');
  main.pages.clear();
});

test('every setup state draws its row and its one next step; failures are toasts, never text added to the panel', async () => {
  const status = {
    revision: DIGEST,
    tools: [
      tool(
        'eslint',
        {
          state: 'needs-wiring',
          version: '10.16.0',
          configFile: 'eslint.config.mjs',
          wiring: {
            file: 'eslint.config.mjs',
            managedFile: 'eslint.stacki.json',
            snippet: "import stackiAudits from './eslint.stacki.mjs';",
            mode: 'apply',
            change: WIRING_CHANGE,
          },
        },
        [audit('eslint', 'no-alert', { category: 'code' })],
      ),
      tool('stylelint', { state: 'config-error', version: '18.2.0', configFile: '.stylelintrc.json', detail: 'Unexpected token } in JSON at position 41' }),
      tool('lighthouse', { state: 'needs-chrome', version: '0.16.1', configFile: 'lighthouserc.json' }),
    ],
  };
  await loadProject(status);
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const row = (name) => document.querySelector(`[data-lint-tool="${name}"]`);
  assert.equal(row('eslint').getAttribute('data-lint-state'), 'needs-wiring');
  assert.match(row('stylelint').textContent, /Cannot read \.stylelintrc\.json/);
  assert.match(row('stylelint').textContent, /Unexpected token \} in JSON at position 41/, 'the tool’s own words');
  assert.ok(byText('button', 'Open config', row('stylelint')));
  await click(byText('button', 'Open config', row('stylelint')), 'Open config');
  assert.deepEqual(reveals.at(-1), ['.stylelintrc.json', undefined, undefined, { tag: 'file', line: 1 }]);
  assert.match(row('lighthouse').textContent, /Needs Google Chrome to measure pages/);
  assert.equal(row('lighthouse').querySelector('button.lint-tool-button') ?? undefined, undefined, 'no action: nothing is wrong with the project');
  // Finish setup: the exact lines, Not now writes nothing and says what is missing.
  await click(byText('button', 'Finish setup…', row('eslint')), 'Finish setup');
  const dialog = document.querySelector('.lint-plan-dialog');
  assert.ok(dialog, 'the wiring dialog opens');
  // The fake plan for a set-severity has a change; the wiring-only plan has none.
  assert.equal(callsOf('plan')[0][1].kind, 'set-severity');
  await act(async () => root.unmount());
  root = undefined;
  // Again with a wiring-only plan, as main answers when only the lines are missing.
  main.planAnswer = (operation) => ({
    ok: true,
    value: {
      operation,
      revision: DIGEST,
      digest: PLAN_DIGEST,
      changes: [],
      skipped: [],
      wiring: {
        file: 'eslint.config.mjs',
        managedFile: 'eslint.stacki.json',
        snippet: "import stackiAudits from './eslint.stacki.mjs';",
        mode: 'apply',
        change: WIRING_CHANGE,
      },
    },
  });
  main.calls.length = 0;
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  await click(byText('button', 'Finish setup…', row('eslint')), 'Finish setup');
  const wiring = document.querySelector('.lint-plan-dialog');
  assert.match(wiring.textContent, /import stackiAudits from '\.\/eslint\.stacki\.mjs';/, 'the line is shown');
  assert.ok(byText('.modal-footer button', 'Not now'));
  assert.ok(byText('.modal-footer button', 'Approve').classList.contains('primary'));
  await click(byText('.modal-footer button', 'Not now'), 'Not now');
  assert.equal(callsOf('apply').length, 0, 'Not now writes nothing');
  assert.ok(
    toasts.some((toast) => /does not read eslint\.stacki\.json yet/.test(toast.message)),
    'and says what is still missing',
  );
  await click(byText('button', 'Finish setup…', row('eslint')), 'Finish setup');
  await click(byText('.modal-footer button', 'Approve'), 'Approve');
  assert.equal(callsOf('apply')[0][2], 'approved', 'Approve writes the lines');
  main.planAnswer = undefined;
  // A failed plan is a toast; the panel gains no text.
  const before = document.querySelector('.audits-panel').textContent;
  main.planAnswer = () => ({ ok: false, error: { code: 'set-in-code', detail: 'eslint.config.mjs' } });
  toasts.length = 0;
  await click(byText('button', 'Finish setup…', row('eslint')), 'Finish setup');
  main.planAnswer = undefined;
  assert.ok(toasts.some((toast) => toast.kind === 'error' && /set in a config written as code/.test(toast.message)));
  assert.equal(document.querySelector('.audits-panel').textContent, before);
});

test('a tool’s row opens that tool; its other buttons do only their own action; Settings’ rows open nothing', async () => {
  const status = configuredStatus();
  status.tools.push(tool('oxlint', { state: 'not-installed', install: install(['oxlint']) }));
  await loadProject(status);
  const opened = [];
  await mount(React.createElement(lint.AuditsPanel, { ...panelProps(), onConfigure: (name) => opened.push(name) }));
  const row = (name) => document.querySelector(`[data-lint-tool="${name}"]`);
  for (const name of ['eslint', 'stylelint', 'lighthouse', 'oxlint']) {
    opened.length = 0;
    await click(row(name).querySelector('.lint-tool-line'), `${name}’s line`);
    assert.deepEqual(opened, [name], 'a click anywhere in the row');
    // A native button is what the keyboard reaches and presses; one call, though the row listens too.
    opened.length = 0;
    await click(row(name).querySelector('button.lint-tool-open'), `${name}’s name`);
    assert.deepEqual(opened, [name]);
    assert.equal(row(name).querySelector('button button') ?? undefined, undefined, 'no button inside a button');
  }
  opened.length = 0;
  main.calls.length = 0;
  await click(byText('button', 'Rescan', row('lighthouse')), 'Rescan');
  assert.equal(callsOf('run').length, 1);
  await click(byText('button', 'Install…', row('oxlint')), 'Install');
  await click(row('oxlint').querySelector('.settings-info'), 'the (i)');
  assert.deepEqual(opened, [], 'the row’s own buttons never open Settings');
});

test('Settings → Audits shows the tool asked for, before or after it is mounted, and its rows are not buttons', async () => {
  await loadProject(configuredStatus());
  lint.requestAuditsTool('stylelint');
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  assert.ok(document.querySelector('[data-lint-settings="stylelint"]'), 'asked before the tab mounted');
  assert.equal(document.querySelector('.lint-tool-open') ?? undefined, undefined);
  assert.equal(document.querySelector('.lint-tool-row.opens') ?? undefined, undefined);
  await act(async () => lint.requestAuditsTool('lighthouse'));
  assert.ok(document.querySelector('[data-lint-settings="lighthouse"]'), 'asked while mounted');
  // The request was taken: the next Settings opens on Stacki's own checks again.
  await mount(React.createElement(lint.AuditsSettings, { key: 'again', projectPath: PROJECT }));
  assert.equal(document.querySelector('[data-lint-settings]') ?? undefined, undefined);
});

test('Install shows the packages and the command in the app’s dialog before it installs', async () => {
  const status = unsetStatus();
  status.tools[1] = tool('stylelint', { state: 'configured', version: '18.2.0', configFile: '.stylelintrc.json' }, [
    audit('stylelint', 'color-no-hex', { category: 'css' }),
  ]);
  await loadProject(status);
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const eslint = document.querySelector('[data-lint-tool="eslint"]');
  assert.equal(eslint.getAttribute('data-lint-state'), 'not-installed');
  await click(byText('button', 'Install…', eslint), 'Install…');
  const dialog = document.querySelector('.lint-plan-dialog');
  assert.match(dialog.textContent, /Install ESLint\?/);
  assert.match(dialog.textContent, /eslint-plugin-astro/);
  assert.doesNotMatch(dialog.textContent, /npm install --save-dev/, 'the command starts folded, as in the picker');
  await click(dialog.querySelector('[data-command-toggle]'), 'Show command');
  assert.match(dialog.textContent, /npm install --save-dev/);
  assert.equal(dialog.querySelectorAll('[data-install-note]').length, 1, 'the install note, once');
  assert.equal(callsOf('apply').length, 0);
  await click(byText('.modal-footer button', 'Install'), 'Install');
  assert.deepEqual(callsOf('apply')[0][1], { kind: 'install', tool: 'eslint', recommendedIds: [] });
  assert.ok(toasts.some((toast) => toast.message === 'ESLint installed'));
});

test('a project with its own setup shows its count and no update control, in the panel and in Settings', async () => {
  const status = configuredStatus();
  status.tools[0] = tool('eslint', { state: 'configured', version: '10.16.0', configFile: 'eslint.config.mjs', managedFile: 'eslint.stacki.json' }, [
    audit('eslint', 'astro/jsx-a11y/alt-text', { category: 'accessibility', source: { kind: 'stacki', file: 'eslint.stacki.json' } }),
  ]);
  await loadProject(status);
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const row = document.querySelector('[data-lint-tool="eslint"]');
  assert.match(row.textContent, /1 audit on/);
  assert.doesNotMatch(row.textContent, /update/i, 'no update nag or button');
  assert.equal(byText('button', 'Update setup…', row), undefined);
  lint.requestAuditsTool('eslint');
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  const settingsRow = document.querySelector('[data-lint-settings="eslint"] [data-lint-tool="eslint"]');
  assert.ok(settingsRow, 'the ESLint tab shows its row');
  assert.doesNotMatch(settingsRow.textContent, /update/i);
});

// The owner had to restart to see a change to which audits are on. A change from Settings brings its own status: a rule
// turned off leaves the panel and its count at once, before the tools answer again (here they never do). A config edited
// outside Stacki (the watcher announces it, and the status is read again) drops a removed Lighthouse audit at once
// without measuring again: Lighthouse is slow, so a new audit waits for Run or Rescan.
test('a change to which audits are on shows at once: counts, removed findings, Lighthouse too, with no restart', async () => {
  await loadProject(configuredStatus(), FINDINGS);
  const panel = React.createElement(lint.AuditsPanel, panelProps());
  const settings = React.createElement(lint.AuditsSettings, { projectPath: PROJECT });
  await mount(React.createElement(React.Fragment, undefined, panel, settings));
  const listed = (key) => document.querySelector(`[data-lint-rule="${key}"]`) ?? undefined;
  // The panel is mounted first, so the first row of a tool is the panel's.
  const panelRow = (name) => document.querySelector(`[data-lint-tool="${name}"]`);
  assert.ok(listed('eslint:astro/jsx-a11y/alt-text'), 'the ESLint finding is listed');
  assert.ok(listed('lighthouse:categories:performance'), 'the Lighthouse finding is listed');
  assert.match(panelRow('eslint').textContent, /2 audits on/);
  // From here no run ever answers: whatever changes, changes without one.
  main.runAnswer = () => new Promise(() => {});

  // Settings → ESLint: the rule turned off, applied; main answers with the new status.
  await click(byTextStart('[role="tab"]', 'ESLint'), 'the ESLint tab');
  const off = configuredStatus();
  off.tools[0].audits[0] = { ...off.tools[0].audits[0], severity: 'off', enabled: false };
  main.status = off;
  const settingsRow = document.querySelector('[data-lint-settings="eslint"] [data-lint-rule="astro/jsx-a11y/alt-text"]');
  await click(settingsRow.querySelector('.dd-trigger'), 'the severity dropdown');
  await click([...document.querySelectorAll('[role="option"]')][2], 'Off');
  await click(byText('.modal-footer button', 'Apply'), 'Apply');
  assert.equal(listed('eslint:astro/jsx-a11y/alt-text'), undefined, 'its findings left at once');
  assert.match(panelRow('eslint').textContent, /1 audit on/, 'the count follows at once');
  assert.ok(listed('stylelint:color-no-hex'), 'other rules keep their findings');

  // The Lighthouse assertion removed from lighthouserc.json outside Stacki: the status is read again.
  const removed = structuredClone(off);
  removed.tools[2].audits = [];
  main.status = removed;
  const lighthouseRuns = callsOf('run').filter((call) => call[1] === 'lighthouse').length;
  await act(async () => lint.refreshLintStatus(PROJECT, lint.ENGLISH_TRANSLATE));
  await settleMany();
  assert.equal(listed('lighthouse:categories:performance'), undefined, 'the removed Lighthouse audit left at once');
  assert.equal(callsOf('run').filter((call) => call[1] === 'lighthouse').length, lighthouseRuns, 'Lighthouse is not measured again by itself');
  main.runAnswer = undefined;
});

test('a file the tool could not read is one plain row, not a wall of parse-error ids; it still goes to the line', async () => {
  const unreadable = ['src/components/Button.astro', 'src/components/Cta.astro'].map((file) =>
    finding('eslint', 'parse-error', { file, line: 2, column: 13, message: 'Parsing error: Unexpected token {' }),
  );
  await loadProject(configuredStatus(), { eslint: unreadable });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const rule = document.querySelector('[data-lint-rule="eslint:parse-error"]');
  assert.ok(rule, 'one row for every unreadable file');
  assert.equal(rule.querySelector('.audits-title').textContent, 'File couldn’t be read');
  assert.equal(rule.querySelector('.audits-count').textContent, '2');
  await click(rule.querySelector('.audits-row'), 'the rule');
  assert.equal(rule.querySelector('.lint-rule-id') ?? undefined, undefined, 'no rule id: it is no rule anyone set');
  assert.ok(
    rule.querySelector('[data-tooltip*="could not read this file"], [aria-label*="could not read this file"]') !== null ||
      /could not read/.test(rule.innerHTML),
  );
  assert.equal(rule.querySelectorAll('.audits-file-group').length, 2);
});

test('a rule with thousands of findings draws in batches, and nothing is left out', async () => {
  const many = Array.from({ length: 5000 }, (_, index) =>
    finding('eslint', 'astro/jsx-a11y/alt-text', {
      file: `src/components/Card${index}.astro`,
      line: 1 + (index % 40),
      message: 'img elements must have an alt prop.',
    }),
  );
  await loadProject(configuredStatus(), { eslint: many });
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const rule = document.querySelector('[data-lint-rule="eslint:astro/jsx-a11y/alt-text"]');
  assert.equal(rule.querySelector('.audits-count').textContent, '5000', 'every finding is counted');
  await click(rule.querySelector('.audits-row'), 'the rule');
  assert.equal(rule.querySelectorAll('.audits-file-group').length, 100, 'the first batch of places is drawn');
  const more = rule.querySelector('.lint-more');
  assert.equal(more.textContent, 'Show 100 more (4900 left)');
  await click(more, 'Show more');
  assert.equal(rule.querySelectorAll('.audits-file-group').length, 200);
});

test('a late run answer is dropped; a cancelled one is silent; a failure is one toast', async () => {
  await loadProject(configuredStatus());
  const answers = [];
  main.runAnswer = (request) =>
    new Promise((resolve) =>
      answers.push(() =>
        resolve({
          ok: true,
          value: {
            tool: request.tool,
            scope: request.scope,
            runId: answers.length,
            findings: answers.length === 1 ? FINDINGS.eslint : [],
            silences: [],
            fileCount: 1,
            tookMs: 1,
          },
        }),
      ),
    );
  const first = lint.runLintTool(PROJECT, 'eslint', { kind: 'project' }, lint.ENGLISH_TRANSLATE);
  const second = lint.runLintTool(PROJECT, 'eslint', { kind: 'project' }, lint.ENGLISH_TRANSLATE);
  await waitFor({ what: 'both runs asked', read: () => answers.length, until: (count) => count === 2 });
  answers[1]();
  await second;
  answers[0]();
  await first;
  assert.equal(lint.lintAuditsState().runs.eslint.findings.length, 0, 'the older run’s answer, arriving last, is dropped');
  main.runAnswer = () => ({ ok: false, error: { code: 'cancelled' } });
  toasts.length = 0;
  await lint.runLintTool(PROJECT, 'eslint', { kind: 'project' }, lint.ENGLISH_TRANSLATE);
  assert.equal(toasts.length, 0);
  main.runAnswer = () => ({ ok: false, error: { code: 'failed', detail: 'Oops! Something went wrong.' } });
  await lint.runLintTool(PROJECT, 'eslint', { kind: 'project' }, lint.ENGLISH_TRANSLATE);
  assert.equal(toasts.length, 1);
  assert.match(toasts[0].message, /ESLint could not check the project\. The tool stopped with a problem\. Oops!/);
  main.runAnswer = undefined;
});

// ----- Settings → Audits -----

test('Settings: Stacki’s checks keep their tab; each tool lists its audits with icon, title, docs and severity', async () => {
  await loadProject(configuredStatus());
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  const tabs = [...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
  assert.deepEqual(tabs, ['Stacki', 'ESLint2', 'Stylelint1', 'Lighthouse1'], 'Stacki first, then each tool with how many audits are on');
  await click(byTextStart('[role="tab"]', 'ESLint'), 'the ESLint tab');
  const settings = document.querySelector('[data-lint-settings="eslint"]');
  assert.ok(settings);
  const rows = [...settings.querySelectorAll('.lint-audit-row')];
  assert.deepEqual(
    rows.map((row) => row.getAttribute('data-lint-rule')),
    ['astro/jsx-a11y/alt-text', 'no-console'],
    'rules that are off wait behind Show off',
  );
  assert.match(rows[0].textContent, /Title of astro\/jsx-a11y\/alt-text/);
  assert.ok(rows[0].querySelector('[aria-label="Docs for Title of astro/jsx-a11y/alt-text"]'));
  // A rule set in code is read-only and says where to change it.
  // The closed switcher is the severity's tag: its word, its color class and its icon.
  const severity = rows[0].querySelector('.dd-trigger');
  assert.equal(severity.textContent, 'Error');
  assert.ok(severity.classList.contains('lint-severity'));
  assert.ok(severity.classList.contains('error'));
  assert.equal(severity.querySelector('svg').getAttribute('data-central-icon'), 'exclamationCircle');
  const locked = rows[1].querySelector('.lint-readonly');
  assert.ok(locked, 'no dropdown for a rule set in code');
  assert.deepEqual(tagsIn(locked), [['warning', 'Warning', 'warning']], 'a rule set in code shows its severity as the read-only tag');
  assert.equal(rows[1].querySelector('.dd-trigger') ?? undefined, undefined);
  assert.match(locked.getAttribute('data-tooltip'), /Set in eslint\.config\.mjs, which is code/);
  await click(rows[1].querySelector('.more-menu-button'), 'the ⋯ of the rule set in code');
  assert.deepEqual(
    [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ['Rename…'],
    'it can be renamed, and nothing there would edit its config',
  );
  await act(async () => document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await settleMany();
  await click(byTextStart('button', 'Show off'), 'Show off');
  assert.equal(settings.querySelectorAll('.lint-audit-row').length, 3);
});

test('Settings: a severity change plans, shows the dry run, applies and offers Undo', async () => {
  await loadProject(configuredStatus());
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  await click(byTextStart('[role="tab"]', 'ESLint'), 'the ESLint tab');
  const row = document.querySelector('[data-lint-rule="astro/jsx-a11y/alt-text"]');
  await click(row.querySelector('.dd-trigger'), 'the severity dropdown');
  const options = [...document.querySelectorAll('[role="option"]')];
  assert.deepEqual(
    options.map((option) => option.querySelector('.dd-option-label').textContent),
    ['Error', 'Warning', 'Off'],
  );
  assert.deepEqual(
    options.map((option) => tagsIn(option)[0]),
    [
      ['error', 'Error', 'exclamationCircle'],
      ['warning', 'Warning', 'warning'],
      ['off', 'Off', 'eyeOff'],
    ],
    'each choice is its tag with its icon: red Error, orange Warning, neutral Off',
  );
  assert.equal(options[0].querySelector('.dd-description').textContent, 'Fails a build or check');
  assert.equal(options[1].querySelector('.dd-description').textContent, 'Shown, but a build still passes');
  assert.ok(options[0].querySelector('.dd-check svg'), 'the check sits at the end of the chosen row');
  await click(options[1], 'Warning');
  assert.deepEqual(callsOf('plan')[0][1], { kind: 'set-severity', tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', severity: 'warning' });
  const dialog = document.querySelector('.lint-plan-dialog');
  assert.match(dialog.textContent, /Set “Title of astro\/jsx-a11y\/alt-text” to Warning\?/);
  assert.equal(callsOf('apply').length, 0, 'nothing is written before Apply');
  await click(byText('.modal-footer button', 'Apply'), 'Apply');
  assert.equal(callsOf('apply').length, 1);
  const done = toasts.find((toast) => /is now Warning/.test(toast.message));
  assert.ok(done);
  await act(async () => done.recovery[0].run());
  await settleMany();
  assert.equal(callsOf('revert')[0][2], 'undo');
});

test('Settings: Rename gives an audit a name with no dry run, shows it at once over the rule id, and offers Undo', async () => {
  await loadProject(configuredStatus());
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  await click(byTextStart('[role="tab"]', 'Stylelint'), 'the Stylelint tab');
  const row = () => document.querySelector('[data-lint-rule="color-no-hex"]');
  await click(row().querySelector('.more-menu-button'), 'the rule ⋯');
  assert.deepEqual(
    [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent),
    ['Rename…', 'Edit options…', 'Remove…'],
  );
  await click(byText('[role="menuitem"]', 'Rename…'), 'Rename…');
  const input = () => document.querySelector('.lint-rename-dialog input');
  assert.equal(input().value, 'color-no-hex', 'the field holds the name shown now');
  await typeInto(input(), '  Brand colors only  ');
  // Main answers with the name, as the real one does.
  const named = configuredStatus();
  named.tools[1].audits[0].name = 'Brand colors only';
  main.status = named;
  await click(byText('.modal-footer button', 'Rename'), 'Rename');
  const operation = { kind: 'set-name', tool: 'stylelint', ruleId: 'color-no-hex', name: 'Brand colors only' };
  assert.deepEqual(callsOf('plan')[0][1], operation);
  assert.deepEqual(callsOf('apply')[0][1], operation);
  assert.equal(document.querySelector('.lint-plan-dialog') ?? undefined, undefined, 'no dry run is shown for a name');
  assert.equal(callsOf('run').length, 0, 'a name changes nothing a tool checks, so nothing runs again');
  assert.equal(row().querySelector('.lint-audit-title').textContent, 'Brand colors only');
  assert.equal(row().querySelector('.lint-audit-id').textContent, 'color-no-hex', 'the rule id stays under it');
  const done = toasts.find((toast) => toast.message === 'Renamed to “Brand colors only”');
  assert.equal(done?.recovery[0]?.label, 'Undo');

  // Emptied: the original is back, and the request leaves the name out.
  main.calls.length = 0;
  await click(row().querySelector('.more-menu-button'), 'the rule ⋯');
  await click(byText('[role="menuitem"]', 'Rename…'), 'Rename…');
  assert.equal(input().getAttribute('placeholder'), 'color-no-hex');
  await typeInto(input(), '');
  main.status = configuredStatus();
  await click(byText('.modal-footer button', 'Rename'), 'Rename');
  assert.deepEqual(callsOf('apply')[0][1], { kind: 'set-name', tool: 'stylelint', ruleId: 'color-no-hex' });
  assert.equal(row().querySelector('.lint-audit-title').textContent, 'color-no-hex');

  // A refused write puts the old title back and says why in a toast.
  main.planAnswer = () => ({ ok: false, error: { code: 'unreadable', detail: '.stacki/audit-names.json' } });
  await click(row().querySelector('.more-menu-button'), 'the rule ⋯');
  await click(byText('[role="menuitem"]', 'Rename…'), 'Rename…');
  await typeInto(input(), 'Never written');
  await click(byText('.modal-footer button', 'Rename'), 'Rename');
  main.planAnswer = undefined;
  assert.equal(row().querySelector('.lint-audit-title').textContent, 'color-no-hex');
  assert.ok(toasts.some((toast) => toast.message.includes('.stacki/audit-names.json')));
});

test('Settings: remove asks first and says which file changes; your own audit is added after its dry run', async () => {
  await loadProject(configuredStatus());
  await mount(React.createElement(lint.AuditsSettings, { projectPath: PROJECT }));
  await click(byTextStart('[role="tab"]', 'Stylelint'), 'the Stylelint tab');
  const row = document.querySelector('[data-lint-rule="color-no-hex"]');
  await click(row.querySelector('.more-menu-button'), 'the rule ⋯');
  await click(byText('[role="menuitem"]', 'Remove…'), 'Remove…');
  const dialog = document.querySelector('.lint-plan-dialog');
  assert.match(dialog.textContent, /Remove “color-no-hex”\?/, 'a rule that is not a recommended one is named by its tool’s title');
  assert.match(dialog.textContent, /Takes it out of \.stylelintrc\.json/);
  const remove = byText('.modal-footer button', 'Remove');
  assert.ok(remove.classList.contains('danger'));
  await click(remove, 'Remove');
  assert.deepEqual(callsOf('apply')[0][1], { kind: 'remove-rule', tool: 'stylelint', ruleId: 'color-no-hex' });
  assert.ok(toasts.some((toast) => /removed/.test(toast.message) && toast.recovery[0]?.label === 'Undo'));
  // Your own audit: the form, then the dry run.
  main.calls.length = 0;
  await click(document.querySelector('.lint-add-button'), 'Add audit');
  await click(byText('[role="menuitem"]', 'Your own audit…'), 'Your own audit…');
  const form = document.querySelector('.lint-custom-dialog');
  assert.ok(form);
  const inputs = [...form.querySelectorAll('input')];
  await click(byText('.modal-footer button', 'Continue'), 'Continue with nothing filled in');
  assert.equal(inputs[0].getAttribute('aria-invalid'), 'true', 'an empty field takes the error fill');
  assert.equal(callsOf('plan').length, 0);
  await typeInto(inputs[0], 'color');
  await typeInto(inputs[1], 'red');
  await typeInto(inputs[2], 'Use a color variable');
  await click(byText('.modal-footer button', 'Continue'), 'Continue');
  assert.deepEqual(callsOf('plan')[0][1], {
    kind: 'add-rule',
    tool: 'stylelint',
    ruleId: 'declaration-property-value-disallowed-list',
    severity: 'warning',
    options: [{ color: ['red'] }, { message: 'Use a color variable' }],
  });
  assert.ok(document.querySelector('.lint-plan-dialog'), 'the dry run shows before anything is written');
  await click(byText('.modal-footer button', 'Add audit'), 'Add audit');
  assert.equal(callsOf('apply').length, 1);
});

test.after(async () => {
  if (root !== undefined) {
    await act(async () => root.unmount());
  }
});

// Silencing a tool's finding (docs/lint-audits.md, "Silencing"): the finding's ⋯ offers Silence…, whose dialog plans each
// choice as it opens (a choice main finds no place for is shown, dimmed, with why), shows the chosen plan's diff, and
// applies only that plan, with Undo in the toast. The Silenced view lists the project's disable comments, whoever wrote
// them, with how far each reaches and its reason, and Restore takes exactly that rule back out.
test('a finding is silenced from its row, and the Silenced view lists and restores what comments silence', async () => {
  const handWritten = {
    tool: 'eslint',
    file: 'src/components/Video.astro',
    ruleId: 'astro/jsx-a11y/media-has-caption',
    kind: 'spot',
    reason: 'Captions come from the CMS',
    lines: [6],
    fromLine: 7,
    toLine: 7,
  };
  await loadProject(configuredStatus(), { ...FINDINGS, eslintSilences: [handWritten] });
  main.planAnswer = (operation) => {
    const base = { operation, revision: DIGEST, digest: PLAN_DIGEST, skipped: [] };
    if (operation.kind === 'silence' && operation.scope === 'file') {
      return { ok: false, error: { code: 'unsupported', detail: 'silence-place' } };
    }
    const added =
      operation.kind === 'silence'
        ? [`{/* eslint-disable-next-line ${operation.ruleId}${operation.reason === undefined ? '' : ` -- ${operation.reason}`} */}`]
        : [];
    return { ok: true, value: { ...base, changes: [{ file: operation.file ?? 'eslint.stacki.json', line: 4, removed: [], added, more: 0, created: false }] } };
  };
  await mount(React.createElement(lint.AuditsPanel, panelProps()));
  const rule = document.querySelector('[data-lint-rule="eslint:astro/jsx-a11y/alt-text"]');
  await click(rule.querySelector('.audits-row'), 'the ESLint rule');
  await click(rule.querySelector('.lint-occurrence-row .more-menu-button'), 'the finding’s ⋯');
  await click(byText('[role="menuitem"]', 'Silence…'), 'Silence…');
  const dialog = document.querySelector('.silence-dialog');
  assert.ok(dialog, 'the Silence dialog opens');
  assert.deepEqual(
    callsOf('plan').map((call) => [call[1].kind, call[1].scope ?? call[1].severity]),
    [
      ['silence', 'line'],
      ['silence', 'file'],
      ['set-severity', 'off'],
    ],
    'every choice is planned as the dialog opens',
  );
  const choice = (scope) => dialog.querySelector(`[data-scope="${scope}"]`);
  assert.equal(choice('spot').getAttribute('aria-checked'), 'true');
  assert.equal(choice('file').getAttribute('aria-disabled'), 'true', 'no place for the whole file: dimmed');
  assert.equal(choice('file').getAttribute('data-tooltip'), 'There’s no safe place for a comment here.');
  assert.match(dialog.textContent, /eslint-disable-next-line astro\/jsx-a11y\/alt-text/, 'the diff of what Silence writes');
  await typeInto(dialog.querySelector('input'), 'Decorative');
  // The reason is planned once it stops changing (the dialog's settle delay): wait on that plan, not on a pause.
  await waitFor({
    what: 'the plan with the reason',
    read: () => callsOf('plan').some((call) => call[1].kind === 'silence' && call[1].reason === 'Decorative'),
    until: (asked) => asked,
  });
  await settleMany();
  main.calls.length = 0;
  await click(byText('.silence-dialog button', 'Silence'), 'Silence');
  const [applied] = callsOf('apply');
  assert.deepEqual(
    applied?.[1],
    {
      kind: 'silence',
      tool: 'eslint',
      ruleId: 'astro/jsx-a11y/alt-text',
      file: 'src/pages/index.astro',
      line: 4,
      scope: 'line',
      reason: 'Decorative',
    },
    'the plan with the reason is the one applied',
  );
  assert.equal(document.querySelector('.silence-dialog') ?? undefined, undefined, 'the dialog closes');
  assert.ok(
    toasts.some((toast) => toast.message === 'Silenced “Title of astro/jsx-a11y/alt-text”'),
    JSON.stringify(toasts),
  );
  // The Silenced view: the chip counts it, the row says how far and why, Restore takes it out.
  const chip = [...document.querySelectorAll('.audits-pill-toggle')].find((button) => /Silenced/.test(button.textContent));
  await click(chip, 'the Silenced chip');
  const rows = [...document.querySelectorAll('.audits-silenced-row')];
  assert.equal(chip.textContent, `Silenced${rows.length}`, 'the chip counts every row: the comment, and a rule the config turns off');
  assert.ok(
    rows.some((entry) => /Off in /.test(entry.textContent)),
    'a rule turned off in a config is listed under Everywhere',
  );
  const row = rows[0];
  assert.match(row.textContent, /astro\/jsx-a11y\/media-has-caption|media-has-caption/);
  assert.match(row.textContent, /Line 7 · Captions come from the CMS/);
  await click(row, 'the silenced row');
  assert.deepEqual(reveals.at(-1).slice(0, 2), ['src/components/Video.astro', undefined], 'it goes to the place');
  main.calls.length = 0;
  await click(byText('.audits-silenced-row button', 'Restore', row), 'Restore');
  assert.deepEqual(
    callsOf('apply').map((call) => call[1]),
    [{ kind: 'unsilence', tool: 'eslint', file: 'src/components/Video.astro', lines: [6], ruleId: 'astro/jsx-a11y/media-has-caption' }],
    'Restore takes out exactly that rule',
  );
  main.planAnswer = undefined;
});
