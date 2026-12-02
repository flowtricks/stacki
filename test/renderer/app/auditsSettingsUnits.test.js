// Goal: Settings -> Audits -> Design tokens says what each unit switch does as it is set now, and the switch changes what the
// audit reports. An On "Flag em" switch never sits beside words about Off (the owner read "Off: em values are fine" beside an
// On switch and expected em to be fine); turning it off writes `allowedUnits: ["em"]` to `.stacki/audits.json`, hands the
// saved file to the audit store and asks for a fresh run, and turning it on again removes the field.
// Method: bundle the real AuditsSettings with esbuild, mount it in jsdom over a fake main that holds the audit file in memory,
// open the Design tokens section, read the em row's switch and description, click it, and read the file and the store.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const output = repoPath('node_modules/.stacki-test/audits-settings-units.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { AuditsSettings } from './src/app/settings/AuditsSettings';",
      "export { auditState } from './src/features/audits/auditStore';",
      "export { setActualRole } from './src/lib/currentRole';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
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
for (const name of ['document', 'navigator', 'HTMLElement', 'Element', 'Node', 'localStorage', 'KeyboardEvent']) {
  Object.defineProperty(global, name, { value: dom.window[name], configurable: true, writable: true });
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
global.IS_REACT_ACT_ENVIRONMENT = true;

// The project's audit file, absent at first: every setting at its default, so em is flagged.
let disk;
window.avb = new Proxy(
  {
    projectMetadata: async () => ({ ok: true, value: { source: disk } }),
    writeProjectMetadata: async (input) => {
      disk = input.write.source;
      return { ok: true, value: { source: disk } };
    },
  },
  { get: (known, name) => known[name] ?? (String(name).startsWith('on') ? () => () => {} : async () => ({})) },
);

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const settings = require(output);
settings.setActualRole(settings.ADMIN_VIEW);

const emRow = () =>
  [...document.querySelectorAll('.audits-settings-plain')].find((row) => row.querySelector('.app-role-toggle-label')?.textContent === 'Flag em');
const rowState = () => {
  const row = emRow();
  return row === undefined
    ? undefined
    : {
        checked: row.querySelector('[role="switch"]').getAttribute('aria-checked'),
        description: row.querySelector('.audits-settings-description').textContent,
      };
};

test('the em switch says what it does as set, and turning it off allows em in the file and the next audit', async () => {
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(settings.AuditsSettings, { projectPath: '/site' })));
  const tokens = await waitFor({
    what: 'the Design tokens section',
    read: async () => {
      await act(async () => undefined);
      return [...document.querySelectorAll('.audits-settings-disclosure')].find((button) => button.textContent.includes('Design tokens'));
    },
    until: (found) => found !== undefined,
  });
  await act(async () => tokens.click());
  assert.deepEqual(rowState(), { checked: 'true', description: 'On: em values in the properties below need a variable' }, 'on by default, and said so');

  const requestBefore = settings.auditState().request;
  await act(async () => emRow().querySelector('[role="switch"]').click());
  const off = await waitFor({
    what: 'the em switch to turn off',
    read: async () => {
      await act(async () => undefined);
      return rowState();
    },
    until: (state) => state?.checked === 'false',
  });
  assert.equal(off.description, 'Off: em values are fine without a variable');
  assert.deepEqual(JSON.parse(disk).tokens.allowedUnits, ['em'], 'the project file allows em');
  assert.deepEqual(settings.auditState().ignores.value.tokens.allowedUnits, ['em'], 'the audit store has the saved rules');
  assert.equal(settings.auditState().request, requestBefore + 1, 'the panel audits again');

  await act(async () => emRow().querySelector('[role="switch"]').click());
  await waitFor({
    what: 'the em switch to turn on again',
    read: async () => {
      await act(async () => undefined);
      return rowState();
    },
    until: (state) => state?.checked === 'true' && state.description.startsWith('On:'),
  });
  assert.equal(JSON.parse(disk).tokens, undefined, 'back at the defaults, the file says nothing about tokens');
  await act(async () => root.unmount());
});
