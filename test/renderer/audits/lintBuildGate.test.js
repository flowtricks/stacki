// Goal: "Run when the site builds" in Settings → Audits draws every state docs/lint-audits.md lists and changes only
// through a dry run: Off (a switch), On (the command the build runs first, highlighted), Partly (a mixed switch and why),
// a gate Stacki cannot take out (switch on and disabled, the reason in the app's tooltip), Needs manual setup (the exact
// lines, highlighted, the switch disabled), Not available (what to do first and the setup row's own step), Lighthouse CI
// as a CI script that never joins the build; turning it on plans first, shows package.json's lines in the plan dialog,
// writes only on Turn on and offers Undo; a script the plan keeps is said in the dialog. And when a publish fails at the
// build's npm exit with the gate on, the tools run and one toast says how many audits set to Error are broken, the first
// findings with file:line and Open Audits; a build that failed for another reason gets no such toast.
// Method: bundle the real modules with esbuild and mount the real AuditsSettings in jsdom over a FAKE main that answers
// the lint-audits channels with contract-shaped values and records every call. No tool, browser or project is touched.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/lint-build-gate-ui.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { AuditsSettings } from './src/app/settings/AuditsSettings';",
      "export { ConfirmHost } from './src/ui/ConfirmDialog';",
      "export { resetAuditState } from './src/features/audits/auditStore';",
      "export { resetLintAuditsState } from './src/features/audits/lint/lintAuditsStore';",
      "export { refreshLintStatus } from './src/features/audits/lint/useLintAuditRunner';",
      "export { explainStoppedBuild, isScriptExitFailure } from './src/features/audits/lint/buildStopToast';",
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

const configured = (tool, version) => ({ tool, setup: { state: 'configured', version, configFile: `${tool}.config.mjs` }, audits: [], recommended: [] });
function status(gates, manager = 'npm', tools = undefined) {
  return {
    revision: DIGEST,
    tools: tools ?? [
      configured('eslint', '10.16.0'),
      configured('stylelint', '18.2.0'),
      { tool: 'lighthouse', setup: { state: 'needs-chrome', version: '0.16.1' }, audits: [], recommended: [] },
    ],
    build: { manager, gates: { eslint: { state: 'off' }, stylelint: { state: 'off' }, lighthouse: { state: 'off' }, ...gates } },
  };
}

const main = { status: status({}), calls: [], plan: undefined, findings: {} };
window.avb = new Proxy(
  {
    lintAuditsStatus: async () => ({ ok: true, value: main.status }),
    runLintAudits: async ({ request }) => {
      main.calls.push(['run', request.tool, request.scope.kind]);
      return { ok: true, value: { tool: request.tool, scope: request.scope, runId: 1, findings: main.findings[request.tool] ?? [], fileCount: 1, tookMs: 5 } };
    },
    planLintAudits: async ({ request }) => {
      main.calls.push(['plan', request.operation]);
      return { ok: true, value: { operation: request.operation, revision: DIGEST, digest: PLAN_DIGEST, changes: [], skipped: [], ...main.plan } };
    },
    applyLintAudits: async ({ request }) => {
      main.calls.push(['apply', request.operation]);
      return { ok: true, value: { status: main.status, undo: 'abcdef01' } };
    },
    revertLintAudits: async ({ request }) => {
      main.calls.push(['revert', request.token, request.direction]);
      return { ok: true, value: { status: main.status, undo: request.token } };
    },
    projectMetadata: async () => ({ ok: true, value: {} }),
    listApps: async () => ({ ok: true, value: [] }),
  },
  { get: (known, name) => known[name] ?? (String(name).startsWith('on') ? () => () => {} : async () => ({})) },
);

const toasts = [];
lint.subscribeErrorToasts(
  (notice) => toasts.push(notice),
  () => {},
);
lint.setActualRole(lint.ADMIN_VIEW);

const settle = () => act(async () => new Promise((resolve) => setImmediate(resolve)));
async function settleMany(count = 4) {
  for (let index = 0; index < count; index += 1) {
    await settle();
  }
}
const byTextStart = (selector, text, scope = document) => [...scope.querySelectorAll(selector)].find((element) => element.textContent.trim().startsWith(text));
async function click(element, what) {
  assert.ok(element, `${what} is drawn`);
  await act(async () => element.click());
  await settleMany();
}

let root;
let container;
/** Settings → Audits on a tool's tab, over `next` as main's status. */
async function openTab(next, tab = 'ESLint') {
  main.status = next;
  main.calls.length = 0;
  main.plan = undefined;
  toasts.length = 0;
  if (root !== undefined) {
    await act(async () => root.unmount());
    container.remove();
  }
  lint.resetAuditState(PROJECT);
  lint.resetLintAuditsState(PROJECT);
  await act(async () => lint.refreshLintStatus(PROJECT, lint.ENGLISH_TRANSLATE));
  document.body.innerHTML = '';
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () =>
    root.render(
      React.createElement(React.Fragment, undefined, React.createElement(lint.AuditsSettings, { projectPath: PROJECT }), React.createElement(lint.ConfirmHost)),
    ),
  );
  await settleMany();
  await click(byTextStart('[role="tab"]', tab), `the ${tab} tab`);
  const card = document.querySelector('.lint-build');
  assert.ok(card, 'the card is drawn at the top of the tab');
  return card;
}

test('off: the switch and one plain sentence; turning on plans, shows the lines, writes only on Turn on, offers Undo', async () => {
  const card = await openTab(status({}));
  assert.equal(card.getAttribute('data-lint-build-state'), 'off');
  assert.match(card.textContent, /Run when the site builds/);
  assert.match(card.textContent, /Stops the build when an audit set to Error is broken\. Warnings are shown but do not stop it\./);
  const toggle = card.querySelector('[role="switch"]');
  assert.equal(toggle.getAttribute('aria-checked'), 'false');
  assert.equal(toggle.getAttribute('aria-label'), 'Run ESLint when the site builds');
  assert.equal(card.querySelector('[title]') ?? undefined, undefined, 'no native tooltip');
  main.plan = {
    changes: [
      {
        file: 'package.json',
        line: 6,
        removed: ['    "build": "astro build"'],
        added: ['    "build": "npm run lint && astro build",', '    "lint": "eslint ."'],
        more: 0,
        created: false,
      },
      { file: '.stacki/build-gate.json', line: 1, removed: [], added: ['{'], more: 0, created: true },
    ],
  };
  await click(toggle, 'the switch');
  assert.deepEqual(main.calls.at(-1), ['plan', { kind: 'set-build-gate', tool: 'eslint', gate: 'on' }]);
  const dialog = document.querySelector('.lint-plan-dialog');
  assert.ok(dialog, 'the dry run opens first');
  assert.match(dialog.textContent, /Run ESLint when the site builds/);
  assert.match(dialog.textContent, /Only the scripts in package\.json change/);
  assert.match(dialog.textContent, /npm run lint && astro build/);
  assert.equal(main.calls.filter((call) => call[0] === 'apply').length, 0, 'nothing is written before Turn on');
  await click(byTextStart('button', 'Turn on', dialog), 'Turn on');
  assert.deepEqual(main.calls.at(-1), ['apply', { kind: 'set-build-gate', tool: 'eslint', gate: 'on' }]);
  const done = toasts.find((toast) => toast.message === 'ESLint now runs when the site builds');
  assert.ok(done, 'a toast says it is done');
  assert.deepEqual(
    done.recovery.map((entry) => entry.label),
    ['Undo'],
  );
});

test('on: the command the build runs first, highlighted; off shows the scripts the plan keeps and why', async () => {
  const card = await openTab(status({ eslint: { state: 'on', script: 'lint', removable: true } }, 'pnpm'));
  assert.equal(card.querySelector('[role="switch"]').getAttribute('aria-checked'), 'true');
  const code = card.querySelector('code.code-inline');
  assert.equal(code.textContent, 'pnpm run lint', 'the package manager’s own runner, as code');
  main.plan = {
    changes: [
      {
        file: 'package.json',
        line: 6,
        removed: ['    "build": "pnpm run lint && astro build",'],
        added: ['    "build": "astro build",'],
        more: 0,
        created: false,
      },
    ],
    kept: [{ script: 'lint', reason: 'changed' }],
  };
  await click(card.querySelector('[role="switch"]'), 'the switch');
  const dialog = document.querySelector('.lint-plan-dialog');
  assert.match(dialog.textContent, /Stop running ESLint when the site builds/);
  assert.match(dialog.textContent, /The lint script stays: it was changed after Stacki added it\./);
  await click(byTextStart('button', 'Cancel', dialog), 'Cancel');
  assert.equal(main.calls.filter((call) => call[0] === 'apply').length, 0, 'Cancel writes nothing');
});

test('partly is a mixed switch with why; a gate Stacki cannot take out is on, disabled, with the reason in the tooltip', async () => {
  const partly = await openTab(status({ eslint: { state: 'partly', reason: 'pre-script-skipped', script: 'prebuild' } }, 'pnpm'));
  assert.equal(partly.querySelector('[role="switch"]').getAttribute('aria-checked'), 'mixed');
  assert.match(partly.textContent, /Only the prebuild script runs ESLint, and pnpm skips pre scripts\./);
  const missing = await openTab(status({ eslint: { state: 'partly', reason: 'script-missing', script: 'lint' } }));
  assert.match(missing.textContent, /The build runs the lint script, but package\.json has no such script\./);

  const locked = await openTab(status({ eslint: { state: 'on', script: 'check', removable: false } }));
  const toggle = locked.querySelector('[role="switch"]');
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  assert.equal(toggle.disabled, true);
  assert.match(locked.querySelector('.lint-build-switch').getAttribute('data-tooltip'), /ESLint runs through the check script/);
});

test('needs manual setup: the exact lines, highlighted, and the switch disabled', async () => {
  const card = await openTab(
    status({
      stylelint: {
        state: 'manual',
        reason: 'complex-build',
        script: { name: 'lint:css', command: 'stylelint "**/*.{css,astro}"', exists: false },
        run: 'yarn lint:css',
      },
    }),
    'Stylelint',
  );
  assert.equal(card.getAttribute('data-lint-build-state'), 'manual');
  assert.equal(card.querySelector('[role="switch"]').disabled, true);
  assert.match(card.textContent, /Your build script is more than commands joined by &&, so Stacki will not change it\./);
  const blocks = [...card.querySelectorAll('pre.code-block')].map((block) => block.textContent);
  assert.deepEqual(blocks, ['"lint:css": "stylelint \\"**/*.{css,astro}\\""', 'yarn lint:css &&']);
  assert.ok(card.querySelector('pre.code-block .code-token'), 'the lines are syntax highlighted');
});

test('not available: what to do first, and the setup row’s own step', async () => {
  const tools = [
    {
      tool: 'eslint',
      setup: {
        state: 'not-installed',
        install: { manager: 'npm', section: 'devDependencies', packages: [{ name: 'eslint', version: '10.16.0' }], command: 'npm install eslint' },
      },
      audits: [],
      recommended: [],
    },
    configured('stylelint', '18.2.0'),
    { tool: 'lighthouse', setup: { state: 'needs-chrome', version: '0.16.1' }, audits: [], recommended: [] },
  ];
  const card = await openTab(status({ eslint: { state: 'unavailable', reason: 'not-installed' } }, 'npm', tools));
  assert.match(card.textContent, /Install ESLint first\./);
  assert.equal(card.querySelector('[role="switch"]').disabled, true);
  main.plan = { install: { manager: 'npm', section: 'devDependencies', packages: [{ name: 'eslint', version: '10.16.0' }], command: 'npm install eslint' } };
  await click(byTextStart('button', 'Install', card), 'Install…');
  assert.deepEqual(main.calls.at(-1), ['plan', { kind: 'install', tool: 'eslint', recommendedIds: [] }], 'the setup flow, plan first');
});

test('Lighthouse CI: a script for a CI, never the build, said in plain words', async () => {
  const card = await openTab(status({ lighthouse: { state: 'on', script: 'lighthouse', removable: true } }), 'Lighthouse');
  assert.match(card.textContent, /Script for your CI/);
  assert.match(card.textContent, /so it never runs in the build/);
  assert.equal(card.querySelector('code.code-inline').textContent, 'npm run lighthouse');
});

test('a publish stopped by an audit set to Error: one toast with the count, the first findings and Open Audits', async () => {
  await openTab(status({ eslint: { state: 'on', script: 'lint', removable: true } }));
  const failed = {
    kind: 'failed',
    message: 'npm failed (exit 1). Check its setup.',
    messageRef: { key: 'publish.command.exitFailed', params: { executable: 'npm', code: '1' } },
    github: false,
    hosting: false,
  };
  assert.equal(lint.isScriptExitFailure(failed), true);
  assert.equal(
    lint.isScriptExitFailure({ ...failed, messageRef: { key: 'publish.command.exitFailed', params: { executable: 'wrangler', code: '1' } } }),
    false,
  );
  assert.equal(lint.isScriptExitFailure({ ...failed, messageRef: undefined }), false);
  const finding = (ruleId, file, line, severity = 'error') => ({
    tool: 'eslint',
    ruleId,
    severity,
    message: 'x',
    file,
    line,
    fixable: false,
    category: 'code',
    icon: 'braces',
  });
  main.findings = {
    eslint: [
      finding('no-alert', 'src/a.js', 3),
      finding('no-alert', 'src/b.js', 9),
      finding('no-console', 'src/c.js', 1, 'warning'),
      finding('no-eval', 'src/d.js', 12),
      finding('no-debugger', 'src/e.js', 4),
    ],
  };
  toasts.length = 0;
  const opened = [];
  let shown;
  await act(async () => {
    shown = await lint.explainStoppedBuild(PROJECT, lint.ENGLISH_TRANSLATE, () => opened.push('audits'));
  });
  assert.equal(shown, true);
  assert.deepEqual(
    main.calls.filter((call) => call[0] === 'run'),
    [['run', 'eslint', 'project']],
    'only the tools the build runs, over the whole project',
  );
  const toast = toasts.find((entry) => entry.kind === 'error');
  assert.equal(
    toast.message,
    'The build stopped: 3 audits set to Error are broken. no-alert (src/a.js:3), no-alert (src/b.js:9), no-eval (src/d.js:12), and 1 more',
    'warnings are not counted',
  );
  await act(async () => toast.recovery[0].run());
  assert.equal(toast.recovery[0].label, 'Open Audits');
  assert.deepEqual(opened, ['audits']);

  main.findings = { eslint: [finding('no-console', 'src/c.js', 1, 'warning')] };
  toasts.length = 0;
  await act(async () => {
    shown = await lint.explainStoppedBuild(PROJECT, lint.ENGLISH_TRANSLATE, undefined);
  });
  assert.equal(shown, false, 'a build that failed for another reason gets no second toast');
  assert.equal(toasts.length, 0);
  main.findings = {};
});
