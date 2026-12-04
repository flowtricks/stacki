// Goal: the data picker opened on a field that takes one kind of value draws
// every row of another kind dimmed, with a tooltip that says in plain words what
// the field takes, and a click on it picks nothing; a row that holds one that
// fits is drawn as a way down and a click opens it. The services example: a
// list field picks `services`, opens `services[0]` to reach its `tags`, and dims
// `title` and the item's words. Without a kind, nothing is dimmed and every row
// picks, as before. The row the field holds now is never dimmed, and Enter in
// the search keeps it.
// Method: the real DataPicker is bundled with esbuild and rendered into jsdom
// with React's act, fed a hand-built tree; rows are found by their path (the
// tooltip's first part), clicked, and the picks recorded.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'Window', 'KeyboardEvent', 'MouseEvent', 'FocusEvent']) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
// Only matching off, as the person can turn it: these checks read the dimmed rows the full tree shows.
global.sessionStorage = { getItem: () => 'off', setItem: () => {} };
dom.window.HTMLElement.prototype.scrollIntoView = () => {};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'data-picker-accepts.bundle.cjs');
buildSync({
  stdin: { contents: "export { default as DataPicker } from './src/features/props/DataPicker.tsx';", resolveDir: ROOT },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
});
const { DataPicker } = require(output);

const leaf = (pathText, key, kind, preview) => ({ path: pathText, key, kind, preview, children: undefined });
const TREE = [
  {
    path: 'services',
    key: 'services',
    kind: 'list',
    preview: '1 item',
    children: [
      {
        path: 'services[0]',
        key: '[0]',
        kind: 'object',
        preview: '',
        children: [leaf('services[0].name', 'name', 'text', '"Design"'), leaf('services[0].tags', 'tags', 'list', '2 items')],
      },
    ],
  },
  leaf('title', 'title', 'text', '"Home"'),
  leaf('count', 'count', 'number', '3'),
];

const rowOf = (pathText) => [...document.querySelectorAll('.dp-row')].find((row) => row.getAttribute('data-tooltip').split(' — ')[0] === pathText);
const click = (element) => act(async () => element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })));
const press = (element, key) => act(async () => element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true })));

async function mount(props) {
  const container = document.createElement('div');
  document.body.replaceChildren(container);
  const root = createRoot(container);
  await act(async () => root.render(React.createElement(DataPicker, { tree: TREE, current: 'services[0].name', footer: false, onPick() {}, ...props })));
  return root;
}

test('a list field dims the words, opens the item to its list, and picks only lists', async () => {
  const picks = [];
  // Opened on the item's list, so the tree is open down to the words beside it.
  const root = await mount({ accepts: 'list', current: 'services[0].tags', onPick: (picked) => picks.push(picked) });
  for (const dimmed of ['title', 'count', 'services[0].name']) {
    const row = rowOf(dimmed);
    assert.equal(row.getAttribute('aria-disabled'), 'true', `${dimmed} is dimmed`);
    assert.ok(row.classList.contains('disabled'));
    assert.equal(row.getAttribute('data-tooltip'), `${dimmed} — This field takes a list`);
    await click(row);
  }
  assert.deepEqual(picks, [], 'a dimmed row picks nothing');
  const item = rowOf('services[0]');
  assert.equal(item.classList.contains('disabled'), false, 'the item is a way down, not dimmed');
  assert.equal(item.classList.contains('path-only'), false, 'and as bright as a choice');
  assert.equal(item.hasAttribute('aria-disabled'), false);
  await click(item);
  assert.equal(rowOf('services[0].tags'), undefined, 'a click on the item closes it rather than picking it');
  assert.deepEqual(picks, []);
  await click(item);
  await click(rowOf('services[0].tags'));
  await click(rowOf('services'));
  assert.deepEqual(picks, ['services[0].tags', 'services']);
  await act(async () => root.unmount());
});

test('the row the field holds now is never dimmed, and Enter keeps it', async () => {
  const picks = [];
  const root = await mount({ accepts: 'list', onPick: (picked) => picks.push(picked) });
  const held = rowOf('services[0].name');
  assert.equal(held.classList.contains('disabled'), false, 'the current words stay pickable in a list field');
  assert.equal(held.getAttribute('aria-selected'), 'true');
  assert.equal(rowOf('title').classList.contains('disabled'), true, 'other words are still dimmed');
  await press(document.querySelector('.dp-search input'), 'Enter');
  assert.deepEqual(picks, ['services[0].name']);
  await act(async () => root.unmount());
});

test('a number field says so on its dimmed rows', async () => {
  const root = await mount({ accepts: 'number' });
  assert.equal(rowOf('title').getAttribute('data-tooltip'), 'title — This field takes a number');
  assert.equal(rowOf('count').hasAttribute('aria-disabled'), false);
  await act(async () => root.unmount());
});

test('without a kind nothing is dimmed and every row picks', async () => {
  const picks = [];
  const root = await mount({ onPick: (picked) => picks.push(picked) });
  assert.equal(document.querySelectorAll('.dp-row.disabled').length, 0);
  assert.equal(document.querySelectorAll('.dp-row.path-only').length, 0);
  await click(rowOf('title'));
  await click(rowOf('services[0]'));
  assert.deepEqual(picks, ['title', 'services[0]']);
  await act(async () => root.unmount());
});
