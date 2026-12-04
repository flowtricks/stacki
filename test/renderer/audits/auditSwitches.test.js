// Goal: the Audits panel lists only active audits and keeps the ones turned off in a collapsed "Turned off (N)" group, and an
// "Add audit" button in the panel itself opens the custom audit editor from the same starts as the dialog's Add menu.
// The pure side: which audits are off (built-in checks in Stacki's order, then custom audits), switching one on or off in the
// file (a built-in check keeps its priority; an unknown custom audit is a programmer error), and the findings of active audits
// only (a turned-off check's, a turned-off or deleted custom audit's dropped). The panel side: the header count and the rows show
// only active audits; the group is hidden when nothing is off, closed by default, a disclosure button with aria-expanded,
// aria-controls and its count in its name; its open state is kept per project; each row's switch turns its audit back on in
// one write; a custom row keeps edit, duplicate and delete (after the app's confirmation); a built-in row says in a tooltip why
// it cannot be deleted; a rule's ⋯ turns its audit off, the row leaves, the write is made, and Undo in the toast writes it back.
// Method: bundle the real modules with esbuild, mount the real AuditsPanel in jsdom with the audit store filled by fixture
// findings and settings, and a fake main that records every `.stacki/audits.json` write; read toasts with the toast log helper.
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
      "export { EMPTY_AUDIT_IGNORES, parseAuditIgnoresSource } from './shared/properties/auditIgnores';",
      "export { CUSTOM_AUDIT_PRESETS } from './shared/properties/customAudits';",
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
const custom = (id, name, enabled) => ({
  id,
  name,
  icon: 'text',
  category: 'tokens',
  severity: 'low',
  match: { scope: 'declaration', property: '^text-align$', valueMustMatch: undefined, valueMustNotMatch: 'var\\(' },
  exclude: undefined,
  message: undefined,
  enabled,
});
const finding = (over) => ({
  file: 'src/pages/index.astro',
  fileKind: 'page',
  element: { path: [0], tag: 'img', line: 3 },
  detail: 'd',
  source: 'static',
  fix: undefined,
  ...over,
});
const customFinding = (id, audit) =>
  finding({ id, check: 'custom', custom: { id: audit.id, name: audit.name, icon: audit.icon, category: audit.category, message: undefined } });
const ALIGN = custom('text-align', 'Hard-coded text-align', true);
const TODO = custom('todo-left', 'TODO left in markup', false);
const FINDINGS = [
  finding({ id: 'alt-1', check: 'img-alt' }),
  finding({ id: 'alt-2', check: 'img-alt', element: { path: [1], tag: 'img', line: 4 } }),
  finding({ id: 'lang-1', check: 'html-lang', element: { path: [0], tag: 'html', line: 1 } }),
  customFinding('align-1', ALIGN),
  customFinding('todo-1', TODO),
];
const SETTINGS = {
  ...audits.EMPTY_AUDIT_IGNORES,
  checks: { 'html-lang': { enabled: false, priority: 'low' } },
  customAudits: [ALIGN, TODO],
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

test('turnedOffAudits lists built-in checks in Stacki order, then custom audits; nothing off is an empty list', () => {
  assert.deepEqual(audits.turnedOffAudits(audits.EMPTY_AUDIT_IGNORES), []);
  const off = audits.turnedOffAudits({
    ...SETTINGS,
    checks: { ...SETTINGS.checks, 'img-alt': { enabled: false, priority: undefined }, 'title-missing': { enabled: true, priority: 'high' } },
  });
  assert.deepEqual(
    off.map((entry) => (entry.kind === 'builtin' ? entry.check : entry.audit.id)),
    ['img-alt', 'html-lang', 'todo-left'],
    'built-in first in AUDIT_CHECKS order, a re-prioritised check that is on is not off, then the custom audit that is off',
  );
});

test('withAuditSwitched switches one audit, keeps a check’s priority, and refuses a custom audit the file does not hold', () => {
  const on = audits.withAuditSwitched(SETTINGS, { kind: 'builtin', check: 'html-lang' }, 'on');
  assert.deepEqual(on.checks, { 'html-lang': { enabled: true, priority: 'low' } }, 'the priority stays');
  const plain = audits.withAuditSwitched(audits.EMPTY_AUDIT_IGNORES, { kind: 'builtin', check: 'img-alt' }, 'off');
  assert.deepEqual(plain.checks, { 'img-alt': { enabled: false, priority: undefined } });
  const back = audits.withAuditSwitched(plain, { kind: 'builtin', check: 'img-alt' }, 'on');
  assert.deepEqual(back.checks, {}, 'back to its defaults, nothing is written for it');
  const customOn = audits.withAuditSwitched(SETTINGS, { kind: 'custom', id: 'todo-left' }, 'on');
  assert.deepEqual(
    customOn.customAudits.map((audit) => [audit.id, audit.enabled]),
    [
      ['text-align', true],
      ['todo-left', true],
    ],
  );
  assert.throws(() => audits.withAuditSwitched(SETTINGS, { kind: 'custom', id: 'gone' }, 'off'), /withAuditSwitched: the custom audit is in the file/);
});

test('activeFindings drops a turned-off check’s findings and a turned-off or deleted custom audit’s', () => {
  const ids = (list) => list.map((entry) => entry.id);
  assert.deepEqual(ids(audits.activeFindings(FINDINGS, SETTINGS)), ['alt-1', 'alt-2', 'align-1']);
  assert.deepEqual(ids(audits.activeFindings(FINDINGS, { ...SETTINGS, customAudits: [TODO] })), ['alt-1', 'alt-2'], 'a deleted audit’s findings go');
  assert.deepEqual(ids(audits.activeFindings([], SETTINGS)), []);
});

// Mounts the panel over the fixture with `settings`, a fake main that records writes, and the confirmation host.
async function mount(settings, findings = FINDINGS) {
  const writes = [];
  window.avb.projectMetadata = async () => ({ ok: true, value: {} });
  window.avb.writeProjectMetadata = async (input) => {
    writes.push(input.write.source);
    return { ok: true, value: { source: input.write.source } };
  };
  audits.resetAuditState(PROJECT);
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
    customAuditFiles: async () => ({ files: [], partial: false }),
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
const menuItem = async (button, label) => {
  await act(async () => button.click());
  const item = [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent === label);
  assert.ok(item, `the menu offers ${label}`);
  await act(async () => item.click());
  await settle();
};

test('the panel: Add audit is a visible secondary button that opens the editor from the same starts as the dialog', async () => {
  localStorage.clear();
  const { container, root } = await mount(audits.EMPTY_AUDIT_IGNORES, []);
  const add = container.querySelector('.audits-list-end button.audits-add');
  assert.ok(add, 'the button is in the panel, at the end of the list');
  assert.equal(add.textContent, 'Add audit');
  assert.equal(add.classList.contains('primary'), false, 'not the blue primary: adding is not the panel’s main action');
  assert.equal(add.getAttribute('aria-haspopup'), 'menu');
  assert.equal(add.getAttribute('aria-expanded'), 'false');
  assert.match(add.getAttribute('data-tooltip'), /start blank or from an example/);
  await act(async () => add.click());
  assert.equal(add.getAttribute('aria-expanded'), 'true');
  const labels = [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent);
  assert.deepEqual(labels, [
    'Blank',
    'Hard-coded text-align',
    'Core swatch instead of theme variable',
    '!important',
    'Hard-coded z-index',
    'Inline style attribute',
    'TODO left in markup',
  ]);
  assert.equal(labels.length, audits.CUSTOM_AUDIT_PRESETS.length + 1, 'blank and every preset');
  const preset = [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent === '!important');
  await act(async () => preset.click());
  await settle();
  assert.ok(document.querySelector('.custom-audit-dialog'), 'the editor opens');
  assert.equal(document.querySelector('.custom-audit-dialog h4').textContent, 'New custom audit');
  const name = [...document.querySelectorAll('.custom-audit-dialog label')].find((label) => label.textContent.startsWith('Name')).querySelector('input');
  assert.equal(name.value, '!important', 'the preset fills the form');
  // The ⋯ item stays.
  const header = container.querySelector('.panel-header .more-menu-button');
  await act(async () => header.click());
  assert.ok(
    [...document.querySelectorAll('[role="menuitem"]')].some((row) => row.textContent === 'Add custom audit…'),
    'the header ⋯ still offers it',
  );
  await act(async () => root.unmount());
});

test('the panel: only active audits list and count; the Turned off group is closed, accessible, and remembered per project', async () => {
  localStorage.clear();
  const { container, root, render } = await mount(SETTINGS);
  assert.deepEqual(ruleTitles(container).sort(), ['Hard-coded text-align', 'Missing alt text'], 'a check and a custom audit turned off are not listed');
  assert.equal(container.querySelector('.audits-pill').textContent, '3', 'the header counts only active audits’ findings');
  const toggle = toggleOf(container);
  assert.ok(toggle, 'the group shows when something is off');
  assert.equal(toggle.tagName, 'BUTTON', 'a real button: Enter and Space work, and it is in the tab order');
  assert.equal(toggle.textContent, 'Turned off (2)', 'its name says the count');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'closed by default');
  assert.deepEqual(offNames(container), [], 'closed: no rows');
  await act(async () => toggle.click());
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  const body = document.getElementById(toggle.getAttribute('aria-controls'));
  assert.ok(body && container.contains(body), 'aria-controls names the rows it opens');
  assert.equal(body.getAttribute('role'), 'list');
  assert.deepEqual(offNames(container), ['Missing lang', 'TODO left in markup']);
  const switches = [...container.querySelectorAll('.audits-off-row [role="switch"]')];
  assert.deepEqual(
    switches.map((control) => [control.getAttribute('aria-label'), control.getAttribute('aria-checked')]),
    [
      ['Run Missing lang', 'false'],
      ['Run TODO left in markup', 'false'],
    ],
  );
  const builtin = container.querySelector('.audits-off-row .audits-off-builtin');
  assert.equal(builtin.textContent, 'Built-in');
  assert.match(builtin.getAttribute('data-tooltip'), /can’t be deleted/, 'the tooltip says why in plain words');
  assert.equal(container.querySelectorAll('.audits-off-row')[0].querySelector('.more-menu-button') ?? undefined, undefined, 'no delete for a built-in audit');
  assert.equal(audits.storedOffOpen(PROJECT), true, 'kept for this project');
  assert.equal(audits.storedOffOpen('/other'), false, 'another project starts closed');
  // Drawn again (the panel reopened): still open.
  await act(async () => root.unmount());
  const again = await mount(SETTINGS);
  assert.equal(toggleOf(again.container).getAttribute('aria-expanded'), 'true', 'the open state is remembered');
  await act(async () => toggleOf(again.container).click());
  assert.equal(audits.storedOffOpen(PROJECT), false);
  void render;
  await act(async () => again.root.unmount());
});

test('the panel: nothing turned off, no group', async () => {
  localStorage.clear();
  const { container, root } = await mount({ ...audits.EMPTY_AUDIT_IGNORES, customAudits: [ALIGN] });
  assert.equal(toggleOf(container) ?? undefined, undefined);
  assert.ok(container.querySelector('.audits-add'), 'Add audit still shows');
  await act(async () => root.unmount());
});

test('the panel: a row’s switch turns its audit back on; a rule’s ⋯ turns it off, it leaves, and Undo writes it back', async () => {
  localStorage.setItem(`stacki.audits.turnedOffOpen:${PROJECT}`, 'open');
  const toasts = installToastLog(audits.subscribeErrorToasts);
  const { container, root, writes } = await mount(SETTINGS);
  // Back on: one write, the check's priority kept, the row leaves the group.
  const langSwitch = container.querySelector('.audits-off-row [role="switch"]');
  await act(async () => langSwitch.click());
  await settle();
  assert.equal(writes.length, 1, 'one switch, one write');
  assert.deepEqual(audits.parseAuditIgnoresSource(writes[0]).checks, { 'html-lang': { enabled: true, priority: 'low' } });
  assert.deepEqual(offNames(container), ['TODO left in markup'], 'the row left the group');
  assert.equal(toggleOf(container).textContent, 'Turned off (1)');
  assert.ok(ruleTitles(container).includes('Missing lang'), 'its findings list again');
  assert.equal(container.querySelector('.audits-pill').textContent, '4');
  // Off from the list: the rule leaves, the check is written off, the toast offers Undo.
  const altRule = [...container.querySelectorAll('.audits-rule')].find((rule) => rule.querySelector('.audits-title').textContent === 'Missing alt text');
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
  assert.deepEqual(audits.parseAuditIgnoresSource(writes[1]).checks['img-alt'], { enabled: false, priority: undefined });
  assert.equal(ruleTitles(container).includes('Missing alt text'), false, 'gone from the list');
  assert.equal(container.querySelector('.audits-pill').textContent, '2', 'and from the header count');
  assert.deepEqual(offNames(container), ['Missing alt text', 'TODO left in markup'], 'and waiting in the group');
  assert.ok(toasts.messages().includes('Audit turned off'));
  const undo = [...document.querySelectorAll('.toast-log-item button')].filter((button) => button.textContent === 'Undo').at(-1);
  await act(async () => undo.click());
  await settle();
  assert.equal(writes.length, 3);
  assert.equal(audits.parseAuditIgnoresSource(writes[2]).checks['img-alt'], undefined, 'Undo turns it back on');
  assert.ok(ruleTitles(container).includes('Missing alt text'));
  // A custom audit off from its rule: same path, its own toast; under reduced motion it goes at once.
  const alignRule = [...container.querySelectorAll('.audits-rule')].find((rule) => rule.querySelector('.audits-title').textContent === 'Hard-coded text-align');
  await act(async () => alignRule.querySelector('.audits-row .more-menu-button').click());
  await act(async () => [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent === 'Turn off').click());
  await leave(writes, 4);
  assert.deepEqual(
    audits.parseAuditIgnoresSource(writes[3]).customAudits.map((audit) => [audit.id, audit.enabled]),
    [
      ['text-align', false],
      ['todo-left', false],
    ],
  );
  assert.ok(toasts.messages().includes('Custom audit turned off'));
  assert.deepEqual(offNames(container), ['Hard-coded text-align', 'TODO left in markup']);
  toasts.uninstall();
  await act(async () => root.unmount());
});

test('the panel: a turned-off custom audit keeps edit, duplicate and delete (after a confirmation) in the group', async () => {
  localStorage.setItem(`stacki.audits.turnedOffOpen:${PROJECT}`, 'open');
  const { container, root, writes } = await mount(SETTINGS);
  const todoRow = [...container.querySelectorAll('.audits-off-row')].find((row) => row.textContent.includes('TODO left in markup'));
  const menu = todoRow.querySelector('.more-menu-button');
  await act(async () => menu.click());
  assert.deepEqual(
    [...document.querySelectorAll('[role="menuitem"]')].map((row) => row.textContent),
    ['Edit…', 'Duplicate', 'Delete…'],
  );
  await act(async () => [...document.querySelectorAll('[role="menuitem"]')].find((row) => row.textContent === 'Edit…').click());
  await settle();
  assert.equal(document.querySelector('.custom-audit-dialog h4').textContent, 'Edit custom audit');
  await act(async () => document.querySelector('.custom-audit-dialog .modal-header button').click());
  await settle();
  await menuItem(todoRow.querySelector('.more-menu-button'), 'Delete…');
  const confirm = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Delete' && button.closest('.custom-audit-dialog') === null);
  assert.ok(confirm, 'the app’s own confirmation asks first');
  assert.equal(writes.length, 0, 'nothing is deleted before the answer');
  await act(async () => confirm.click());
  await settle();
  await settle();
  assert.equal(writes.length, 1);
  assert.deepEqual(
    audits.parseAuditIgnoresSource(writes[0]).customAudits.map((audit) => audit.id),
    ['text-align'],
  );
  assert.equal(toggleOf(container).textContent, 'Turned off (1)');
  await act(async () => root.unmount());
});
