// Goal: the redesigned Packages screen (docs/packages-screen.md) is calm and complete. One status pill sums up health
// and opens a detail where Astro, package updates and the security check each say their own state and when they last
// ran (off, on with no issues, on with issues, on but failed, each with its own time); packages are one-line rows
// (logo, name, marks, version) whose purpose is a description, never on-screen text, with Markdown stripped; marks
// have accessible names; "Needs attention" comes first and open; sections collapse and the choice is remembered per
// project; the filter field appears only for a long list and narrows it; 3,000 packages are all listed, a window at a
// time, and the last is reached by scrolling, the keyboard and search; the arrow keys move between rows; an empty
// project, a project without a lockfile and a 400-package project all draw within bounds; no (i) marks remain.
// A row opens a details window (a native modal dialog: focus inside, Escape and the close icon close it, focus back on
// the row) whose foot keeps Update and Remove, with icons, outside the scrolling body; both still go through "Review
// changes"; when nothing can change they stay, disabled, with the reason as a tooltip. "Where it's used" is tabs by
// kind with counts over a list that scrolls, a filter for a long one, and a click that hands the host the file and its
// places; "Parts you use" is a filtered list that does the same; Add leads a result already in the project to it.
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
    job: () => reply({ job: undefined, log: '', failedBuilds: [] }),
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

const keep = () => one('[data-keep]');
const security = () => one('[data-card=security]');
const securityWords = () => security().querySelector('[data-keep-security]').textContent;
const securityWhen = () => security().querySelector('.packages-card-muted')?.textContent;

const card = (name) => one(`[data-card=${name}]`);
const checked = (version, update) => ({ kind: 'checked', version, update, deprecated: false });
const withUpdates = (fields = {}, online = {}) =>
  state(
    {
      packages: [
        row('astro', { installed: '7.4.13', uses: ['astro'] }),
        row('gsap', { installed: '3.12.5', latest: checked('3.13.0', 'small') }),
        row('lenis', { latest: checked('2.0.0', 'major') }),
        row('zod', { latest: checked('1.4.0', 'small') }),
      ],
      ...fields,
    },
    { updates: 'allowed', security: 'allowed', updatesCheckedAt: NOW - 60_000, securityCheckedAt: NOW - 86_400_000, ...online },
  );
const newerAstro = (latest) => ({ astro: { installed: '7.4.13', wanted: '^7.4.13', latest } });

test('updates and security are cards of their own: "3 updates · 1 major" with Review; the shield, its time and a refresh', async (context) => {
  await mount(context, withUpdates());
  assert.deepEqual(
    all('[data-card]').map((each) => each.dataset.card),
    ['updates', 'security'],
  );
  assert.equal(card('updates').querySelector('[data-keep-words]').textContent, '3 updates');
  assert.equal(card('updates').querySelector('.packages-card-muted').textContent, '1 major', 'the majors are the muted line');
  assert.ok(card('updates').querySelector('[data-help-tip=updateKinds]'), 'the counts have their "?"');
  const review = card('updates').querySelector('.packages-card-action');
  assert.equal(review.textContent, 'Review');
  assert.ok(review.classList.contains('primary'));
  assert.equal(card('updates').querySelectorAll('button').length, 1, 'the updates card holds nothing else');
  assert.equal(securityWords(), 'No known security issues');
  assert.equal(securityWhen(), 'Checked yesterday');
  assert.equal(security().querySelector('[data-central-icon]').getAttribute('data-central-icon'), 'shield-search');
  const refresh = security().querySelector('.packages-keep-small');
  assert.equal(refresh.getAttribute('data-tooltip'), 'Check again', 'the app’s own tooltip, never a native title');
  assert.equal(refresh.hasAttribute('title'), false);
  assert.equal(one('.packages-health-popover'), undefined, 'no popover');
});

test('security issues: the count in the warning tone with Review, its time and the refresh', async (context) => {
  await mount(context, busyState());
  assert.equal(security().dataset.tone, 'problem');
  assert.equal(securityWords(), '1 security issue');
  assert.equal(security().querySelector('[data-action=review-security]').textContent, 'Review');
  assert.equal(securityWhen(), 'Checked 1 minute ago');
});

test('Astro only: its card, then the security card; nothing to say about other updates, so no updates card', async (context) => {
  const planned = [];
  await mount(
    context,
    state({ ...newerAstro('7.4.14') }, { updates: 'allowed', security: 'allowed', updatesCheckedAt: NOW - 60_000, securityCheckedAt: NOW - 60_000 }),
    undefined,
    {
      plan: (request) => {
        planned.push(request.change);
        return new Promise(() => undefined);
      },
    },
  );
  assert.deepEqual(
    all('[data-card]').map((each) => each.dataset.card),
    ['astro', 'security'],
  );
  assert.equal(card('astro').querySelector('.packages-card-title').textContent, 'Astro 7.4.14');
  assert.equal(card('astro').querySelector('.packages-card-muted').textContent, 'You have 7.4.13');
  const update = card('astro').querySelector('[data-action=update-astro]');
  assert.equal(update.textContent, 'Update', 'a short button');
  assert.ok(update.classList.contains('primary'), 'the only action is blue');
  await click(update);
  assert.deepEqual(planned, [{ kind: 'update', name: 'astro', version: '7.4.14' }], 'a small Astro update runs at once');
});

test('both: Update Astro steps back beside Review; a major Astro update says so and is reviewed first', async (context) => {
  await mount(context, withUpdates(newerAstro('7.4.14')));
  assert.equal(card('astro').querySelector('[data-action=update-astro]').classList.contains('primary'), false, 'secondary beside Review');
  assert.ok(card('updates').querySelector('.packages-card-action.primary'));
  await mount(context, withUpdates(newerAstro('8.0.0')), undefined, { plan: () => new Promise(() => undefined) });
  assert.equal(card('astro').querySelector('.packages-card-muted').textContent, 'Major update · you have 7.4.13');
  await click(card('astro').querySelector('[data-action=update-astro]'));
  await settle();
  assert.ok(one('.packages-review-dialog'), 'a major Astro update opens Review changes');
});

test('none: only when all three would say "fine" do they collapse into one calm line', async (context) => {
  await mount(context, state({}, { updates: 'allowed', security: 'allowed', updatesCheckedAt: NOW - 86_400_000, securityCheckedAt: NOW - 86_400_000 }));
  assert.equal(keep().dataset.keep, 'all-current');
  assert.equal(one('[data-keep-words]').textContent, 'Everything is up to date · checked yesterday');
  assert.equal(all('[data-card]').length, 0, 'no cards');
  assert.equal(one('[data-keep=all-current] button').getAttribute('data-tooltip'), 'Check again');
  await mount(context, state({}, { updates: 'allowed', updatesCheckedAt: NOW - 60_000 }));
  assert.deepEqual(
    all('[data-card]').map((each) => each.dataset.card),
    ['setup'],
    'security off is something to say: the Turn on card, never an all-clear',
  );
});

test('nothing checked, security off: the security card is the Turn on card, with ONE action and no Check now beside it', async (context) => {
  await mount(context, state());
  const setup = card('setup');
  assert.equal(setup.dataset.setup, 'security');
  assert.equal(setup.querySelector('[data-keep-words]').textContent, 'Security check is off');
  assert.equal(setup.querySelector('.packages-card-muted').textContent, 'Turn it on to hear about known issues in your packages');
  assert.equal(setup.querySelector('.packages-card-icon [data-central-icon]')?.getAttribute('data-central-icon'), 'shield-search');
  assert.deepEqual(
    all('[data-card] button').map((button) => button.textContent),
    ['Turn on'],
    'one action in all the cards: Turn on turns both checks on',
  );
});

test('security on, updates not checked: the updates card says "Not checked yet" with ONE Check now; a check in flight is a skeleton', async (context) => {
  await mount(context, state({}, { security: 'allowed', securityCheckedAt: NOW - 120_000 }));
  assert.deepEqual(
    all('[data-card]').map((each) => each.dataset.card),
    ['updates', 'security'],
  );
  assert.equal(card('updates').querySelector('[data-keep-words]').textContent, 'Not checked yet');
  assert.equal(card('updates').querySelector('.packages-card-muted').textContent, 'Check for updates and security issues');
  assert.equal(card('updates').querySelector('.packages-card-action').textContent, 'Check now');
  let release;
  await mount(context, state({}, { updates: 'allowed', security: 'allowed', securityCheckedAt: NOW - 120_000 }), undefined, {
    check: () => new Promise((resolve) => (release = resolve)),
  });
  await click(card('updates').querySelector('.packages-card-action'));
  assert.ok(card('updates').querySelector('[data-progress]'), 'a skeleton while it checks');
  assert.ok(security().querySelector('[data-progress]'));
  await act(async () => release({ ok: true, value: state({}, { updates: 'allowed', security: 'allowed', updatesCheckedAt: NOW, securityCheckedAt: NOW }) }));
  assert.equal(keep().dataset.keep, 'all-current', 'all fine once checked: the calm line');
});

test('problems: compact rows of their own, only when present, with no fill', async (context) => {
  const needsLook = withUpdates({
    packages: [
      row('astro', { installed: '7.4.13', uses: ['astro'] }),
      row('needs-react', { warnings: [{ kind: 'peer-missing', peer: 'react', range: '^18' }] }),
    ],
  });
  await mount(context, needsLook);
  const problem = one('[data-problems] [data-line=package-warnings]');
  assert.ok(problem, 'packages that need a look');
  assert.equal(problem.closest('[data-card]') ?? undefined, undefined, 'a problem is a row of its own, outside the cards');
  await mount(context, withUpdates());
  assert.equal(one('[data-problems]'), undefined, 'no problems: no rows');
});

test('rows are one line: logo, name, marks, version; the purpose is a description, stripped of Markdown', async (context) => {
  await mount(context, busyState());
  assert.deepEqual(sectionIds(), ['astro', 'design', 'tools', 'other'], 'by purpose; nothing moves to a group of its own for a mark');
  assert.deepEqual(openRows('design'), ['gsap']);
  assert.ok(openRows('other').includes('risky') && openRows('other').includes('tiny-lib'));
  assert.deepEqual(
    [...one('[data-package=leftover] .packages-row-head').children].map((child) => child.className),
    ['brand-logo', 'packages-name', 'packages-marks', 'packages-version'],
  );
  const gsap = one('[data-package=gsap] .packages-row-head');
  assert.deepEqual(
    [...gsap.children].map((child) => child.className),
    ['brand-logo', 'packages-name', 'packages-version'],
    'nothing to look at: no marks',
  );
  assert.equal(gsap.textContent, 'gsap3.12.5', 'name and version, no description on screen');
  const purpose = document.getElementById(gsap.getAttribute('aria-describedby')).textContent;
  assert.ok(purpose.startsWith('GSAP is a framework-agnostic JavaScript animation library'), purpose);
  assert.ok(!purpose.includes('**'));
  assert.ok(purpose.length <= 240);
  assert.equal(one('[data-package=astro] .brand-logo').dataset.logo, 'astro');
  assert.equal(one('[data-package=helper-0] .brand-logo').dataset.logo, 'box');
  assert.equal(one('[data-package=astro] .brand-logo img').getAttribute('alt'), '');
  assert.equal(all('.settings-info').length, 0, 'no (i) marks on the screen');
});

test('marks have accessible names, and color is never the only signal', async (context) => {
  await mount(context, busyState());
  const labels = (name) => all(`[data-package=${name}] .packages-mark`).map((mark) => mark.getAttribute('aria-label'));
  assert.deepEqual(labels('risky'), ['1 security issue (High)']);
  assert.deepEqual(labels('tiny-lib'), ['Small update to 1.2.0']);
  assert.deepEqual(labels('leftover'), ['No direct use found']);
  assert.deepEqual(labels('helper-0'), []);
  assert.equal(all('.packages-mark[role=img]').length, all('.packages-mark').length);
});

const dialog = () => one('dialog[data-popup=modal][open] .packages-details-dialog');
const escape = () =>
  act(async () => {
    one('dialog[data-popup=modal][open]').dispatchEvent(new dom.window.Event('cancel', { cancelable: true }));
  });

test('a row opens a details window; the row stays one line; Escape and the close icon close it and focus goes back', async (context) => {
  await mount(context, busyState());
  const head = one('[data-package=gsap] .packages-row-head');
  assert.equal(head.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(head.hasAttribute('aria-expanded'), false, 'no expand state: the row never grows');
  head.focus();
  await click(head);
  await settle();
  const window = dialog();
  assert.ok(window, 'the details window opened');
  assert.equal(one('dialog[data-popup=modal][open]').getAttribute('role'), 'dialog');
  const labelled = one('dialog[data-popup=modal][open]').getAttribute('aria-labelledby');
  assert.equal(document.getElementById(labelled)?.textContent, 'gsap', 'named by its heading');
  assert.equal(all('[data-package=gsap] .packages-row-head ~ *:not(.packages-described)').length, 0, 'nothing opens under the row');
  assert.ok(window.contains(document.activeElement), 'focus moved into the window');
  assert.deepEqual(
    all('[data-fact]').map((fact) => fact.dataset.fact),
    ['version', 'range', 'used-by', 'security'],
    'one list of facts; the registry’s join it once asked',
  );
  assert.deepEqual(
    all('.packages-details-section').map((section) => section.dataset.detailsSection),
    ['used-in'],
  );
  await escape();
  await settle();
  assert.equal(dialog(), undefined, 'Escape closed it');
  assert.equal(document.activeElement, head, 'focus is back on the row');
  // Enter on the focused row opens it again (a button's own key); the close icon closes it.
  await act(async () => head.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await click(head);
  await settle();
  await click(one('button.packages-details-close'));
  await settle();
  assert.equal(dialog(), undefined, 'the close icon closed it');
});

test('the details window: the foot holds Update and Remove with their icons outside the scrolling body', async (context) => {
  const planned = [];
  await mount(context, busyState(), undefined, {
    plan: (request) => {
      planned.push(request.change);
      return new Promise(() => undefined);
    },
  });
  await click(one('[data-package=tiny-lib] .packages-row-head'));
  await settle();
  const body = one('[data-details-body]');
  const foot = one('[data-details-foot]');
  assert.ok(body && foot);
  assert.equal(body.contains(foot), false, 'the foot is not inside what scrolls');
  assert.equal(foot.previousElementSibling, body, 'the foot follows the body, always in view');
  const update = foot.querySelector('[data-action=update]');
  const remove = foot.querySelector('[data-action=remove]');
  assert.equal(update.textContent, 'Update to 1.2');
  assert.ok(update.classList.contains('primary'));
  assert.ok(update.querySelector('[data-central-icon]'), 'Update wears its icon');
  assert.ok(remove.querySelector('[data-central-icon]'), 'Remove wears its icon');
  assert.equal(one('[data-links] [data-link=npm]').getAttribute('href'), 'https://www.npmjs.com/package/tiny-lib', 'the npm page is with the links in About');
  await click(update);
  await settle();
  assert.equal(dialog(), undefined, 'the details window left for the review');
  assert.ok(one('.packages-review-dialog'), '"Review changes" opened, as before');
  assert.deepEqual(planned, [{ kind: 'update', name: 'tiny-lib', version: '1.2.0' }]);
  await click(all('.packages-review-dialog .modal-footer button')[0]);
  await settle();
  await click(one('[data-package=tiny-lib] .packages-row-head'));
  await settle();
  await click(one('[data-details-foot] [data-action=remove]'));
  await settle();
  assert.deepEqual(planned.at(-1), { kind: 'remove', name: 'tiny-lib' });
  assert.ok(one('.packages-review-dialog'), 'Remove asks through the same review, its button the destructive one');
});

test('the details window: Update and Remove stay, disabled, and say why when nothing can change', async (context) => {
  await mount(context, busyState(), undefined, { access: { kind: 'look', missing: 'code' } });
  await click(one('[data-package=tiny-lib] .packages-row-head'));
  await settle();
  const update = one('[data-details-foot] [data-action=update]');
  const remove = one('[data-details-foot] [data-action=remove]');
  assert.equal(update.disabled, true);
  assert.equal(remove.disabled, true);
  assert.ok(remove.closest('.tip-anchor').getAttribute('aria-describedby'), 'the reason is the tooltip');
  await escape();
  await mount(context, busyState());
  await click(one('[data-package=gsap] .packages-row-head'));
  await settle();
  const off = one('[data-details-foot] [data-action=update]');
  assert.equal(off.disabled, true, 'no newer version checked: Update is off');
  assert.equal(off.textContent, 'Update');
  assert.equal(one('[data-details-foot] [data-action=remove]').disabled, false);
  assert.equal(one('[data-fact=version] [data-newer]'), undefined, 'no newer version checked: no arrow');
});

test('Add: a result for a package already in the project opens its details window', async (context) => {
  await mount(
    context,
    state({ packages: [row('astro', { installed: '7.4.13', uses: ['astro'] }), row('gsap')] }, { updates: 'allowed', updatesCheckedAt: NOW }),
  );
  await click(one('.packages-add'));
  await settle();
  const added = one('.packages-add-dialog [data-result=gsap]');
  assert.equal(added.dataset.added, 'true');
  assert.equal(added.disabled, false);
  await click(added);
  await settle();
  assert.equal(one('.packages-add-dialog'), undefined, 'Add left first');
  assert.equal(one('.packages-details-name')?.textContent, 'gsap');
});

test('sections collapse, and the choice is remembered for the project', async (context) => {
  const { project } = await mount(context, busyState());
  await click(one('[data-section=other] .packages-section-toggle'));
  assert.deepEqual(openRows('other'), []);
  assert.equal(one('[data-section=other] .packages-section-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(JSON.parse(localStorage.getItem(`stacki.packages.sections:${project}`)).other, false);
  await mount(context, busyState(), project);
  assert.deepEqual(openRows('other'), []);
  assert.ok(openRows('tools').length > 0);
  assert.ok(one('[data-section=tools] [data-help-tip=tools] .prop-tip-icon'), 'every group heading has its "?"');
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
  assert.equal(one('.ui-empty-state-title').textContent, 'No package.json');
  assert.equal(one('[data-chip]').textContent, 'No package.json');
  await mount(context, state({ packages: [] }));
  assert.equal(one('.ui-empty-state-title').textContent, 'No packages yet');
  const add = one('.ui-empty-state-action button.packages-add');
  assert.ok(add && add.classList.contains('primary'), 'the empty card has the one blue Add package button');
  assert.equal(one('[data-keep]'), undefined, 'nothing to keep up to date yet');
  await mount(context, state({ manager: { ...state().manager, lockfile: undefined, lockRead: 'missing' }, block: 'no-lockfile' }));
  assert.equal(one('[data-foot] .packages-foot-made').textContent, 'npm · no lockfile');
  assert.equal(one('[data-foot] [data-help-tip]').dataset.helpTip, 'manager');
  assert.ok(one('[data-problems] [data-line=manager-no-lockfile]'), 'a problem is a compact row of its own');
  const many = Array.from({ length: 400 }, (_, index) =>
    row(`package-${index}`, { group: index % 2 === 0 ? 'site' : 'build', section: index % 2 === 0 ? 'dependencies' : 'devDependencies' }),
  );
  await mount(context, state({ packages: many }));
  assert.deepEqual(sectionIds(), ['tools', 'other']);
  assert.equal(all('[data-package]').length, 0, 'long sections start closed');
  assert.ok(one('.packages-search'));
  assert.equal(one('.packages-more'), undefined, 'never "and N more": every package is listed');
});

test('3,000 packages: every one listed, drawn a window at a time; the last is reached by scrolling, the keyboard and search', async (context) => {
  const count = 3000;
  const many = Array.from({ length: count }, (_, index) => row(`package-${index}`));
  await mount(context, state({ packages: many }), `project-${Math.random()}`);
  await click(one('[data-section=other] .packages-section-toggle'));
  const box = one('[data-virtual]');
  assert.ok(box, 'a long list is drawn in its own window');
  const drawn = () => all('[data-virtual] [data-package]').map((each) => each.dataset.package);
  assert.ok(drawn().length > 0 && drawn().length < 80, `only a window of rows is in the page (${drawn().length})`);
  assert.equal(one('[data-virtual] .packages-virtual-space').style.height, `${(count + 1) * 30}px`, 'the window is as tall as every package');
  // The cost is held by counting, not by the clock (test-timing scan): opening the section draws only the window's rows
  // (asserted above), so the work to draw does not grow with the 3,000 packages.
  // Scrolled to the end, the last package is drawn.
  await act(async () => {
    box.scrollTop = (count + 1) * 30;
    box.dispatchEvent(new dom.window.Event('scroll'));
  });
  assert.ok(drawn().includes('package-999'), 'names sort as text: package-999 is last');
  // The keyboard walks the whole list: Home goes to the heading, End to the last row, focused.
  const first = one('[data-virtual] [data-package] .packages-row-head');
  first.focus();
  await act(async () => first.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Home', bubbles: true })));
  assert.equal(document.activeElement?.classList.contains('packages-section-toggle'), true, 'Home reaches the heading');
  await act(async () => document.activeElement.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true })));
  assert.equal(document.activeElement?.closest('[data-package]')?.dataset.package, 'package-999', 'End reaches the last package');
  // Search finds one package among them all.
  const field = one('.packages-search input');
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, 'package-2999');
    field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  assert.deepEqual(
    all('[data-package]').map((each) => each.dataset.package),
    ['package-2999'],
  );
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

test('Turn on asks once for both checks, allows both and runs them, so the card goes straight to results', async (context) => {
  localStorage.clear();
  let current = state();
  await mount(context, current, undefined, {
    read: () => Promise.resolve({ ok: true, value: current }),
    consent: (request) => {
      current = state({}, { ...current.online, [request.check]: 'allowed' });
      return Promise.resolve({ ok: true, value: current });
    },
    check: () => {
      current = state({}, { ...current.online, securityCheckedAt: Date.now(), updatesCheckedAt: Date.now() });
      return Promise.resolve({ ok: true, value: current });
    },
  });
  await click(card('setup').querySelector('[data-action=turn-on]'));
  await settle();
  const notice = one('[data-consent="security updates"]');
  assert.ok(notice);
  await click([...notice.closest('dialog, .modal').querySelectorAll('button')].find((button) => button.textContent === 'Allow'));
  await settle();
  await settle();
  assert.equal(current.online.security, 'allowed');
  assert.equal(current.online.updates, 'allowed', 'Turn on allows the update check too');
  assert.ok(current.online.securityCheckedAt !== undefined, 'and runs both at once');
  assert.equal(card('setup'), undefined, 'the card goes straight to results: no second Check now');
  assert.equal(keep().dataset.keep, 'all-current');
});

// An opened package: its files with icons and short names, its parts, its facts, as the owner's screenshots asked.
function gsapState(fileCount) {
  const at = (path, ...lines) => ({ path, spots: lines.map((line) => ({ line, column: 19 })) });
  const useFiles = [
    at('src/components/global/Motion.astro', 13, 40, 52),
    at('src/components/content/Motion.astro', 2),
    at('src/pages/index.astro', 3),
    at('astro.config.mjs'),
    at('src/scripts/scroll.ts', 1),
    at('src/styles/motion.css', 1),
    at('src/layouts/Base.astro', 4),
    ...Array.from({ length: Math.max(0, fileCount - 7) }, (_, index) => at(`src/components/home/Section${index}.astro`, 5)),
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
          {
            name: 'gsap',
            kind: 'binding',
            files: [at('src/components/global/Motion.astro', 2), at('src/components/content/Motion.astro', 2)],
            filesMore: 0,
            missing: false,
          },
          { name: 'SplitText', kind: 'subpath', files: [at('src/components/global/Motion.astro', 3, 5)], filesMore: 0, missing: false },
          { name: 'MorphSVGPlugin', kind: 'subpath', files: [at('src/components/global/Motion.astro', 4)], filesMore: 0, missing: true },
        ],
      }),
    ],
  });
}

test('where it is used: tabs by kind with counts, icons and short names, a scrolling list, a click opens at the place', async (context) => {
  const opened = [];
  await mount(context, gsapState(32), undefined, { openFile: (file, at) => opened.push({ file, at }) });
  await click(one('[data-package=gsap] .packages-row-head'));
  await settle();
  const tabs = () => all('.packages-files-tabs [role=tab]').map((tab) => tab.textContent);
  assert.deepEqual(tabs(), ['Components27', 'Pages1', 'Layouts1', 'Config1', 'Scripts1', 'Other1']);
  assert.equal(one('[data-details-section=used-in] h3').textContent, 'Where it’s used · 32 files');
  const rows = () => all('.packages-files-list .packages-file-row');
  assert.equal(rows().length, 27, 'every component, in a list that scrolls inside the window: no "Show more"');
  assert.equal(one('.packages-files-more'), undefined);
  const byPath = (path) => one(`.packages-file-row[data-file="${path}"]`);
  assert.equal(byPath('src/components/global/Motion.astro').textContent, 'global/Motion3 places');
  assert.equal(byPath('src/components/content/Motion.astro').textContent, 'content/Motionline 2');
  assert.ok(byPath('src/components/global/Motion.astro').querySelector('[data-central-icon=cube]'), 'a component wears the cube');
  assert.equal(byPath('src/components/content/Motion.astro').getAttribute('aria-label'), 'Open src/components/content/Motion.astro at line 2');
  // Filter narrows every tab at once.
  await typeInto(one('.packages-files-filter input'), 'section1');
  assert.ok(rows().every((each) => each.dataset.file.toLowerCase().includes('section1')));
  await typeInto(one('.packages-files-filter input'), '');
  await click(all('.packages-files-tabs [role=tab]').find((tab) => tab.textContent.startsWith('Layouts')));
  assert.ok(byPath('src/layouts/Base.astro').querySelector('[data-central-icon=layout]'), 'a layout wears the layout icon');
  await click(all('.packages-files-tabs [role=tab]').find((tab) => tab.textContent.startsWith('Pages')));
  assert.ok(byPath('src/pages/index.astro').querySelector('[data-central-icon=file]'), 'a page wears the page icon');
  await click(all('.packages-files-tabs [role=tab]').find((tab) => tab.textContent.startsWith('Scripts')));
  assert.ok(byPath('src/scripts/scroll.ts').querySelector('[data-file-type]'), 'code wears the Files panel icon');
  await click(all('.packages-files-tabs [role=tab]').find((tab) => tab.textContent.startsWith('Components')));
  await click(byPath('src/components/global/Motion.astro'));
  await settle();
  assert.equal(dialog(), undefined, 'the window left so the code window is not under it');
  assert.deepEqual(opened, [
    {
      file: 'src/components/global/Motion.astro',
      at: {
        line: 13,
        column: 19,
        spots: [
          { line: 13, column: 19 },
          { line: 40, column: 19 },
          { line: 52, column: 19 },
        ],
      },
    },
  ]);
});

test('where it is used: a file with no place opens at its top; more than the host listed is said', async (context) => {
  const opened = [];
  await mount(context, gsapState(45), undefined, { openFile: (file, at) => opened.push({ file, at }) });
  await click(one('[data-package=gsap] .packages-row-head'));
  await settle();
  assert.equal(one('[data-files] > .packages-more').textContent, 'and 5 more files');
  await click(all('.packages-files-tabs [role=tab]').find((tab) => tab.textContent.startsWith('Config')));
  await click(one('.packages-file-row[data-file="astro.config.mjs"]'));
  await settle();
  assert.deepEqual(opened, [{ file: 'astro.config.mjs', at: undefined }]);
});

test('the details window: the full path is the tooltip; parts, facts and chips', async (context) => {
  const opened = [];
  await mount(context, gsapState(3), undefined, { openFile: (file, at) => opened.push({ file, at }) });
  await click(one('[data-package=gsap] .packages-row-head'));
  await settle();
  assert.deepEqual(
    all('.packages-files-tabs [role=tab]').map((tab) => tab.textContent),
    ['Components2', 'Pages1'],
    'only the kinds with files',
  );
  assert.equal(one('.packages-files-filter'), undefined, 'a short list has no filter');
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
  await settle();
  assert.deepEqual(opened, [
    {
      file: 'src/components/global/Motion.astro',
      at: {
        line: 3,
        column: 19,
        spots: [
          { line: 3, column: 19 },
          { line: 5, column: 19 },
        ],
      },
    },
  ]);
  await click(one('[data-package=gsap] .packages-row-head'));
  await settle();
  assert.equal(one('[data-fact=version]').textContent, 'Version3.12.5→3.13.0', 'installed → newest');
  assert.equal(one('[data-chip=major]'), undefined, 'a small update has no Major chip');
  assert.equal(one('[data-needed]').textContent, 'The site');
  assert.equal(one('[data-fact=used-by] .packages-fact-helper'), undefined, 'used in code: no helper');
  assert.equal(one('.packages-details-purpose').textContent.startsWith('GSAP is a framework-agnostic'), true, 'the purpose is the lead line');
});

test('parts you use: a long list gets a filter that narrows it', async (context) => {
  const parts = Array.from({ length: 12 }, (_, index) => ({
    name: `Plugin${index}`,
    kind: 'plugin',
    files: [{ path: 'src/scripts/a.ts', spots: [{ line: index + 1, column: 1 }] }],
    filesMore: 0,
    missing: false,
  }));
  await mount(context, state({ packages: [row('gsap', { parts, useFiles: [{ path: 'src/scripts/a.ts', spots: [] }] })] }));
  await click(one('[data-package=gsap] .packages-row-head'));
  await settle();
  assert.equal(all('[data-part]').length, 12);
  await typeInto(one('[data-parts] .packages-files-filter input'), 'plugin1');
  assert.deepEqual(
    all('[data-part]').map((each) => each.dataset.part),
    ['Plugin1', 'Plugin10', 'Plugin11'],
  );
  await typeInto(one('[data-parts] .packages-files-filter input'), 'nothing');
  assert.equal(one('[data-parts] .packages-empty')?.textContent, 'Nothing matches');
});
