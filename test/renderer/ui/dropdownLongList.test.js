// Goal: the shared dropdown shows a list of any length (a site with thousands of pages or components): it draws a
// first batch, never says rows are hidden, searches every option and lets the keys reach the last one.
// Method: Dropdown.tsx is bundled and rendered in JSDOM with 5,000 options and an IntersectionObserver that never
// fires, so only the first batch is drawn unless a search or the highlight asks for more.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { installPopupDOM } = require('../../helpers/popupDom');

const output = repoPath('node_modules/.stacki-test/dropdown-long-list.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: { contents: `export { default as Dropdown } from './src/ui/Dropdown';`, resolveDir: ROOT, loader: 'ts' },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

test('five thousand options: a first batch is drawn, search finds any, and the chosen last one is drawn', async () => {
  const dom = new JSDOM('<!doctype html><div id="field"></div>', { pretendToBeVisual: true });
  installPopupDOM(dom.window);
  for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node']) {
    global[key] = key === 'window' ? dom.window : dom.window[key];
  }
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  dom.window.Element.prototype.scrollIntoView = function scrollIntoView() {};
  const React = require('react');
  const { act } = React;
  const { createRoot } = require('react-dom/client');
  const { Dropdown } = require(output);
  const options = Array.from({ length: 5_000 }, (_, index) => ({ value: `v${index}`, label: `Option ${index}` }));
  const root = createRoot(document.getElementById('field'));
  const render = (value) => act(async () => root.render(React.createElement(Dropdown, { value, options, searchable: true, onChange: () => {} })));
  const rows = () => [...document.querySelectorAll('.dd-option-label')].map((row) => row.textContent);
  const press = () => act(async () => document.querySelector('.dd-trigger').click());

  await render('v0');
  await press();
  assert.equal(rows().length, 200, 'the first batch');
  const search = document.querySelector('.dd-search');
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(search, 'Option 4999');
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  assert.deepEqual(rows(), ['Option 4999'], 'search runs over every option');
  await press();

  await render('v4999');
  await press();
  assert.equal(rows().at(-1), 'Option 4999', 'the chosen row is drawn however far down it is');
  await act(async () => root.unmount());
});
