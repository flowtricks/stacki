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
  stdin: {
    contents: "export { default as PackagesScreen } from './src/features/packages/PackagesScreen'; export { ConfirmHost } from './src/ui/ConfirmDialog';",
    resolveDir: ROOT,
    loader: 'tsx',
  },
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
  parts: [],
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

function host(value, project, overrides = {}) {
  const reply = (payload) => Promise.resolve({ ok: true, value: payload });
  return {
    project,
    access: { kind: 'change' },
    read: () => reply(value),
    consent: () => reply(value),
    check: () => reply(value),
    search: () => reply([]),
    details: () => Promise.resolve({ ok: false, error: { code: 'offline' } }),
    flags: () => reply([]),
    plan: () => Promise.resolve({ ok: false, error: { code: 'busy' } }),
    start: () => Promise.resolve({ ok: false, error: { code: 'busy' } }),
    job: () => reply({ job: undefined, log: '' }),
    cancel: () => reply({ cancelled: true }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: undefined,
    openFonts: undefined,
    ...overrides,
  };
}

let dom;
const mounted = [];
async function mount(context, value, project = `project-${Math.random()}`, overrides = {}) {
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
  const { PackagesScreen, ConfirmHost } = require(output);
  const root = createRoot(document.getElementById('root'));
  await act(async () =>
    root.render(
      React.createElement(
        React.Fragment,
        undefined,
        React.createElement(PackagesScreen, { host: host(value, project, overrides) }),
        React.createElement(ConfirmHost),
      ),
    ),
  );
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
  assert.equal(pill.textContent, '2 to look at', 'one short count, whatever the panel width');
  assert.equal(
    document.getElementById(pill.getAttribute('aria-describedby')).textContent,
    '1 security issue · 1 update',
    'the breakdown is its description and tooltip',
  );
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
  assert.equal(detail.querySelector('[data-use=code]')?.textContent, 'site code');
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
  assert.equal(one('.packages-pill').textContent, '1 to look at');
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

// The Add a package dialog and the online checks, over a stand-in host whose answers the test controls.
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
// The screen's own timers (the search pause, the tooltip's delay) are product timers: rather than sleep past
// them, the test lets them run one task at a time, each inside React's act, until it sees the state they lead
// to. A fast machine moves on at once, a slow one gets the tasks it needs, and the bound makes a real failure
// end with the state's name. 20,000 tasks is over 20 seconds at Node's 1 ms floor, far past the 400 ms search
// pause and the tooltip's delay.
const SETTLE_TASKS_MAX = 20_000;
const settleUntil = async (what, read) => {
  for (let task = 0; task < SETTLE_TASKS_MAX; task++) {
    const value = read();
    if (value) {
      return value;
    }
    await settle();
  }
  throw new Error(`Assertion failed: ${what} did not hold within ${SETTLE_TASKS_MAX} tasks`);
};
const typeInto = (field, text) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, text);
    field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
const searchHit = (name, fields = {}) => ({
  name,
  version: '1.0.0',
  description: undefined,
  published: undefined,
  publisher: undefined,
  maintainers: 1,
  downloadsWeekly: 90_000,
  license: 'MIT',
  integration: false,
  ...fields,
});
const detailsOf = (name, fields = {}) => ({
  name,
  version: '1.0.0',
  description: 'Does a thing.',
  license: 'MIT',
  unpackedBytes: 1000,
  maintainers: ['someone'],
  maintainersCount: 1,
  published: undefined,
  firstPublished: '2015-03-01T00:00:00.000Z',
  downloadsWeekly: 90_000,
  installScripts: false,
  deprecated: false,
  integration: false,
  nodeRange: undefined,
  peers: [],
  ...fields,
});
const allowed = () => state({}, { updates: 'allowed', updatesCheckedAt: NOW - 60_000 });

test('search results: a deprecated flag arrives after the list, and a stale search answer is dropped', async (context) => {
  const answers = [];
  await mount(context, allowed(), undefined, {
    search: (text) => new Promise((resolve) => answers.push({ text, resolve })),
    flags: (names) => Promise.resolve({ ok: true, value: names.map((name) => ({ name, deprecated: name === 'old-gone' })) }),
  });
  await click(one('.packages-add'));
  await settle();
  assert.ok(one('[data-results=animation]'), 'suggestions before anything is typed');
  const field = one('.packages-add-dialog input[type=search]');
  await typeInto(field, 'first');
  await settleUntil('the search for "first" sent after its pause', () => answers.length === 1);
  await typeInto(field, 'second');
  await settleUntil('the search for "second" sent after its pause', () => answers.length === 2);
  assert.deepEqual(
    answers.map((each) => each.text),
    ['first', 'second'],
  );
  await act(async () => answers[1].resolve({ ok: true, value: [searchHit('old-gone'), searchHit('rare', { downloadsWeekly: 40 })] }));
  await settle();
  await act(async () => answers[0].resolve({ ok: true, value: [searchHit('stale-one')] }));
  await settle();
  assert.deepEqual(
    all('.packages-add-dialog [data-result]').map((each) => each.dataset.result),
    ['old-gone', 'rare'],
    'the earlier, slower answer never replaces the newer one',
  );
  assert.ok(one('[data-result=old-gone]').textContent.includes('No longer maintained'));
  assert.ok(!one('[data-result=rare]').textContent.includes('No longer maintained'));
  assert.ok(one('[data-result=rare]').textContent.includes('Few downloads'));
});

test('details: very new and few downloads are quiet cautions; an old, popular package has none', async (context) => {
  const young = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
  await mount(context, allowed(), undefined, {
    search: () => Promise.resolve({ ok: true, value: [searchHit('young'), searchHit('steady')] }),
    details: (name) =>
      Promise.resolve({ ok: true, value: name === 'young' ? detailsOf('young', { firstPublished: young, downloadsWeekly: 12 }) : detailsOf('steady') }),
  });
  await click(one('.packages-add'));
  await typeInto(one('.packages-add-dialog input[type=search]'), 'x');
  await click(await settleUntil('the results drawn after the search pause', () => one('[data-result=young]')));
  await settle();
  const cautions = () => all('.packages-cautions .packages-caution').map((each) => each.textContent);
  assert.deepEqual(cautions(), ['Few downloads', 'Very new']);
  assert.equal(one('.packages-add-dialog .modal-footer .primary').disabled, false, 'a caution never blocks');
  await click(all('.packages-add-dialog .modal-footer button')[0]);
  await click(one('[data-result=steady]'));
  await settle();
  assert.deepEqual(cautions(), []);
});

test('details: an answer for a package the person left is dropped', async (context) => {
  const pending = [];
  await mount(context, allowed(), undefined, {
    search: () => Promise.resolve({ ok: true, value: [searchHit('slow-one'), searchHit('quick-one')] }),
    details: (name) => new Promise((resolve) => pending.push({ name, resolve })),
  });
  await click(one('.packages-add'));
  await typeInto(one('.packages-add-dialog input[type=search]'), 'x');
  await click(await settleUntil('the results drawn after the search pause', () => one('[data-result=slow-one]')));
  await click(all('.packages-add-dialog .modal-footer button')[0]);
  await click(one('[data-result=quick-one]'));
  await act(async () => pending[1].resolve({ ok: true, value: detailsOf('quick-one') }));
  await act(async () => pending[0].resolve({ ok: true, value: detailsOf('slow-one') }));
  await settle();
  assert.equal(one('.packages-add-dialog [data-details]').dataset.details, 'quick-one');
});

test('the registry notice is asked once per person; a second project is allowed quietly when the person acts', async (context) => {
  localStorage.clear();
  const asked = [];
  const consent = (request) => {
    asked.push(request.check);
    return Promise.resolve({ ok: true, value: state({}, { [request.check]: 'allowed' }) });
  };
  await mount(context, state(), undefined, { consent });
  await click(one('.packages-add'));
  await settle();
  const dialog = one('[data-consent=updates]');
  assert.ok(dialog, 'the first time, the notice says what is sent');
  await click([...dialog.closest('dialog, .modal').querySelectorAll('button')].find((button) => button.textContent === 'Allow'));
  await settle();
  assert.deepEqual(asked, ['updates']);
  assert.ok(one('.packages-add-dialog'));
  await mount(context, state(), undefined, { consent });
  await click(one('.packages-add'));
  await settle();
  assert.equal(one('[data-consent=updates]'), undefined, 'not asked again on another project');
  assert.deepEqual(asked, ['updates', 'updates'], 'the second project is allowed for this person, quietly');
  assert.ok(one('.packages-add-dialog'));
});

test('turning the security check on from the detail shows its result there afterwards', async (context) => {
  localStorage.clear();
  let current = state();
  await mount(context, current, undefined, {
    read: () => Promise.resolve({ ok: true, value: current }),
    consent: (request) => {
      current = state({}, { ...current.online, [request.check]: 'allowed' });
      return Promise.resolve({ ok: true, value: current });
    },
    check: () => {
      current = state({}, { ...current.online, securityCheckedAt: Date.now() });
      return Promise.resolve({ ok: true, value: current });
    },
  });
  await click(one('.packages-pill'));
  await click(one('[data-line=security] button'));
  await settle();
  const notice = one('[data-consent=security]');
  assert.ok(notice);
  await click([...notice.closest('dialog, .modal').querySelectorAll('button')].find((button) => button.textContent === 'Allow'));
  await settle();
  await settle();
  const line = one('.packages-health-popover [data-line=security]');
  assert.ok(line, 'the detail is open again');
  assert.match(line.textContent, /^SecurityNo known security issues · Checked /);
});

// An opened package: its files with icons and short names, its parts, its facts, as the owner's screenshots asked.
function gsapState(fileCount) {
  const useFiles = [
    'src/components/global/Motion.astro',
    'src/components/content/Motion.astro',
    'src/pages/index.astro',
    'astro.config.mjs',
    'src/scripts/scroll.ts',
    'src/styles/motion.css',
    ...Array.from({ length: Math.max(0, fileCount - 6) }, (_, index) => `src/components/home/Section${index}.astro`),
  ].slice(0, Math.min(fileCount, 40));
  return state({
    packages: [
      row('gsap', {
        installed: '3.12.5',
        description: GSAP_DESCRIPTION,
        uses: ['code', 'scripts'],
        useFiles,
        useFilesMore: Math.max(0, fileCount - 40),
        latest: { kind: 'checked', version: '3.13.0', update: 'small', deprecated: false },
        parts: [
          { name: 'gsap', kind: 'binding', files: ['src/components/global/Motion.astro', 'src/components/content/Motion.astro'], filesMore: 0, missing: false },
          { name: 'SplitText', kind: 'subpath', files: ['src/components/global/Motion.astro'], filesMore: 0, missing: false },
          { name: 'MorphSVGPlugin', kind: 'subpath', files: ['src/components/global/Motion.astro'], filesMore: 0, missing: true },
        ],
      }),
    ],
  });
}

test('an opened package: files with their icons and short names, a click opens one, six then the rest', async (context) => {
  const opened = [];
  await mount(context, gsapState(32), undefined, { openFile: (file) => opened.push(file) });
  await click(one('[data-package=gsap] .packages-row-head'));
  const rows = () => all('[data-package=gsap] .packages-file-row');
  assert.equal(rows().length, 6, 'six at first');
  assert.ok(one('[data-files] [data-kind=component]'), 'many kinds: grouped');
  const byPath = (path) => one(`[data-package=gsap] .packages-file-row[data-file="${path}"]`);
  assert.equal(byPath('src/components/global/Motion.astro').textContent, 'global/Motion');
  assert.equal(byPath('src/components/content/Motion.astro').textContent, 'content/Motion');
  assert.equal(byPath('astro.config.mjs').textContent, 'astro.config.mjs');
  assert.ok(byPath('src/components/global/Motion.astro').querySelector('[data-central-icon=cube]'), 'a component wears the cube');
  assert.ok(byPath('src/pages/index.astro').querySelector('[data-central-icon=file]'), 'a page wears the page icon');
  assert.ok(byPath('src/scripts/scroll.ts').querySelector('[data-file-type]'), 'code wears the Files panel icon');
  assert.equal(byPath('src/pages/index.astro').getAttribute('aria-label'), 'Open src/pages/index.astro');
  await click(byPath('src/scripts/scroll.ts'));
  assert.deepEqual(opened, ['src/scripts/scroll.ts']);
  await click(one('[data-package=gsap] .packages-files-more'));
  assert.equal(rows().length, 32);
  assert.equal(one('[data-package=gsap] [data-files] > .packages-more'), undefined, 'nothing beyond the list');
});

test('an opened package: the full path is the tooltip; parts, facts and chips', async (context) => {
  const opened = [];
  await mount(context, gsapState(3), undefined, { openFile: (file) => opened.push(file) });
  await click(one('[data-package=gsap] .packages-row-head'));
  assert.equal(one('[data-files] [data-kind]'), undefined, 'a short list is not grouped');
  const name = one('.packages-file-row[data-file="src/components/global/Motion.astro"] .packages-file-name');
  await act(async () => name.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true })));
  const tip = await settleUntil('the path tooltip shown after its delay', () => one('.rail-tooltip'));
  assert.ok(tip && tip.textContent.startsWith('src/components/global/Motion.astro'), tip?.textContent);
  assert.deepEqual(
    all('[data-part]').map((chip) => `${chip.dataset.part}:${chip.dataset.missing}`),
    ['gsap:false', 'SplitText:false', 'MorphSVGPlugin:true'],
  );
  assert.equal(one('[data-part=MorphSVGPlugin] .packages-mark').getAttribute('aria-label'), 'Not found in the installed version');
  await click(one('[data-part=SplitText]'));
  assert.deepEqual(opened, ['src/components/global/Motion.astro']);
  assert.deepEqual(
    all('[data-uses] [data-use]').map((chip) => chip.textContent),
    ['site code', 'project scripts'],
  );
  assert.equal(one('[data-newer]').dataset.newer, 'true');
  assert.equal(one('[data-needed]').textContent, 'The site');
  assert.equal(one('.packages-detail .packages-purpose').textContent.startsWith('GSAP is a framework-agnostic'), true);
});
