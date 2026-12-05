// Goal: the editor names exactly the nodes whose own words select them on the
// canvas (src/features/preview/wordHolders.ts): every Fragment, written as a
// component or an element, and every loop, at any depth, in the frame's paths.
// Method: literal trees in, paths out. Negative space: elements, components,
// conditions, text and a component merely called like a Fragment's neighbours are
// left out, an empty tree names nothing, and a component file's paths carry its
// namespace.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule');
const { wordHolderPaths } = loadRenderer('src/features/preview/wordHolders.ts');

const node = (id, kind, extra = {}) => ({ id, kind, ...extra });

const TREE = [
  node('a', 'element', {
    name: 'div',
    children: [
      node('b', 'component', { name: 'Paragraph', children: [node('c', 'component', { name: 'Fragment', children: [] })] }),
      node('d', 'map', {
        head: 'items.map((item) => (',
        children: [node('e', 'element', { name: 'Fragment', children: [node('f', 'text', { value: 'x' })] })],
      }),
      node('g', 'cond', { test: 'show', children: [node('h', 'branch', { children: [node('i', 'element', { name: 'p', children: [] })] })] }),
      node('j', 'text', { value: 'Words' }),
      node('k', 'component', { name: 'FragmentList', children: [] }),
    ],
  }),
];

test('every Fragment and loop, at any depth, in document order', () => {
  assert.deepEqual(wordHolderPaths(TREE, ''), ['0.0.0', '0.1', '0.1.0']);
});

test('a component file names its holders in its own namespace', () => {
  assert.deepEqual(wordHolderPaths(TREE, 'src/components/Card.astro|'), [
    'src/components/Card.astro|0.0.0',
    'src/components/Card.astro|0.1',
    'src/components/Card.astro|0.1.0',
  ]);
});

test('nothing to name names nothing', () => {
  assert.deepEqual(wordHolderPaths(undefined, ''), []);
  assert.deepEqual(wordHolderPaths([], ''), []);
  assert.deepEqual(wordHolderPaths([node('a', 'element', { name: 'p', children: [node('b', 'text', { value: 'x' })] })], ''), []);
});
