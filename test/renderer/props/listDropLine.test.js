// Goal: dragging a row of a list field (a Variables list such as `species`, a prop's list, a component's Properties
// list) shows where it would land with the Navigator's own insertion line (DropLine.tsx, `.drop-indicator`), drawn
// once, between rows: above the row the pointer's upper half is on, below it for the lower half, and under the last
// row for the end. The rows themselves never change while the line moves: no border, no box shadow, no class that
// restyles them.
//
// Method: ListField is bundled with esbuild and rendered in jsdom with React. Rows are given a 30px box each, so a
// dragover's clientY picks a half of a row; the test dispatches dragstart and dragover (never a drop) and reads which
// row holds the one `.drop-indicator` and on which edge. The row's class list and inline style are compared before
// and during the drag. The pure `listDropLine` is checked for every gap of a short list, including the bounds it
// asserts. The stylesheets are read as text for any drop rule left on a row (`.is-before`, `.drop-before` and kin).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/list-drop-line');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'list-drop-line.cjs');
buildSync({
  stdin: {
    contents: ["export { default as ListField } from './src/features/props/ListField';", "export { listDropLine } from './src/ui/ListFieldRow';"].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
global.document = dom.window.document;
for (const name of ['Node', 'Element', 'HTMLElement', 'MutationObserver', 'DOMRect', 'KeyboardEvent', 'MouseEvent']) {
  if (dom.window[name] !== undefined) {
    global[name] = dom.window[name];
  }
}
global.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
global.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const modules = require(output);

const ROW_PX = 30;
dom.window.Element.prototype.getBoundingClientRect = function () {
  if (!this.classList.contains('list-field-row')) {
    return { x: 0, y: 0, width: 200, height: 0, top: 0, left: 0, right: 200, bottom: 0 };
  }
  const rows = [...this.parentElement.querySelectorAll('.list-field-row')];
  const top = rows.indexOf(this) * ROW_PX;
  return { x: 0, y: top, width: 200, height: ROW_PX, top, left: 0, right: 200, bottom: top + ROW_PX };
};

const SPECIES = '["Dogs", "Cats", "Rabbits", "Birds", "Hamsters"]';

async function mounted() {
  const host = document.createElement('div');
  document.getElementById('root').appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(React.createElement(ListField, { value: SPECIES, onChange: () => undefined })));
  return { host, root, rows: () => [...host.querySelectorAll('.list-field-row')] };
}
const { ListField } = modules;

function dragEvent(type, clientY) {
  const dataTransfer = { effectAllowed: '', dropEffect: '', setData() {}, getData: () => '' };
  return Object.assign(new dom.window.Event(type, { bubbles: true, cancelable: true }), { dataTransfer, clientY });
}

// Which row (by index) and edge hold the line, and how many lines there are.
function lineOf(rows) {
  const lines = rows.flatMap((row, index) =>
    [...row.querySelectorAll(':scope > .list-field-gap > .drop-indicator')].map((line) => ({
      index,
      edge: line.parentElement.classList.contains('is-before') ? 'before' : 'after',
    })),
  );
  return lines;
}

// A row's look as the stylesheet would see it: its classes, less the dragged row's own fade, and its inline style.
const looks = (rows) =>
  rows.map((row) => ({
    classes: row.className
      .replace(/\bis-dragging\b/, '')
      .trim()
      .split(/\s+/)
      .sort()
      .join(' '),
    style: row.getAttribute('style') ?? '',
  }));

test('the line is drawn before the first row, between rows and after the last, one at a time', async () => {
  const { rows, root } = await mounted();
  const before = looks(rows());
  await act(async () => rows()[1].dispatchEvent(dragEvent('dragstart', 0)));
  const cases = [
    { over: 0, half: 'top', expected: [{ index: 0, edge: 'before' }] },
    { over: 2, half: 'top', expected: [{ index: 2, edge: 'before' }] },
    { over: 2, half: 'bottom', expected: [{ index: 3, edge: 'before' }] },
    { over: 4, half: 'bottom', expected: [{ index: 4, edge: 'after' }] },
  ];
  for (const { over, half, expected } of cases) {
    const clientY = over * ROW_PX + (half === 'top' ? 4 : ROW_PX - 4);
    await act(async () => rows()[over].dispatchEvent(dragEvent('dragover', clientY)));
    assert.deepEqual(lineOf(rows()), expected, `over row ${over}, ${half} half`);
    assert.equal(document.querySelectorAll('.drop-indicator').length, 1, 'One line at a time');
    assert.deepEqual(looks(rows()), before, 'No row changes its classes or style while the line moves');
  }
  await act(async () => rows()[1].dispatchEvent(dragEvent('dragend', 0)));
  assert.deepEqual(lineOf(rows()), [], 'The line goes when the drag ends');
  await act(async () => root.unmount());
});

test('listDropLine names one edge for every gap, and asserts its bounds', () => {
  const count = 3;
  const drawn = [];
  for (let gap = 0; gap <= count; gap++) {
    const edges = [0, 1, 2].map((index) => modules.listDropLine(index, gap, count));
    drawn.push(edges);
    assert.equal(edges.filter((edge) => edge !== undefined).length, 1, `gap ${gap} is drawn exactly once`);
  }
  assert.deepEqual(drawn, [
    ['before', undefined, undefined],
    [undefined, 'before', undefined],
    [undefined, undefined, 'before'],
    [undefined, undefined, 'after'],
  ]);
  assert.equal(modules.listDropLine(0, undefined, count), undefined, 'No drag, no line');
  assert.throws(() => modules.listDropLine(3, 0, count), /listDropLine: the row is one of the list/);
  assert.throws(() => modules.listDropLine(0, 4, count), /listDropLine: the gap is inside the list/);
  assert.throws(() => modules.listDropLine(0, -1, count), /listDropLine: the gap is inside the list/);
});

test('no stylesheet restyles a list row for a drop: the line is the only mark', () => {
  const sheets = ['src/app/styles.css', 'src/features/props/frontmatter/frontmatterManager.css', 'src/features/componentProperties/componentProperties.css'];
  for (const sheet of sheets) {
    const css = fs.readFileSync(repoPath(sheet), 'utf8');
    assert.doesNotMatch(css, /\.(?:list-field|property)-row\.(?:is-before|is-after|drop-before|drop-after)/, `${sheet} draws no drop rule on a row`);
  }
  const styles = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
  assert.match(styles, /\.list-field-gap\s*\{[^}]*position:\s*absolute;[^}]*height:\s*0;/, 'The line sits in a zero-height gap');
  const row = fs.readFileSync(repoPath('src/ui/ListFieldRow.tsx'), 'utf8');
  assert.match(row, /<DropLine \/>/, "The row draws the Navigator's own line");
});
