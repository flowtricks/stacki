// Goal: an open Settings view's header shows the view's own icon between the back chevron and the title
// ("< [lock] Secrets"), and that icon is the one the view's row in the list draws, for every registered view. Back
// still returns to the list, with the same name for the tooltip and screen readers. A header given no icon draws
// no icon element at all, so no gap is left where it would be.
// Method: bundle the real Settings frame and header with esbuild, mount them in jsdom with a stub view body, open
// each view from its row as a person would, and compare the row's rendered icon markup with the header's.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/settings-sub-header.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { default as ProjectSettingsShell } from './src/features/projectSettings/ProjectSettingsShell';",
      "export { SettingsSubHeader } from './src/features/projectSettings/SettingsSubHeader';",
      "export { SETTINGS_VIEW_ICONS } from './src/ui/settingsViewIcons';",
      "export { SETTINGS_VIEW_IDS } from './src/lib/settingsSections';",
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
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'Event', 'KeyboardEvent', 'MouseEvent', 'getComputedStyle']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.IS_REACT_ACT_ENVIRONMENT = true;
global.MutationObserver = dom.window.MutationObserver;
global.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 0);
global.cancelAnimationFrame = (handle) => clearTimeout(handle);

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const settings = require(output);

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
let root;
async function mount(element) {
  root = createRoot(document.getElementById('root'));
  await act(async () => root.render(element));
  await settle();
}
async function unmount() {
  await act(async () => root.unmount());
}
const rows = () => [...document.querySelectorAll('.settings-link')];
const header = () => document.querySelector('.panel-header');

test('every registered view has an icon', () => {
  for (const id of settings.SETTINGS_VIEW_IDS) {
    assert.equal(typeof settings.SETTINGS_VIEW_ICONS[id], 'function', `${id} has an icon`);
  }
});

test('each view opens under a header whose icon is its row icon, and Back returns to the list', async () => {
  const views = settings.SETTINGS_VIEW_IDS;
  await mount(
    React.createElement(settings.ProjectSettingsShell, {
      projectKey: '/project',
      views,
      refreshable: false,
      renderView: () => React.createElement('div', { className: 'stub-view' }),
    }),
  );
  assert.equal(rows().length, views.length, 'every view has a row');
  for (let index = 0; index < views.length; index += 1) {
    const row = rows()[index];
    const rowIcon = row.querySelector('.icon svg');
    assert.ok(rowIcon, `row ${index} draws an icon`);
    const label = row.querySelector('.label').textContent;
    await act(async () => row.click());
    await settle();
    const headerIcon = header().querySelector('.settings-sub-header-icon svg');
    assert.ok(headerIcon, `${label}: the header draws the icon`);
    assert.equal(headerIcon.outerHTML, rowIcon.outerHTML, `${label}: the header icon is the row icon`);
    assert.equal(header().querySelector('h2').textContent, label);
    const children = [...header().querySelector('.panel-header-lead').children].map((child) => child.className.split(' ')[0] || child.tagName);
    assert.deepEqual(children, ['ghost', 'settings-sub-header-icon', 'H2'], `${label}: chevron, icon, title in order`);
    const back = header().querySelector('.panel-header-back');
    assert.ok(back.getAttribute('aria-label'), 'Back keeps its accessible name');
    assert.equal(back.getAttribute('data-tooltip'), back.getAttribute('aria-label'), 'Back keeps its tooltip');
    await act(async () => back.click());
    await settle();
    assert.equal(rows().length, views.length, `${label}: Back returns to the list`);
  }
  await unmount();
});

test('Escape outside a field still leaves the view', async () => {
  await mount(
    React.createElement(settings.ProjectSettingsShell, {
      projectKey: '/project',
      views: ['secrets'],
      refreshable: false,
      renderView: () => React.createElement('div', { className: 'stub-view' }),
    }),
  );
  await act(async () => rows()[0].click());
  await settle();
  await act(async () => document.querySelector('.stub-view').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await settle();
  assert.equal(rows().length, 1);
  await unmount();
});

test('a header with no icon draws no icon element, so no gap', async () => {
  let backs = 0;
  await mount(React.createElement(settings.SettingsSubHeader, { title: 'Plain', onBack: () => (backs += 1) }));
  assert.equal(document.querySelectorAll('.settings-sub-header-icon').length, 0);
  const children = [...header().querySelector('.panel-header-lead').children].map((child) => child.tagName);
  assert.deepEqual(children, ['BUTTON', 'H2']);
  await act(async () => document.querySelector('.panel-header-back').click());
  assert.equal(backs, 1);
  await unmount();
});
