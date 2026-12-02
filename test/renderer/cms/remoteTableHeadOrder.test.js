// Goal: in an editable remote collection's header the Select button comes first and the list/table view toggle
// follows it, in the DOM and so in the tab order. The row is a flex row with logical spacing, so a right-to-left
// language moves both to the other side together and the toggle stays on the end side.
// Method: TableHead is bundled with esbuild and mounted in jsdom; the order of the Select button and the toggle
// group is read from the document, and Select must come earlier in the tab order than the toggle's buttons.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/remote-table-head-order.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: { contents: "export { TableHead } from './src/features/cms/RemoteCmsView';", resolveDir: repoPath('.'), loader: 'ts' },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const dom = new JSDOM('<!doctype html>', { pretendToBeVisual: true, url: 'http://localhost/' });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Element', 'Node', 'localStorage']) {
  global[name] = dom.window[name];
}
global.IS_REACT_ACT_ENVIRONMENT = true;
window.avb = {};
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { TableHead } = require(output);

test('the view toggle follows the Select button, and Select is first in the tab order', async () => {
  const container = document.body.appendChild(document.createElement('div'));
  const root = createRoot(container);
  const noop = () => undefined;
  await act(async () =>
    root.render(
      React.createElement(TableHead, {
        title: 'Posts',
        query: '',
        onQuery: noop,
        chosen: undefined,
        onChoose: noop,
        onDelete: noop,
        onCreate: noop,
        onClose: noop,
        access: { kind: 'edit' },
      }),
    ),
  );
  const toggle = container.querySelector('.cms-items-view-toggle');
  assert.ok(toggle !== null, 'the toggle is shown');
  const select = [...container.querySelectorAll('button')].find((button) => button.textContent.includes('Select'));
  assert.ok(select !== undefined, 'the Select button is shown');
  assert.ok(select.compareDocumentPosition(toggle) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'the toggle comes after Select');
  const tabbable = [...container.querySelectorAll('button, input')];
  assert.ok(tabbable.indexOf(select) < tabbable.indexOf(toggle.querySelector('button')), 'Select is earlier in the tab order');
  await act(async () => root.unmount());
});
