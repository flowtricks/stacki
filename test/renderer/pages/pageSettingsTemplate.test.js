// Goal: the Template section of a CMS template's Page settings says what waits to be applied. Every other setting there is
// written as it is changed; the template's collection and address wait for Apply, so Apply shows only while one of them
// differs from the page's code, writes once, and leaves the keyboard in the dialog when it goes. The template's code is one
// labelled press away, a template changed by hand shows its code instead of fields, and a layout with no props offers the
// one thing to do about it.
// Method: Desktop's own DesktopPageSettings, bundled as the app bundles it and rendered in jsdom with React. A recording
// window.avb stands in for main and answers what the template's code says; the shell is the few fields the dialog reads.
// Every step is awaited through React's act; nothing waits a fixed time.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { act } = React;
const { repoPath, ROOT } = require('../../helpers/sources');

const output = repoPath('node_modules/.stacki-test/page-settings-template.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: { contents: `export { DesktopPageSettings } from './src/app/shell/PageSettingsDesktop';`, resolveDir: ROOT, loader: 'tsx' },
  outfile: output,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty', '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.svg': 'empty', '.png': 'empty' },
  define: { 'import.meta.env': '{}' },
  logLevel: 'silent',
});

const PAGE = { path: '/site/src/pages/blog/[slug].astro', name: 'blog/[slug].astro', route: '/blog/[slug]' };
const CONTENT = { kind: 'content', collection: 'blog', slug: { kind: 'entry-id' }, param: 'slug', api: 'current', code: 'const entries = 1;' };

function fixture(context, firstReading) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true, url: 'http://localhost/' });
  require('../../helpers/popupDom').installPopupDOM(dom.window);
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.localStorage = dom.window.localStorage;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = require('react-dom/client');
  const root = createRoot(document.getElementById('root'));
  context.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
  });
  const written = [];
  const opened = [];
  let reading = firstReading;
  const answers = {
    readPageTemplate: async () => reading,
    contentCollections: async () => ({ collections: ['blog', 'news'].map((name) => ({ name })) }),
    sampleDataSource: async () => ({ ok: false, message: 'none' }),
    retargetPageTemplate: async (payload) => {
      written.push(payload.source.collection);
      reading = { ...reading, collection: payload.source.collection };
      return { ok: true, value: { page: PAGE.name, undo: 'token', summary: { files: 1, links: 0, moves: [], reviews: [] } } };
    },
  };
  dom.window.avb = new Proxy(answers, { get: (target, name) => target[name] ?? (() => () => undefined) });
  const app = {
    project: { path: '/site' },
    scan: { pages: [PAGE], pageFolders: ['blog'], layouts: [{ name: 'BaseLayout', path: '/site/src/layouts/BaseLayout.astro' }], rendering: undefined },
    currentScanPage: PAGE,
    model: {},
    layoutNode: { kind: 'component', id: 'layout', name: 'BaseLayout', props: {}, children: [] },
    currentLayoutName: 'BaseLayout',
    layoutSchema: [],
    onSelectPage() {},
    flushSave: async () => undefined,
    showToast() {},
    pushCommand() {},
    reportFailure() {},
    openCodeWindow: () => opened.push('code'),
    openComponent: async (name) => opened.push(name),
    setLeftTab() {},
  };
  const { DesktopPageSettings } = require(output);
  let closes = 0;
  const show = () => act(async () => root.render(React.createElement(DesktopPageSettings, { app, page: PAGE, close: () => (closes += 1) })));
  const click = (element) => act(async () => element.click());
  const pick = async (label) => {
    await click(document.querySelector('.page-settings-template .dd-trigger[aria-label="Collection"], .page-settings-template .dd-trigger'));
    const option = [...document.querySelectorAll('.dd-option')].find((entry) => entry.querySelector('.dd-option-label')?.textContent === label);
    assert.ok(option, label);
    await click(option);
  };
  return { show, click, pick, written, opened, closes: () => closes };
}
const button = (label) => [...document.querySelectorAll('.page-settings button')].find((element) => element.textContent === label);

test('Apply shows only while the template differs from its code, writes once, and leaves the focus in the dialog', async (context) => {
  const setup = fixture(context, CONTENT);
  await setup.show();
  assert.equal(button('Apply template settings'), undefined, 'nothing changed, nothing to apply');
  await setup.pick('news');
  const apply = button('Apply template settings');
  assert.equal(apply.disabled, false);
  assert.ok(apply.classList.contains('primary'));
  assert.ok(apply.closest('.page-settings-section').textContent.startsWith('Template'), 'it stands in the section it applies');
  assert.ok(apply.closest('[aria-live="polite"]'), 'its arrival is announced');
  assert.deepEqual(setup.written, [], 'a choice alone writes nothing');
  await setup.pick('blog');
  assert.equal(button('Apply template settings'), undefined, 'put back by hand, there is nothing to apply again');
  await setup.pick('news');
  button('Apply template settings').focus();
  await setup.click(button('Apply template settings'));
  assert.deepEqual(setup.written, ['news']);
  assert.equal(button('Apply template settings'), undefined);
  assert.equal(document.activeElement, button('Show the code'), 'the focus moves to its neighbour');
  assert.equal(setup.closes(), 0, 'applying keeps the dialog open');
});

test('the address source is a field like its neighbour, named with its value', async (context) => {
  const setup = fixture(context, CONTENT);
  await setup.show();
  const source = document.querySelector('.page-settings-template [aria-haspopup="dialog"]');
  assert.ok(source.classList.contains('dd-trigger'));
  assert.equal(source.getAttribute('aria-label'), 'Web address from: Entry id');
});

test('the code is a labelled press away and says whether it is open', async (context) => {
  const setup = fixture(context, CONTENT);
  await setup.show();
  const toggle = button('Show the code');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(document.querySelectorAll('.page-settings-template-code').length, 0);
  await setup.click(toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.match(document.querySelector('.page-settings-template-code').textContent, /const entries = 1;/);
  await setup.click(toggle);
  assert.equal(document.querySelectorAll('.page-settings-template-code').length, 0);
});

test('a template changed by hand shows its code and Edit code, and offers nothing to apply', async (context) => {
  const setup = fixture(context, { kind: 'custom', code: 'const mine = 2;' });
  await setup.show();
  assert.match(document.querySelector('.page-settings-template-code').textContent, /const mine = 2;/);
  assert.equal(document.querySelectorAll('.page-settings-template .dd-trigger').length, 0);
  assert.equal(button('Apply template settings'), undefined);
  await setup.click(button('Edit code'));
  assert.deepEqual(setup.opened, ['code']);
});

test('a layout with no props says so and opens the layout to add one', async (context) => {
  const setup = fixture(context, CONTENT);
  await setup.show();
  assert.match(document.querySelector('.page-settings-layout').textContent, /BaseLayout has no props yet\./);
  await setup.click(button('Add a prop'));
  assert.deepEqual(setup.opened, ['BaseLayout']);
  assert.equal(setup.closes(), 1);
});
