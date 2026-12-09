// Goal: the Audits panel lists only active checks and keeps the ones turned off in a collapsed "Turned off (N)" group; its
// "Add audit" button shows only while the project's own tools have a recommended audit to add, and opens their picker; and a
// project that still holds the retired custom audits (`customAudits` in `.stacki/audits.json`) is told once that they no longer
// run and go with the next save, never sees them as rows, and loses only that dead field on the next save.
// The pure side: which checks are off (in Stacki's order), switching one on or off in the file (a check keeps its priority), and
// the findings of active checks only. The panel side: the header count and the rows show only active checks; the group is hidden
// when nothing is off, closed by default, a disclosure button with aria-expanded, aria-controls and its count in its name; its
// open state is kept per project; each row's switch turns its check back on in one write; a rule's ⋯ turns its check off, the
// row leaves, the write is made, and Undo in the toast writes it back.
// Method: bundle the real modules with esbuild, mount the real AuditsPanel in jsdom with the audit store filled by fixture
// findings and settings, and a fake main that records every `.stacki/audits.json` write; read toasts with the toast log helper.
// The fixture checks are ones that stayed built in (h1, duplicate id, duplicate title); the rest moved to the lint audits.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { installToastLog } = require('../../helpers/toastLog.js');
const { waitFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/audit-switches.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { activeFindings, turnedOffAudits, withAuditSwitched, storedOffOpen } from './src/features/audits/auditSwitches';",
      "export { updateAuditState, resetAuditState, auditState } from './src/features/audits/auditStore';",
      "export { default as AuditsPanel } from './src/features/audits/AuditsPanel';",
      "export { ConfirmHost } from './src/ui/ConfirmDialog';",
      "export { subscribeErrorToasts } from './src/ui/errorNotices';",
      "export { EMPTY_AUDIT_IGNORES, parseAuditIgnoresSource, serializeAuditIgnores } from './shared/properties/auditIgnores';",
      "export { resetLintAuditsState, updateLintAuditsState } from './src/features/audits/lint/lintAuditsStore';",
    ].join('\n'),
    resolveDir: repoPath('package.json').replace(/package\.json$/, ''),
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
window.avb = { listApps: async () => ({ ok: true, value: [] }) };

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const audits = require(output);

const PROJECT = '/site';
const finding = (over) => ({
  file: 'src/pages/index.astro',
  fileKind: 'page',
  element: { path: [0], tag: 'img', line: 3 },
  detail: 'd',
  source: 'static',
  fix: undefined,
  ...over,
});
const FINDINGS = [
  finding({ id: 'alt-1', check: 'h1-count' }),
  finding({ id: 'alt-2', check: 'h1-count', element: { path: [1], tag: 'img', line: 4 } }),
  finding({ id: 'lang-1', check: 'duplicate-id', element: { path: [0], tag: 'html', line: 1 } }),
  finding({ id: 'title-1', check: 'title-duplicate', element: { path: [0], tag: 'head', line: 1 } }),
];
const SETTINGS = {
  ...audits.EMPTY_AUDIT_IGNORES,
  checks: { 'duplicate-id': { enabled: false, priority: 'low' } },
};
// What an older Stacki wrote under `customAudits`: never run, dropped on the next save.
const RETIRED = [
  {
    id: 'hard-coded-text-align',
    name: 'Hard-coded text-align',
    icon: 'text',
    category: 'tokens',
    scope: 'declaration',
    match: { property: '^text-align$', valueMustNotMatch: 'var\\(' },
    enabled: true,
  },
];
// A project whose own tools have one recommended audit to add (lint/lintAuditsStore.ts), so the panel offers Add audit.
const RECOMMENDABLE = {
  revision: 'r1',
  tools: [
    {
      tool: 'stylelint',
      setup: { state: 'no-config', version: '18.2.0' },
      audits: [],
      recommended: [
        {
          id: 'stylelint-no-hex',
          tool: 'stylelint',
          ruleId: 'color-no-hex',
          title: 'Colours come from variables',
          why: 'Why it matters.',
          category: 'css',
          icon: 'droplet',
          state: 'available',
          severity: 'error',
          missingPackages: [],
        },
      ],
    },
  ],
};

// One task boundary inside act: the queued writes and their renders land, without guessing a duration.
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
// Past the rule's leaving animation (AuditsPanel.tsx RULE_LEAVE_MS) and the write after it: waits on the write itself,
// so a slow runner gets the time it needs and a fast one moves on at once.
const leave = async (writes, writeCount) => {
  await waitFor({
    what: `write ${writeCount} after the rule leaves`,
    read: async () => {
      await settle();
      return writes.length;
    },
    until: (count) => count >= writeCount,
  });
  await settle();
};

test('turnedOffAudits lists the checks turned off in Stacki order; nothing off is an empty list', () => {
  assert.deepEqual(audits.turnedOffAudits(audits.EMPTY_AUDIT_IGNORES), []);
  const off = audits.turnedOffAudits({
    ...SETTINGS,
    checks: { ...SETTINGS.checks, 'h1-count': { enabled: false, priority: undefined }, 'title-duplicate': { enabled: true, priority: 'high' } },
  });
  assert.deepEqual(off, ['h1-count', 'duplicate-id'], 'in AUDIT_CHECKS order; a re-prioritised check that is on is not off');
});

test('withAuditSwitched switches one check and keeps its priority', () => {
  const on = audits.withAuditSwitched(SETTINGS, 'duplicate-id', 'on');
  assert.deepEqual(on.checks, { 'duplicate-id': { enabled: true, priority: 'low' } }, 'the priority stays');
  const plain = audits.withAuditSwitched(audits.EMPTY_AUDIT_IGNORES, 'h1-count', 'off');
  assert.deepEqual(plain.checks, { 'h1-count': { enabled: false, priority: undefined } });
  const back = audits.withAuditSwitched(plain, 'h1-count', 'on');
  assert.deepEqual(back.checks, {}, 'back to its defaults, nothing is written for it');
  const read = audits.parseAuditIgnoresSource(JSON.stringify({ version: 2, ignored: [], customAudits: RETIRED }));
  const switched = audits.withAuditSwitched(read, 'h1-count', 'off');
  assert.equal(JSON.parse(audits.serializeAuditIgnores(switched)).customAudits, undefined, 'the retired custom audits are not written back');
});

test('activeFindings drops a turned-off check’s findings', () => {
  const ids = (list) => list.map((entry) => entry.id);
  assert.deepEqual(ids(audits.activeFindings(FINDINGS, SETTINGS)), ['alt-1', 'alt-2', 'title-1']);
  assert.deepEqual(ids(audits.activeFindings(FINDINGS, audits.EMPTY_AUDIT_IGNORES)), ['alt-1', 'alt-2', 'lang-1', 'title-1']);
  assert.deepEqual(ids(audits.activeFindings([], SETTINGS)), []);
});

// Mounts the panel over the fixture with `settings`, a fake main that records writes, and the confirmation host.
async function mount(settings, findings = FINDINGS, lintStatus = undefined) {
  const writes = [];
  window.avb.projectMetadata = async () => ({ ok: true, value: {} });
  window.avb.writeProjectMetadata = async (input) => {
    writes.push(input.write.source);
    return { ok: true, value: { source: input.write.source } };
  };
  audits.resetAuditState(PROJECT);
  audits.resetLintAuditsState(PROJECT);
  if (lintStatus !== undefined) {
    await act(async () => audits.updateLintAuditsState((state) => ({ ...state, status: { kind: 'ready', status: lintStatus } })));
  }
  const report = { scope: 'site', findings, files: 1, unreadable: 0, skipped: 0, rendered: { tag: 'done', pages: 1 }, checkedAt: Date.now(), trees: new Map() };
  await act(async () => audits.updateAuditState((state) => ({ ...state, report, ignores: { source: undefined, value: settings } })));
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const props = {
    project: { path: PROJECT, name: 'acme' },
    fixDeps: () => ({}),
    onReveal: () => {},
    onHover: () => {},
    onCreatePage: () => {},
    routes: ['/'],
    showToast: () => {},
    measure: () => ({ projectPath: PROJECT, devUrl: undefined, current: undefined, pages: [] }),
    sources: () => ({ current: undefined, all: [] }),
    onConfigure: () => {},
  };
  const render = () =>
    act(async () =>
      root.render(React.createElement(React.Fragment, undefined, React.createElement(audits.AuditsPanel, props), React.createElement(audits.ConfirmHost))),
    );
  await render();
  return { container, root, writes, render };
}

const ruleTitles = (container) => [...container.querySelectorAll('.audits-rule .audits-title')].map((title) => title.textContent);
const toggleOf = (container) => container.querySelector('.audits-off-toggle');
const offNames = (container) => [...container.querySelectorAll('.audits-off-row .audits-off-name')].map((name) => name.textContent);

test('the panel: Add audit shows only while the project’s tools have a recommended audit, and opens their picker', async () => {
  localStorage.clear();
  const none = await mount(audits.EMPTY_AUDIT_IGNORES, []);
  assert.equal(none.container.querySelector('button.audits-add') ?? undefined, undefined, 'nothing to add: no button');
  await act(async () => none.root.unmount());
  const { container, root } = await mount(audits.EMPTY_AUDIT_IGNORES, [], RECOMMENDABLE);
  const add = container.querySelector('.audits-list-end button.audits-add');
  assert.ok(add, 'the button is in the panel, at the end of the list');
  assert.equal(add.textContent, 'Add audit');
  assert.equal(add.classList.contains('primary'), false, 'not the blue primary: adding is not the panel’s main action');
  assert.equal(add.hasAttribute('aria-haspopup'), false, 'one action, no menu');
  assert.equal(add.getAttribute('data-tooltip'), 'Add recommended audits');
  await act(async () => add.click());
  await settle();
  assert.ok(document.querySelector('.lint-picker-dialog'), 'the recommended audits open');
  await act(async () => root.unmount());
});

test('the panel: only active checks list and count; the Turned off group is closed, accessible, and remembered per project', async () => {
  localStorage.clear();
  const { container, root } = await mount(SETTINGS);
  assert.deepEqual(ruleTitles(container).sort(), ['Duplicate title', 'Missing or extra h1'], 'a check turned off is not listed');
  assert.equal(container.querySelector('.audits-pill').textContent, '3', 'the header counts only active checks’ findings');
  const toggle = toggleOf(container);
  assert.ok(toggle, 'the group shows when something is off');
  assert.equal(toggle.tagName, 'BUTTON', 'a real button: Enter and Space work, and it is in the tab order');
  assert.equal(toggle.textContent, 'Turned off (1)', 'its name says the count');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'closed by default');
  assert.deepEqual(offNames(container), [], 'closed: no rows');
  await act(async () => toggle.click());
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  const body = document.getElementById(toggle.getAttribute('aria-controls'));
  assert.ok(body && container.contains(body), 'aria-controls names the rows it opens');
  assert.equal(body.getAttribute('role'), 'list');
  assert.deepEqual(offNames(container), ['Duplicate id']);
  const switches = [...container.querySelectorAll('.audits-off-row [role="switch"]')];
  assert.deepEqual(
    switches.map((control) => [control.getAttribute('aria-label'), control.getAttribute('aria-checked')]),
    [['Run Duplicate id', 'false']],
  );
  assert.equal(container.querySelector('.audits-off-row .more-menu-button') ?? undefined, undefined, 'a check cannot be deleted, so its row has no ⋯');
  assert.equal(audits.storedOffOpen(PROJECT), true, 'kept for this project');
  assert.equal(audits.storedOffOpen('/other'), false, 'another project starts closed');
  // Drawn again (the panel reopened): still open.
  await act(async () => root.unmount());
  const again = await mount(SETTINGS);
  assert.equal(toggleOf(again.container).getAttribute('aria-expanded'), 'true', 'the open state is remembered');
  await act(async () => toggleOf(again.container).click());
  assert.equal(audits.storedOffOpen(PROJECT), false);
  await act(async () => again.root.unmount());
});

test('the panel: nothing turned off, no group', async () => {
  localStorage.clear();
  const { container, root } = await mount(audits.EMPTY_AUDIT_IGNORES);
  assert.equal(toggleOf(container) ?? undefined, undefined);
  await act(async () => root.unmount());
});

test('the panel: a row’s switch turns its check back on; a rule’s ⋯ turns it off, it leaves, and Undo writes it back', async () => {
  localStorage.setItem(`stacki.audits.turnedOffOpen:${PROJECT}`, 'open');
  const toasts = installToastLog(audits.subscribeErrorToasts);
  const { container, root, writes } = await mount(SETTINGS);
  // Back on: one write, the check's priority kept, the row leaves the group and the group with it.
  const langSwitch = container.querySelector('.audits-off-row [role="switch"]');
  await act(async () => langSwitch.click());
  await settle();
  assert.equal(writes.length, 1, 'one switch, one write');
  assert.deepEqual(audits.parseAuditIgnoresSource(writes[0]).checks, { 'duplicate-id': { enabled: true, priority: 'low' } });
  assert.equal(toggleOf(container) ?? undefined, undefined, 'nothing is off any more');
  assert.ok(ruleTitles(container).includes('Duplicate id'), 'its findings list again');
  assert.equal(container.querySelector('.audits-pill').textContent, '4');
  // Off from the list: the rule leaves, the check is written off, the toast offers Undo.
  const altRule = [...container.querySelectorAll('.audits-rule')].find((rule) => rule.querySelector('.audits-title').textContent === 'Missing or extra h1');
  const altMenu = altRule.querySelector('.audits-row .more-menu-button');
  assert.ok(altMenu.parentElement.classList.contains('audits-rule-more-quiet'), 'a rule with only Turn off shows its ⋯ on hover and focus');
  // With motion allowed (the DOM helper reports reduced motion), the row plays its leaving animation before the write.
  const reduced = window.matchMedia;
  window.matchMedia = (query) => ({ ...reduced(query), matches: false });
  await act(async () => altMenu.click());
  const turnOff = [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent === 'Turn off');
  await act(async () => turnOff.click());
  // The menu runs its item once its own closing has played; then the row starts to leave, before anything is written.
  await waitFor({
    what: 'the rule to start leaving',
    read: async () => {
      await settle();
      return altRule.classList.contains('leaving');
    },
    until: (leaving) => leaving,
  });
  assert.equal(writes.length, 1, 'the row plays its leaving animation before the write');
  window.matchMedia = reduced;
  assert.equal(altRule.getAttribute('aria-hidden'), 'true', 'and is out of the accessibility tree while it goes');
  await leave(writes, 2);
  assert.equal(writes.length, 2);
  assert.deepEqual(audits.parseAuditIgnoresSource(writes[1]).checks['h1-count'], { enabled: false, priority: undefined });
  assert.equal(ruleTitles(container).includes('Missing or extra h1'), false, 'gone from the list');
  assert.equal(container.querySelector('.audits-pill').textContent, '2', 'and from the header count');
  assert.deepEqual(offNames(container), ['Missing or extra h1'], 'and waiting in the group');
  assert.ok(toasts.messages().includes('Audit turned off'));
  const undo = [...document.querySelectorAll('.toast-log-item button')].filter((button) => button.textContent === 'Undo').at(-1);
  await act(async () => undo.click());
  await settle();
  assert.equal(writes.length, 3);
  assert.equal(audits.parseAuditIgnoresSource(writes[2]).checks['h1-count'], undefined, 'Undo turns it back on');
  assert.ok(ruleTitles(container).includes('Missing or extra h1'));
  toasts.uninstall();
  await act(async () => root.unmount());
});

test('the panel: retired custom audits are said once, never listed, and dropped by the next save', async () => {
  localStorage.clear();
  const toasts = installToastLog(audits.subscribeErrorToasts);
  const retired = audits.parseAuditIgnoresSource(JSON.stringify({ version: 2, ignored: [], customAudits: RETIRED }));
  const { container, root, writes } = await mount(retired);
  await settle();
  const notice =
    'Custom audits are no longer supported, so the ones in .stacki/audits.json don’t run, and they are removed the next time Stacki saves that file. Use ESLint or Stylelint audits instead, in Settings → Audits.';
  assert.deepEqual(
    toasts.messages().filter((message) => message === notice),
    [notice],
    'one calm notice',
  );
  assert.equal(container.textContent.includes('no longer supported'), false, 'a toast, never a line in the panel');
  assert.equal(ruleTitles(container).includes('Hard-coded text-align'), false, 'nothing runs them, so no row');
  const header = container.querySelector('.panel-header .more-menu-button');
  await act(async () => header.click());
  const items = [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent);
  assert.equal(
    items.some((label) => /custom/i.test(label)),
    false,
    'the ⋯ offers no custom audit editor',
  );
  await act(async () => header.click());
  // A save (a check turned off) writes the live fields and leaves the retired one out.
  const altRule = [...container.querySelectorAll('.audits-rule')].find((rule) => rule.querySelector('.audits-title').textContent === 'Missing or extra h1');
  await act(async () => altRule.querySelector('.audits-row .more-menu-button').click());
  await act(async () => [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent === 'Turn off').click());
  await leave(writes, 1);
  const written = JSON.parse(writes[0]);
  assert.equal(written.customAudits, undefined, 'the dead field goes with the save');
  assert.deepEqual(written.checks, { 'h1-count': { enabled: false } });
  // Opened again in the same session: not said again.
  await act(async () => root.unmount());
  const again = await mount(retired);
  await settle();
  assert.equal(toasts.messages().filter((message) => message === notice).length, 1, 'said once per project per session');
  toasts.uninstall();
  await act(async () => again.root.unmount());
});
