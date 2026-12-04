// Goal: a robots.txt rule's path is chosen from the site's pages and folders, and anything else opens as Custom with
// its text, so an existing file round-trips: a rule whose path is a listed page or folder (or the whole site) shows
// that choice, and every other pattern (a wildcard, a query string, a path no page has) shows as Custom, never lost.
// Picking a page, a folder or Custom from the menu writes the right path, and Custom never writes on its own.
// Method: the picker (RulePathPicker.tsx) is bundled with esbuild and mounted in jsdom with the real Dropdown. The
// pure reading (rulePathShown) is called on known paths; the drawn picker is driven by clicks on its menu, and the
// paths it hands back are recorded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/rule-path-picker');
fs.mkdirSync(directory, { recursive: true });
const output = `${directory}/bundle.cjs`;
const entry = `${directory}/entry.js`;
fs.writeFileSync(
  entry,
  [
    `export { RulePathPicker, rulePathShown, CUSTOM_PATH } from ${JSON.stringify(repoPath('src/features/robots/RulePathPicker.tsx'))};`,
    `export { SitePathPicker, sitePathChoices } from ${JSON.stringify(repoPath('src/ui/SitePathPicker.tsx'))};`,
  ].join('\n'),
);
buildSync({
  entryPoints: [entry],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  loader: { '.css': 'empty', '.svg': 'text' },
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
require('../../helpers/popupDom').installPopupDOM(dom.window);
global.window = dom.window;
global.document = dom.window.document;
global.navigator = dom.window.navigator;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'KeyboardEvent', 'getComputedStyle']) {
  global[name] = typeof dom.window[name] === 'function' && name === 'getComputedStyle' ? dom.window.getComputedStyle.bind(dom.window) : dom.window[name];
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const { RulePathPicker, rulePathShown, CUSTOM_PATH, SitePathPicker, sitePathChoices } = require(output);

const CHOICES = [
  { path: '/blog/', folder: true },
  { path: '/blog/first-post', folder: false },
  { path: '/about', folder: false },
];

test('an existing rule shows its page, folder or the whole site; any other pattern opens as Custom with its text', () => {
  assert.deepEqual(rulePathShown('/about', CHOICES), { kind: 'choice', path: '/about' });
  assert.deepEqual(rulePathShown('/blog/', CHOICES), { kind: 'choice', path: '/blog/' });
  assert.deepEqual(rulePathShown('/', CHOICES), { kind: 'choice', path: '/' });
  assert.deepEqual(rulePathShown('/*.pdf$', CHOICES), { kind: 'custom', text: '/*.pdf$' });
  assert.deepEqual(rulePathShown('/search?q=', CHOICES), { kind: 'custom', text: '/search?q=' });
  assert.deepEqual(rulePathShown('/blog', CHOICES), { kind: 'custom', text: '/blog' }, 'no trailing slash is not the folder');
  assert.ok(!CHOICES.some((choice) => choice.path === CUSTOM_PATH), 'Custom is never a path');
});

function mount(path) {
  const written = [];
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = (current) =>
    act(() => root.render(React.createElement(RulePathPicker, { path: current, choices: CHOICES, disabled: false, onCommit: (next) => written.push(next) })));
  render(path);
  return { host, written, render, unmount: () => act(() => root.unmount()) };
}

function choose(host, label) {
  act(() => host.querySelector('.dd-trigger').click());
  const option = [...document.querySelectorAll('.dd-popup [role="option"]')].find((each) => each.textContent.startsWith(label));
  assert.ok(option !== undefined, `the menu offers ${label}`);
  act(() => option.click());
}

test('picking a page or a folder writes its path; the folder is offered as everything in it', () => {
  const picker = mount('/about');
  assert.equal(picker.host.querySelector('[data-site-path-picker]').getAttribute('data-site-path-picker'), 'choice');
  assert.ok(picker.host.querySelector('input') === null, 'a listed page shows no text field');
  act(() => picker.host.querySelector('.dd-trigger').click());
  const folder = [...document.querySelectorAll('.dd-popup [role="option"]')].find((each) => each.textContent.startsWith('/blog/'));
  assert.ok(folder?.textContent.includes('Folder and everything in it'), 'a folder says it takes everything in it');
  act(() => folder.click());
  choose(picker.host, '/blog/first-post');
  assert.deepEqual(picker.written, ['/blog/', '/blog/first-post']);
  picker.unmount();
});

test('Custom opens a field on the current path and writes nothing until the field commits', () => {
  const picker = mount('/about');
  choose(picker.host, 'Custom');
  const input = picker.host.querySelector('input');
  assert.ok(input !== null, 'Custom opens the field');
  assert.equal(input.value, '/about', 'on the current path, to type over');
  assert.deepEqual(picker.written, [], 'choosing Custom writes nothing');
  picker.unmount();
  const custom = mount('/*.pdf$');
  assert.equal(custom.host.querySelector('[data-site-path-picker]').getAttribute('data-site-path-picker'), 'custom');
  assert.equal(custom.host.querySelector('input').value, '/*.pdf$', 'a pattern no page has opens as Custom with its text');
  custom.unmount();
});

// The redirect dialog's From and To use the same picker over the project's page paths (RedirectDialog.tsx).
test('page paths give their folders as choices too, each once, a dynamic folder left out', () => {
  assert.deepEqual(sitePathChoices(['/', '/about/', '/blog/first-post', '/blog/second', '/shop/[item]']), [
    { path: '/', folder: false },
    { path: '/about/', folder: false },
    { path: '/blog/', folder: true },
    { path: '/blog/first-post', folder: false },
    { path: '/blog/second', folder: false },
    { path: '/shop/', folder: true },
    { path: '/shop/[item]', folder: false },
  ]);
});

test('without Custom, an address no page has shows the placeholder, and a pick hands back the page', () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const chosen = [];
  const words = { label: 'Choose a page', search: 'Search pages', folderAll: 'Folder and everything in it', site: undefined, placeholder: 'Choose a page' };
  act(() =>
    root.render(
      React.createElement(SitePathPicker, {
        path: 'https://elsewhere.test/',
        choices: CHOICES,
        words,
        disabled: false,
        invalid: false,
        custom: undefined,
        onChoose: (path) => chosen.push(path),
      }),
    ),
  );
  assert.ok(host.querySelector('input') === null, 'no field without Custom');
  assert.match(host.querySelector('.dd-trigger').textContent, /Choose a page/);
  choose(host, '/about');
  assert.deepEqual(chosen, ['/about']);
  act(() => root.unmount());
});
