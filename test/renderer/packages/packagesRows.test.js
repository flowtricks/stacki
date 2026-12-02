// Goal: the redesigned Packages screen (docs/packages-screen.md) is calm and complete. One status pill sums up health
// and opens a detail where Astro, package updates and the security check each say their own state and when they last
// ran (off, on with no issues, on with issues, on but failed, each with its own time); packages are one-line rows
// (logo, name, marks, version) whose purpose is a description, never on-screen text, with Markdown stripped; marks
// have accessible names; "Needs attention" comes first and open; sections collapse and the choice is remembered per
// project; the filter field appears only for a long list and narrows it; the arrow keys move between rows; an empty
// project, a project without a lockfile and a 400-package project all draw within bounds; no (i) marks remain.
// Method: the real PackagesScreen bundled for Node as the app bundles it, rendered with React in jsdom over a
// stand-in host that hands back hand-built states; each step awaits React's act, never a timer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { act } = React;
const { repoPath, ROOT } = require('../../helpers/sources');

const output = repoPath('node_modules/.stacki-test/packages-rows.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
const built = build({
  stdin: { contents: "export { default as PackagesScreen } from './src/features/packages/PackagesScreen';", resolveDir: ROOT, loader: 'tsx' },
  outfile: output,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const NOW = Date.now();
const row = (name, fields = {}) => ({
  name,
  section: 'dependencies',
  wanted: '^1.0.0',
  installed: '1.0.0',
  source: 'registry',
  group: 'site',
  glossary: undefined,
  description: undefined,
  uses: ['code'],
  useFiles: [],
  useFilesMore: 0,
  warnings: [],
  latest: { kind: 'not-checked' },
  integration: false,
  ...fields,
});

function state(fields = {}, online = {}) {
  return {
    revision: 'a'.repeat(64),
    manifest: 'read',
    manager: {
      manager: 'npm',
      source: 'lockfile',
      lockfile: 'package-lock.json',
      lockRead: 'read',
      conflicts: [],
      workspace: false,
      installed: true,
      toolVersion: '10.9.9',
    },
    node: { installed: '22.23.4', astroNeeds: '>=22.12.0' },
    astro: { installed: '7.4.13', wanted: '^7.4.13', latest: undefined },
    packages: [row('astro', { installed: '7.4.13', uses: ['astro'] })],
    packagesMore: 0,
    block: undefined,
    packageFiles: 'clean',
    online: {
      updates: 'unasked',
      security: 'unasked',
      updatesCheckedAt: undefined,
      updatesFailed: false,
      securityCheckedAt: undefined,
      securityFailed: false,
      advisories: [],
      advisoriesMore: 0,
      securitySkipped: 0,
      ...online,
    },
    usesComplete: true,
    canRun: true,
    ...fields,
  };
}

const GSAP_DESCRIPTION =
  'GSAP is a **framework-agnostic** JavaScript animation library that turns developers into animation superheroes. Build high-performance animations that work in **every** major browser. Animate CSS, SVG, canvas, React, Vue, WebGL, colors, strings, motion paths, generic objects...anything JavaScript can touch! See [the docs](https://gsap.com).';

/** Twelve packages: a security issue, an update, a long Markdown description, one with no use found. */
function busyState() {
  return state(
    {
      packages: [
        row('astro', { installed: '7.4.13', uses: ['astro'], glossary: 'astro' }),
        row('gsap', { installed: '3.12.5', description: GSAP_DESCRIPTION }),
        row('tiny-lib', { latest: { kind: 'checked', version: '1.2.0', update: 'small', deprecated: false } }),
        row('leftover', { uses: [] }),
        row('risky'),
        row('prettier', { group: 'build', section: 'devDependencies', glossary: 'prettier', uses: ['scripts'] }),
        ...Array.from({ length: 6 }, (_, index) => row(`helper-${index}`)),
      ],
    },
    {
      updates: 'allowed',
      security: 'allowed',
      updatesCheckedAt: NOW - 120_000,
      securityCheckedAt: NOW - 60_000,
      advisories: [
        { id: 7, package: 'risky', version: '1.0.0', title: 'Prototype pollution', severity: 'high', range: '<1.1.0', direct: true, fixKnown: true },
      ],
    },
  );
}

function host(value, project) {
  const reply = (payload) => Promise.resolve({ ok: true, value: payload });
  return {
    project,
    access: { kind: 'change' },
    read: () => reply(value),
    consent: () => reply(value),
    check: () => reply(value),
    search: () => reply([]),
    details: () => Promise.resolve({ ok: false, error: { code: 'offline' } }),
    plan: () => Promise.resolve({ ok: false, error: { code: 'busy' } }),
    start: () => Promise.resolve({ ok: false, error: { code: 'busy' } }),
    job: () => reply({ job: undefined, log: '' }),
    cancel: () => reply({ cancelled: true }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: undefined,
    openFonts: undefined,
  };
}

let dom;
const mounted = [];
async function mount(context, value, project = `project-${Math.random()}`) {
  await built;
  if (dom === undefined) {
    dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://127.0.0.1/' });
    require('../../helpers/popupDom').installPopupDOM(dom.window);
    global.window = dom.window;
    global.document = dom.window.document;
    global.navigator = dom.window.navigator;
    global.localStorage = dom.window.localStorage;
    global.HTMLElement = dom.window.HTMLElement;
    global.IS_REACT_ACT_ENVIRONMENT = true;
    dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  }
  // One screen at a time: the one drawn before is taken down first, so its popovers and listeners go with it.
  for (const previous of mounted.splice(0)) {
    await act(async () => previous.unmount());
  }
  document.body.innerHTML = '<div id="root"></div>';
  const { createRoot } = require('react-dom/client');
  const { PackagesScreen } = require(output);
  const root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(PackagesScreen, { host: host(value, project) })));
  await act(async () => undefined);
  mounted.push(root);
  context.after(async () => {
    for (const previous of mounted.splice(0)) {
      await act(async () => previous.unmount());
    }
  });
  return { root, project };
}

const all = (selector) => [...document.querySelectorAll(selector)];
const one = (selector) => document.querySelector(selector) ?? undefined;
const click = (element) => act(async () => element.click());
const sectionIds = () => all('[data-section]').map((section) => section.dataset.section);
const openRows = (id) => all(`[data-section=${id}] [data-package]`).map((each) => each.dataset.package);

test('one pill sums up health; the detail lists each check with its own state and time', async (context) => {
  await mount(context, busyState());
  const pill = one('.packages-pill');
  assert.equal(pill.dataset.tone, 'problem');
  assert.equal(pill.textContent, '1 security issue · 1 update');
  await click(pill);
  const line = (id) => one(`.packages-health-popover [data-line=${id}]`);
  assert.match(line('security').textContent, /^Security1 security issue · Checked .+Show$/);
  assert.match(line('updates').textContent, /^Package updates1 package can be updated · Checked .+Show$/);
  assert.equal(line('astro').textContent, 'Astro 7.4.13Up to date');
  assert.ok(one('.packages-health-popover').textContent.includes('Check again'));
  assert.ok(one('.packages-health-popover').textContent.includes('npm · package-lock.json'));
  assert.ok(!one('.packages-health-popover').textContent.includes('Last checked'), 'never a bare last-checked line');
});

test('security off, on with no issues, and on but failed each keep a visible line', async (context) => {
  await mount(context, state());
  await click(one('.packages-pill'));
  assert.equal(one('[data-line=security]').textContent, 'SecuritySecurity check is offTurn on');
  assert.equal(one('[data-line=updates]').textContent, 'Package updatesNot checkedCheck for updates');
  assert.equal(one('.packages-pill').textContent, 'Nothing needs attention');
});

test('security on with no issues: a tick line and its own time; both checks clear makes "All good"', async (context) => {
  await mount(context, state({}, { updates: 'allowed', security: 'allowed', updatesCheckedAt: NOW - 3_600_000, securityCheckedAt: NOW - 120_000 }));
  assert.equal(one('.packages-pill').textContent, 'All good');
  await click(one('.packages-pill'));
  const security = one('[data-line=security]');
  assert.equal(security.dataset.tone, 'calm');
  assert.match(security.textContent, /^SecurityNo known security issues · Checked 2 minutes ago$/);
  assert.match(one('[data-line=updates]').textContent, /All up to date · Checked 1 hour ago$/);
});

test('security on but failed: "Security not checked", the last good time, and Try again', async (context) => {
  await mount(context, state({}, { security: 'allowed', securityCheckedAt: NOW - 120_000, securityFailed: true }));
  await click(one('.packages-pill'));
  assert.match(one('[data-line=security]').textContent, /^SecuritySecurity not checked · Last checked 2 minutes agoTry again$/);
});

test('rows are one line: logo, name, marks, version; the purpose is a description, stripped of Markdown', async (context) => {
  await mount(context, busyState());
  assert.deepEqual(sectionIds(), ['attention', 'site', 'build']);
  assert.deepEqual(openRows('attention'), ['tiny-lib', 'risky']);
  assert.deepEqual(
    [...one('[data-package=leftover] .packages-row-head').children].map((child) => child.className),
    ['packages-logo', 'packages-name', 'packages-marks', 'packages-version'],
  );
  const gsap = one('[data-package=gsap] .packages-row-head');
  assert.deepEqual(
    [...gsap.children].map((child) => child.className),
    ['packages-logo', 'packages-name', 'packages-version'],
    'nothing to look at: no marks',
  );
  assert.equal(gsap.textContent, 'gsap3.12.5', 'name and version, no description on screen');
  const purpose = document.getElementById(gsap.getAttribute('aria-describedby')).textContent;
  assert.ok(purpose.startsWith('GSAP is a framework-agnostic JavaScript animation library'), purpose);
  assert.ok(!purpose.includes('**'));
  assert.ok(purpose.length <= 240);
  assert.equal(one('[data-package=astro] .packages-logo').dataset.logo, 'astro');
  assert.equal(one('[data-package=helper-0] .packages-logo').dataset.logo, 'box');
  assert.equal(one('[data-package=astro] .packages-logo img').getAttribute('alt'), '');
  assert.equal(all('.settings-info').length, 0, 'no (i) marks on the screen');
});

test('marks have accessible names, and colour is never the only signal', async (context) => {
  await mount(context, busyState());
  const labels = (name) => all(`[data-package=${name}] .packages-mark`).map((mark) => mark.getAttribute('aria-label'));
  assert.deepEqual(labels('risky'), ['1 security issue (High)']);
  assert.deepEqual(labels('tiny-lib'), ['Small update to 1.2.0']);
  assert.deepEqual(labels('leftover'), ['No direct use found']);
  assert.deepEqual(labels('helper-0'), []);
  assert.equal(all('.packages-mark[role=img]').length, all('.packages-mark').length);
});

test('a row opens to its purpose, use and actions; another closes it', async (context) => {
  await mount(context, busyState());
  await click(one('[data-package=gsap] .packages-row-head'));
  const detail = one('[data-package=gsap] [data-detail]');
  assert.ok(detail.textContent.includes('Used for: site code'));
  assert.ok(detail.textContent.includes('Remove'));
  assert.equal(one('[data-package=gsap] .packages-row-head').getAttribute('aria-expanded'), 'true');
  await click(one('[data-package=astro] .packages-row-head'));
  assert.equal(one('[data-package=gsap] [data-detail]'), undefined);
});

test('sections collapse, and the choice is remembered for the project', async (context) => {
  const { project } = await mount(context, busyState());
  await click(one('[data-section=site] .packages-section-head'));
  assert.deepEqual(openRows('site'), []);
  assert.equal(one('[data-section=site] .packages-section-head').getAttribute('aria-expanded'), 'false');
  assert.equal(JSON.parse(localStorage.getItem(`stacki.packages.sections:${project}`)).site, false);
  await mount(context, busyState(), project);
  assert.deepEqual(openRows('site'), []);
  assert.ok(openRows('build').length > 0);
});

test('the filter shows for a long list only and narrows it, opening closed sections', async (context) => {
  await mount(context, busyState());
  const field = one('.packages-search input');
  assert.ok(field);
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, 'animation');
    field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  assert.deepEqual(
    all('[data-package]').map((each) => each.dataset.package),
    ['gsap'],
  );
  await mount(context, state());
  assert.equal(one('.packages-search'), undefined);
});

test('arrow keys move between headings and rows', async (context) => {
  await mount(context, busyState());
  const stops = all('[data-nav]');
  stops[0].focus();
  await act(async () => stops[0].dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
  assert.equal(document.activeElement, stops[1]);
  await act(async () => stops[1].dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true })));
  assert.equal(document.activeElement, stops[stops.length - 1]);
});

test('an empty project, a project without a lockfile, and 400 packages all draw within bounds', async (context) => {
  await mount(
    context,
    state({ manifest: 'missing', packages: [], astro: { installed: undefined, wanted: undefined, latest: undefined }, block: 'no-manifest' }),
  );
  assert.equal(one('.packages-empty').textContent, 'No package.json');
  assert.equal(one('[data-chip]').textContent, 'No package.json');
  await mount(context, state({ manager: { ...state().manager, lockfile: undefined, lockRead: 'missing' }, block: 'no-lockfile' }));
  assert.equal(one('.packages-pill').textContent, '1 problem');
  await click(one('.packages-pill'));
  assert.ok(one('[data-line=manager-no-lockfile]'));
  assert.ok(one('.packages-health-popover').textContent.includes('npm · no lockfile'));
  const many = Array.from({ length: 400 }, (_, index) => row(`package-${index}`, { group: index % 2 === 0 ? 'site' : 'build' }));
  await mount(context, state({ packages: many, packagesMore: 12 }));
  assert.deepEqual(sectionIds(), ['site', 'build']);
  assert.equal(all('[data-package]').length, 0, 'long sections start closed');
  assert.ok(one('.packages-search'));
  assert.equal(one('.packages-list > .packages-more').textContent, 'and 12 more packages');
});
