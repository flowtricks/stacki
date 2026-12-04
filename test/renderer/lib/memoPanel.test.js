// Goal: src/lib/memoPanel.tsx renders a panel when its data changes and never just because its parent rendered, and
// the panel never acts through an old function: every function it holds, at the top level or inside a context object,
// calls the one the latest render gave. Its comparison is bounded and treats non-plain values by identity.
// Method: the module built with React external and rendered in jsdom. A counting panel is given data that changes,
// data rebuilt with the same contents, and fresh closures; the renders are counted, and the panel's held handlers are
// called after the parent moved on, to see which closure answers. The comparison is checked on its own for the
// negative space: a function going absent, a different value deep down, a Map rebuilt with the same entries, a value
// past the depth bound.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

// Built beside the repository's node_modules, so the bundle's React is the one this test renders with.
function load() {
  const directory = repoPath('node_modules/.stacki-test/memo-panel');
  fs.mkdirSync(directory, { recursive: true });
  const output = path.join(directory, 'memoPanel.cjs');
  esbuild.buildSync({
    entryPoints: [repoPath('src/lib/memoPanel.tsx')],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
  });
  return require(output);
}

const { memoPanel, samePanelData, MEMO_PANEL_LIMITS } = load();

test('the comparison: equal data, alike functions; anything else is a change', () => {
  const noop = () => undefined;
  assert.equal(samePanelData({ a: 1, list: ['x'], on: noop }, { a: 1, list: ['x'], on: () => 1 }, 0), true, 'rebuilt data and fresh closures are the same');
  assert.equal(samePanelData({ on: noop }, { on: undefined }, 0), false, 'a function going absent is a change');
  assert.equal(samePanelData({ on: noop }, {}, 0), false, 'a key going away is a change');
  assert.equal(samePanelData({ a: { b: { c: 1 } } }, { a: { b: { c: 2 } } }, 0), false, 'a different value deep down is a change');
  assert.equal(samePanelData({ ids: new Set(['a']) }, { ids: new Set(['a']) }, 0), false, 'a Set is compared by identity');
  assert.equal(samePanelData({ when: new Map() }, { when: new Map() }, 0), false, 'a Map is compared by identity');
  const deep = (leaf) => ({ a: { b: { c: { d: leaf } } } });
  assert.equal(samePanelData(deep(['x']), deep(['x']), 0), false, 'past the depth bound, values are compared by identity');
  assert.equal(MEMO_PANEL_LIMITS.equalDepthMax, 3, 'the bound the case above is built against');
  const long = Array.from({ length: MEMO_PANEL_LIMITS.entriesMax + 1 }, (_value, index) => index);
  assert.equal(samePanelData([...long], [...long], 0), false, 'an array past the entry bound is compared by identity');
  assert.throws(() => samePanelData(1, 2, MEMO_PANEL_LIMITS.equalDepthMax + 1), /Assertion failed: samePanelData/, 'a depth past the bound is a bug');
});

test('a panel renders on new data only, and always acts through the latest functions', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const renders = [];
  const IDS = ['a', 'b'];
  const Counted = memoPanel(function Counted(props) {
    renders.push(props);
    return undefined;
  }, 'Counted');
  const root = createRoot(document.getElementById('root'));
  const render = (selection, title) =>
    React.act(() => {
      root.render(
        React.createElement(Counted, {
          title,
          context: { name: 'scope', ask: () => `context of ${selection}` },
          onPick: () => `picked for ${selection}`,
          ids: IDS,
        }),
      );
    });
  await render('first', 'Hello');
  assert.equal(renders.length, 1, 'the first render');
  await render('second', 'Hello');
  assert.equal(renders.length, 1, 'same data, fresh closures and a rebuilt context: no render');
  const held = renders[0];
  assert.equal(held.onPick(), 'picked for second', 'a held handler calls the latest render’s');
  assert.equal(held.context.ask(), 'context of second', 'so does a function inside a context object');
  await render('third', 'Changed');
  assert.equal(renders.length, 2, 'new data renders');
  assert.equal(renders[1].onPick, held.onPick, 'a handler keeps its identity across renders');
  assert.equal(renders[1].ids, IDS, 'data without functions passes through as it was given');
  assert.equal(held.onPick(), 'picked for third', 'and still reaches the latest');
  await React.act(() => root.unmount());
});
