// Goal: the stand-in a palette pick draws on the canvas is built from what the writer emits, goes
// where the page will put the node, and is never drawn for a node or a place the canvas cannot
// predict. Method: a small tree with ids and canvas paths; one table of plans (before, after,
// inside, the root list, a component's scope), then the negative space (script, handlers,
// loops, text neighbours, bounds), the renumbering of every path from the gap on, and the boundary
// parser against each known-bad shape.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  insertedNodeToken,
  planCanvasClone,
  planCanvasWrap,
  renumberedWrapPath,
  parseCanvasInsert,
  planCanvasInsert,
  renumberedInsertPath,
  type CanvasInsertTreeNode,
} from '#dist/shared/page/canvasInsert.js';

const leaf = (id: string, kind = 'element'): CanvasInsertTreeNode => ({ id, kind });
const tree: readonly CanvasInsertTreeNode[] = [
  { id: 'main', kind: 'element', children: [leaf('a'), leaf('note', 'comment'), leaf('b'), leaf('words', 'text')] },
  { id: 'empty', kind: 'element', children: [] },
  { id: 'loop', kind: 'map', children: [leaf('item')] },
  { id: 'card', kind: 'component', children: [] },
];
const PATHS = new Map([
  ['main', '0'],
  ['a', '0.0'],
  ['note', '0.1'],
  ['b', '0.2'],
  ['words', '0.3'],
  ['empty', '1'],
  ['loop', '2'],
  ['item', '2.0'],
  ['card', '3'],
]);
const pathOf = (id: string): string | undefined => PATHS.get(id);
const paragraph = { kind: 'element', name: 'p', props: {}, children: [{ kind: 'text', value: 'Paragraph' }] };

test('a node lands before the next element sibling, or after the previous one past a comment', () => {
  const before = planCanvasInsert(tree, { parentId: 'main', index: 0 }, paragraph, pathOf);
  assert.deepEqual(before?.anchor, { path: [0, 0], placement: 'before' });
  assert.equal(before?.index, 0);
  assert.deepEqual(before?.parent, [0]);
  const between = planCanvasInsert(tree, { parentId: 'main', index: 2 }, paragraph, pathOf);
  assert.deepEqual(between?.anchor, { path: [0, 2], placement: 'before' }, 'the comment is skipped, not stood beside');
  const afterGap = planCanvasInsert(tree, { parentId: 'main', index: 1 }, paragraph, pathOf);
  assert.deepEqual(afterGap?.anchor, { path: [0, 2], placement: 'before' });
  const trailing = planCanvasInsert(tree, { parentId: 'main', index: 3 }, paragraph, pathOf);
  assert.deepEqual(trailing?.anchor, { path: [0, 2], placement: 'after' }, 'text next to the gap is not an anchor; the element before it is');
});

test('the element stand-in carries the template: tag, string attributes and starting words', () => {
  const plan = planCanvasInsert(
    tree,
    { parentId: 'main', index: 0 },
    {
      kind: 'element',
      name: 'a',
      props: { href: { type: 'string', value: '#' }, title: { type: 'expr', value: 'x' } },
      children: [{ kind: 'text', value: 'Link' }],
    },
    pathOf,
  );
  assert.deepEqual(plan?.node, { kind: 'element', tag: 'a', attributes: [['href', '#']], text: 'Link' });
  const image = planCanvasInsert(tree, { parentId: 'main', index: 0 }, { kind: 'element', name: 'img', props: {}, children: undefined }, pathOf);
  assert.deepEqual(image?.node, { kind: 'element', tag: 'img', attributes: [], text: undefined });
});

test('a component is its name, and only a legal name is one', () => {
  const plan = planCanvasInsert(tree, { parentId: 'main', index: 0 }, { kind: 'component', name: 'Section', props: {} }, pathOf);
  assert.deepEqual(plan?.node, { kind: 'component', name: 'Section' });
  assert.equal(planCanvasInsert(tree, { parentId: 'main', index: 0 }, { kind: 'component', name: 'a b', props: {} }, pathOf), undefined);
});

test('an empty element takes its first child inside; an empty component or loop is left to the render', () => {
  const inside = planCanvasInsert(tree, { parentId: 'empty', index: 0 }, paragraph, pathOf);
  assert.deepEqual(inside?.anchor, { path: [1], placement: 'inside' });
  assert.equal(planCanvasInsert(tree, { parentId: 'card', index: 0 }, paragraph, pathOf), undefined);
  assert.equal(planCanvasInsert(tree, { parentId: 'loop', index: 0 }, paragraph, pathOf), undefined);
});

test('the root list stands beside a root sibling, in the scope of that sibling', () => {
  const scoped = new Map([...PATHS].map(([id, path]) => [id, `src/Card.astro|${path}`]));
  const plan = planCanvasInsert(tree, { parentId: undefined, index: 4 }, paragraph, (id) => scoped.get(id));
  assert.equal(plan?.scope, 'src/Card.astro|');
  assert.deepEqual(plan?.anchor, { path: [3], placement: 'after' });
  assert.deepEqual(plan?.parent, []);
});

test('negative space: nothing is drawn for what a stand-in cannot be', () => {
  const place = { parentId: 'main', index: 0 };
  for (const name of ['script', 'style', 'iframe', 'link', 'meta', 'svg', 'body', 'slot', 'Bad', 'a b']) {
    assert.equal(planCanvasInsert(tree, place, { kind: 'element', name, props: {}, children: [] }, pathOf), undefined, name);
  }
  const handler = { kind: 'element', name: 'div', props: { onclick: { type: 'string', value: 'x()' } }, children: [] };
  assert.equal(planCanvasInsert(tree, place, handler, pathOf), undefined, 'a handler never runs on a stand-in');
  const marked = { kind: 'element', name: 'div', props: { 'data-avb-p': { type: 'string', value: '9' } }, children: [] };
  assert.equal(planCanvasInsert(tree, place, marked, pathOf), undefined, 'the frame writes its own marks');
  const nested = { kind: 'element', name: 'div', props: {}, children: [{ kind: 'element', value: undefined }] };
  assert.equal(planCanvasInsert(tree, place, nested, pathOf), undefined, 'children beyond the starting words are the render’s');
  assert.equal(planCanvasInsert(tree, { parentId: 'missing', index: 0 }, paragraph, pathOf), undefined);
  assert.equal(planCanvasInsert(tree, place, { kind: 'text', name: undefined }, pathOf), undefined);
  assert.equal(
    planCanvasInsert(tree, place, paragraph, () => undefined),
    undefined,
    'no path, no stand-in',
  );
});

test('paths from the gap on move down one; earlier ones, other parents and other files do not', () => {
  const insert = { scope: '', parent: [0], index: 1 };
  assert.equal(renumberedInsertPath('0.0', insert), '0.0');
  assert.equal(renumberedInsertPath('0.1', insert), '0.2');
  assert.equal(renumberedInsertPath('0.2.4.1', insert), '0.3.4.1');
  assert.equal(renumberedInsertPath('0', insert), '0', 'the parent itself keeps its path');
  assert.equal(renumberedInsertPath('1.1', insert), '1.1');
  assert.equal(renumberedInsertPath('src/Card.astro|0.1', insert), 'src/Card.astro|0.1');
  assert.equal(renumberedInsertPath('not-a-path', insert), 'not-a-path');
  const scoped = { scope: 'src/Card.astro|', parent: [], index: 0 };
  assert.equal(renumberedInsertPath('src/Card.astro|0', scoped), 'src/Card.astro|1');
  assert.equal(insertedNodeToken(insert), '0.1');
  assert.equal(insertedNodeToken(scoped), 'src/Card.astro|0');
});

test('the boundary parser takes a plan and refuses every known-bad shape', () => {
  const plan = planCanvasInsert(tree, { parentId: 'main', index: 0 }, paragraph, pathOf);
  assert.deepEqual(parseCanvasInsert(JSON.parse(JSON.stringify(plan))), plan);
  const bad: unknown[] = [
    undefined,
    [],
    {},
    { ...plan, scope: 'no-bar' },
    { ...plan, index: -1 },
    { ...plan, index: 1.5 },
    { ...plan, parent: [-1] },
    { ...plan, parent: 'x' },
    { ...plan, anchor: { path: [], placement: 'before' } },
    { ...plan, anchor: { path: [0], placement: 'under' } },
    { ...plan, node: { kind: 'element', tag: 'script', attributes: [], text: undefined } },
    { ...plan, node: { kind: 'element', tag: 'p', attributes: [['onclick', 'x']], text: undefined } },
    { ...plan, node: { kind: 'element', tag: 'img', attributes: [], text: 'words' } },
    { ...plan, node: { kind: 'element', tag: 'p', attributes: [['a']], text: undefined } },
    { ...plan, node: { kind: 'component', name: '' } },
    { ...plan, node: { kind: 'other' } },
  ];
  for (const input of bad) {
    assert.equal(parseCanvasInsert(input), undefined, JSON.stringify(input));
  }
});

test('a duplicate plans a copy right after the original, from the original’s own path', () => {
  const plan = planCanvasClone(tree, 'b', pathOf);
  assert.deepEqual(plan, { scope: '', parent: [0], index: 3, anchor: { path: [0, 2], placement: 'after' }, node: { kind: 'clone', from: [0, 2] } });
  assert.equal(planCanvasClone(tree, 'words', pathOf), undefined, 'text renders no element to copy');
  assert.equal(planCanvasClone(tree, 'missing', pathOf), undefined);
  assert.deepEqual(parseCanvasInsert(JSON.parse(JSON.stringify(plan))), plan);
  assert.equal(parseCanvasInsert({ ...plan, node: { kind: 'clone', from: [] } }), undefined);
});

test('a wrap plans a plain wrapper at the node’s place and renumbers everything under the node', () => {
  const plan = planCanvasWrap(tree, 'b', 'div', pathOf);
  assert.ok(plan);
  assert.deepEqual(plan.node, { kind: 'wrap', tag: 'div', from: [0, 2] });
  assert.deepEqual(plan.anchor, { path: [0, 2], placement: 'before' });
  assert.equal(planCanvasWrap(tree, 'b', 'script', pathOf), undefined);
  assert.equal(planCanvasWrap(tree, 'b', 'img', pathOf), undefined, 'a void tag holds nothing');
  assert.equal(planCanvasWrap(tree, 'words', 'div', pathOf), undefined);
  assert.equal(renumberedWrapPath('0.2', plan), '0.2.0');
  assert.equal(renumberedWrapPath('0.2.1.4', plan), '0.2.0.1.4');
  assert.equal(renumberedWrapPath('0.3', plan), '0.3', 'siblings keep their numbers');
  assert.equal(renumberedWrapPath('0', plan), '0');
  assert.deepEqual(parseCanvasInsert(JSON.parse(JSON.stringify(plan))), plan);
});

// A component the page already holds, written the same way, is copied from what the server rendered.
const instance = (id: string, text: string, indented = false): CanvasInsertTreeNode => ({
  id,
  kind: 'component',
  name: 'RichText',
  props: { variant: { type: 'string', value: 'main' }, class: { type: 'string', value: 'x' } },
  children: [
    { id: `${id}-p`, kind: 'element', name: 'p', props: {}, children: [{ kind: 'text', value: indented ? `\n    ${text}\n  ` : text }] },
    ...(indented ? [{ kind: 'comment', value: ' note ' }] : []),
  ],
});
const picked = {
  kind: 'component',
  name: 'RichText',
  props: { class: { type: 'string', value: 'x' }, variant: { type: 'string', value: 'main' } },
  children: [{ kind: 'element', name: 'p', props: {}, children: [{ kind: 'text', value: 'Hello' }] }],
};
const twinPaths = new Map([
  ['main', '0'],
  ['other', '0.0'],
  ['looped', '0.1.0'],
  ['twin', '0.2'],
]);
const planIn = (roots: readonly CanvasInsertTreeNode[], source: typeof picked, paths = twinPaths) =>
  planCanvasInsert(roots, { parentId: 'main', index: 0 }, source, (id) => paths.get(id));
const holding = (...children: CanvasInsertTreeNode[]): readonly CanvasInsertTreeNode[] => [{ id: 'main', kind: 'element', children }];

test('a component written like one on the page is copied from it, whatever the indentation, comments and attribute order', () => {
  const plan = planIn(holding(instance('other', 'Other'), leaf('x'), instance('twin', 'Hello', true)), picked);
  assert.deepEqual(plan?.node, { kind: 'clone', from: [0, 2], twinOf: 'RichText' });
  assert.deepEqual(parseCanvasInsert(structuredClone(plan)), plan, 'it crosses into the frame as it is');
});

test('anything written differently is no twin: other words, props or children, a loop, another file, a script', () => {
  const alone = { kind: 'component', name: 'RichText' };
  const roots = holding(instance('other', 'Other'), instance('twin', 'Hello'));
  assert.deepEqual(planIn(holding(instance('other', 'Other')), picked)?.node, alone, 'other words');
  assert.deepEqual(planIn(roots, { ...picked, props: { ...picked.props, class: { type: 'expr', value: 'x' } } })?.node, alone, 'a prop of another type');
  assert.deepEqual(planIn(roots, { ...picked, children: [] })?.node, alone, 'no children');
  const looped = holding(leaf('other'), { id: 'loop', kind: 'map', children: [instance('looped', 'Hello')] });
  assert.deepEqual(planIn(looped, picked)?.node, alone, 'a loop reads its own item');
  const elsewhere = new Map([...twinPaths, ['twin', 'src/Card.astro|0.2']]);
  assert.deepEqual(planIn(roots, picked, elsewhere)?.node, alone, 'another file');
  const scripted = { ...picked, children: [{ kind: 'raw', name: 'script', props: {}, children: [] }] };
  assert.deepEqual(planIn(roots, scripted)?.node, alone, 'a kind whose source is not all it renders');
  assert.equal(parseCanvasInsert({ ...planIn(roots, picked), node: { kind: 'clone', from: [0], twinOf: 'a b' } }), undefined);
});

// Rule 11: a stand-in is made of whatever the element holds, however much that is.
test('a stand-in keeps long words and many attributes, past every old cap', () => {
  const place = { parentId: 'main', index: 0 };
  const words = 'x'.repeat(5_000);
  const props = Object.fromEntries(
    Array.from({ length: 200 }, (_, at) => [`data-long-attribute-name-${'n'.repeat(80)}-${at}`, { type: 'string', value: 'v'.repeat(3_000) }]),
  );
  const source = { kind: 'element', name: 'p', props, children: [{ kind: 'text', value: words }] };
  const planned = planCanvasInsert(tree, place, source, pathOf);
  assert.ok(planned !== undefined);
  const parsed = parseCanvasInsert(JSON.parse(JSON.stringify(planned)));
  assert.ok(parsed !== undefined);
  assert.equal(parsed.node.kind, 'element');
  if (parsed.node.kind === 'element') {
    assert.equal(parsed.node.text, words);
    assert.equal(parsed.node.attributes.length, 200);
  }
});
