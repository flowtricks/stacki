// Goal: a JavaScript comment beside markup never turns that markup into code. A condition's branch with a comment
// before or after its tags, in the parentheses or outside them, reads as the condition, the comment and the tags;
// a loop's body or a `return` with one reads as the loop and its tags. The comment's bytes survive every save: the
// untouched file, an edit inside the branch, and a page printed again from the model. Where markup is read (a tag's
// children, the canvas's marked copy) the comment is written `{/* */}`, never bare, which would be text on the page.
// Method: parse with the shipping parser, compare each tree's outline, write it back byte for byte, print it with the
// stored sources removed and parse that again, apply real gestures through `buildEditIntent` and the planner, and
// compile the marked page with both Astro compilers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transform } from '@astrojs/compiler';
import { transform as transformModern } from '@astrojs/compiler-rs';
import { buildEditIntent } from '#dist/electron/documents/editRequests.js';
import { parsePage, serializeNodes, serializePage, serializePageMarked } from '#dist/electron/parse/astroParser.js';
import { toFilePath, toIntentId } from '#dist/shared/core/brand.js';
import { encodeUtf8 } from '#dist/shared/core/span.js';
import type { Edit, NodeRef } from '#dist/shared/engine/editRequest.js';
import { toIntent } from '#dist/shared/engine/intent.js';
import { planIntent } from '#dist/shared/engine/planner.js';
import { applySplices } from '#dist/shared/engine/splice.js';
import { parsePageNode, parsePageResult, type PageNode } from '#dist/shared/page/pageNode.js';
import { snapshotOf } from '../../simulator/project.ts';

const PAGE = toFilePath('/project/page.astro');

// The page template this was reported on.
const TEMPLATE = `---
const page = {};
---

{page ? (
  /* The home page keeps the site's name as its tab title, on a dark page. */
  <Layout
    title={home ? undefined : page.title}
    description={page.description}
    theme={home ? "dark" : "inherit"}
  >
    {/* Page sections */}
    {sections?.map((block) => (
      <Block block={block} list={pageContext(visualEditingEnabled, page)} />
    ))}
  </Layout>
) : (
  <HomeFallback />
)}
`;

function nodesOf(text: string): readonly PageNode[] {
  const parsed = parsePageResult(parsePage(text, { locs: true }));
  assert.ok(parsed.editable, 'the page parses');
  return parsed.model.nodes;
}

function childrenOf(node: PageNode): readonly PageNode[] {
  return 'children' in node ? (node.children ?? []) : [];
}

function outline(node: PageNode): string {
  const inside = childrenOf(node).map(outline).join(' ');
  if (node.kind === 'comment') {
    return `#${node.script ?? 'markup'}`;
  }
  if (node.kind === 'cond') {
    return `if(${inside})`;
  }
  if (node.kind === 'branch') {
    return `${node.name}[${inside}]`;
  }
  if (node.kind === 'map') {
    return `loop[${inside}]`;
  }
  if (node.kind === 'element' || node.kind === 'component') {
    return inside === '' ? node.name : `${node.name}[${inside}]`;
  }
  return node.kind === 'text' ? `"${node.value}"` : node.kind;
}

const outlineOf = (text: string): string => nodesOf(text).map(outline).join(' ');

// The page printed from the model alone, as after an edit that no stored source still describes.
function reprinted(text: string): string {
  const parsed = parsePage(text);
  assert.ok(parsed.editable, 'the page parses');
  const pending: unknown[] = [...parsed.model.nodes];
  for (let index = 0; index < pending.length; index++) {
    const node = pending[index];
    assert.ok(typeof node === 'object' && node !== null);
    for (const stored of ['source', 'attrSource', 'headSource']) {
      Reflect.deleteProperty(node, stored);
    }
    const children: unknown = Reflect.get(node, 'children');
    if (Array.isArray(children)) {
      pending.push(...children.map((child: unknown) => child));
    }
  }
  return serializePage(parsed.model);
}

function nodeAt(text: string, at: readonly number[]): PageNode {
  let list = nodesOf(text);
  let node: PageNode | undefined;
  for (const step of at) {
    node = list[step];
    assert.ok(node !== undefined, `a node at ${at.join('/')}`);
    list = childrenOf(node);
  }
  assert.ok(node !== undefined, 'the path names a node');
  return node;
}

function refAt(text: string, at: readonly number[]): NodeRef {
  const node = nodeAt(text, at);
  assert.ok(node.start !== undefined, 'the parse carries a start');
  assert.ok(node.end !== undefined, 'the parse carries an end');
  return { path: at, kind: node.kind, span: { start: node.start, end: node.end } };
}

function planned(text: string, edit: Edit): string | undefined {
  const authored = snapshotOf(PAGE, encodeUtf8(text));
  const draft = buildEditIntent(edit, authored);
  if (!draft.ok) {
    return undefined;
  }
  const intent = toIntent({ id: toIntentId('comments'), file: authored.path, authoredChecksum: authored.checksum, ...draft.value });
  const plan = planIntent({ authored, current: authored }, intent);
  return plan.ok ? Buffer.from(applySplices(authored.bytes, plan.value.splices)).toString('utf8') : undefined;
}

async function compiles(text: string): Promise<void> {
  const parsed = parsePage(text, { locs: true });
  assert.ok(parsed.editable);
  const marked = serializePageMarked(parsed.model);
  for (const source of [text, marked]) {
    const result = await transform(source, { filename: '/Page.astro' });
    assert.deepEqual(
      result.diagnostics.filter((diagnostic) => diagnostic.severity === 1),
      [],
    );
    await transformModern(source, { filename: '/Page.astro' });
  }
}

test('the page template shows its comment, layout, loop and block', async () => {
  assert.equal(outlineOf(TEMPLATE), 'if(then[#block Layout[#markup loop[Block]]] else[HomeFallback])');
  const parsed = parsePage(TEMPLATE);
  assert.ok(parsed.editable);
  assert.equal(serializePage(parsed.model), TEMPLATE);
  assert.equal(outlineOf(reprinted(TEMPLATE)), outlineOf(TEMPLATE));
  assert.match(reprinted(TEMPLATE), /\/\* The home page keeps the site's name as its tab title, on a dark page\. \*\//);
  await compiles(TEMPLATE);
});

const BRANCHES: readonly (readonly [string, string, string])[] = [
  ['block comment before, then side', '{a ? (\n  /* c */\n  <p />\n) : (\n  <i />\n)}\n', 'if(then[#block p] else[i])'],
  ['line comment before, then side', '{a ? (\n  // c\n  <p />\n) : (\n  <i />\n)}\n', 'if(then[#line p] else[i])'],
  ['comments before, else side', '{a ? (\n  <p />\n) : (\n  // c\n  /* d */\n  <i />\n)}\n', 'if(then[p] else[#line #block i])'],
  ['comments after, both sides', '{a ? (\n  <p /> // c\n) : (\n  <i />\n  /* d */\n)}\n', 'if(then[p #line] else[i #block])'],
  ['comments on both ends of two tags', '{a && (\n  // c\n  <p></p>\n  <i />\n  /* d */\n)}\n', 'if(then[#line p i #block])'],
  ['before && markup without parentheses', '{a && /* c */ <p />}\n', 'if(then[#block p])'],
  ['outside the parentheses', '{a && /* c */ (<p />) /* d */}\n', 'if(then[#block p #block])'],
  ['a line comment after the parentheses', '{a && (<p />) // c\n}\n', 'if(then[p #line])'],
  ['before an else-if', '{a ? (\n  <p />\n) : // c\nb ? (\n  <i />\n) : (\n  <b />\n)}\n', 'if(then[p] else[#line if(then[i] else[b])])'],
  ['before a fragment', '{a && (\n  // c\n  <>\n    <p />\n  </>\n)}\n', 'if(then[#line Fragment[p]])'],
  ['before a function', '{a && (\n  // c\n  (() => <p />)()\n)}\n', 'if(then[#line function])'],
];

for (const [name, source, expected] of BRANCHES) {
  test(`branch, ${name}`, async () => {
    assert.equal(outlineOf(source), expected);
    const parsed = parsePage(source);
    assert.ok(parsed.editable);
    assert.equal(serializePage(parsed.model), source, 'untouched, byte for byte');
    const again = reprinted(source);
    assert.equal(outlineOf(again), outlineOf(source), 'printed again, the same tree');
    assert.equal(reprinted(again), again, 'and printing is stable');
    await compiles(source);
    await compiles(again);
  });
}

const CODE_BODIES: readonly (readonly [string, string])[] = [
  ['a comment before the body', '  {x.map((i) => (\n    /* c */\n    <li />\n  ))}\n'],
  ['a line comment after the body', '  {x.map((i) => (\n    <li /> // c\n  ))}\n'],
  ['a comment after a bare body', '  {x.map((i) => <li /> /* c */)}\n'],
  ['comments around a returned tag', '  {x.map((i) => {\n    const a = i;\n    return (\n      // c\n      <li /> /* d */\n    );\n  })}\n'],
];

for (const [name, body] of CODE_BODIES) {
  test(`loop, ${name}: the tag is a row and the comment stays in the loop's code`, async () => {
    const source = `<ul>\n${body}</ul>\n`;
    assert.equal(outlineOf(source), 'ul[loop[li]]', 'the comment is never page text');
    const parsed = parsePage(source);
    assert.ok(parsed.editable);
    assert.equal(serializePage(parsed.model), source);
    await compiles(source);
  });
}

test('comments in a condition a callback returns', async () => {
  const source = '<ul>\n  {x.map((i) => {\n    return i ? (\n      // c\n      <li />\n    ) : null;\n  })}\n</ul>\n';
  assert.equal(outlineOf(source), 'ul[loop[if(then[#line li] else[])]]');
  const parsed = parsePage(source);
  assert.ok(parsed.editable);
  assert.equal(serializePage(parsed.model), source);
  await compiles(source);
});

test('an expression that only begins and ends with comments is not a comment', () => {
  assert.equal(outlineOf('{/* a */ show && <p /> /* b */}\n'), 'if(then[p #block])');
  assert.equal(outlineOf('{/* a */}\n'), '#markup');
});

test('a comment beside a value leaves that side as code, unchanged', () => {
  const source = '{a ? (/* nothing */ null) : <p />}\n';
  assert.equal(outlineOf(source), 'if(then[expr] else[p])');
  const parsed = parsePage(source);
  assert.ok(parsed.editable);
  assert.equal(serializePage(parsed.model), source);
});

test('editing inside the branch leaves the comment where it was', () => {
  const layout = [0, 0, 1];
  assert.equal(outline(nodeAt(TEMPLATE, layout)), 'Layout[#markup loop[Block]]');
  const block = nodeAt(TEMPLATE, [...layout, 1, 0]);
  assert.ok(block.kind === 'component');
  const renamed = planned(TEMPLATE, { tag: 'replace-node', target: refAt(TEMPLATE, [...layout, 1, 0]), node: { ...block, name: 'Card' } });
  assert.equal(renamed, TEMPLATE.replace('<Block block', '<Card block'));
});

test('rewording the comment writes only its words', () => {
  const comment = nodeAt(TEMPLATE, [0, 0, 0]);
  assert.ok(comment.kind === 'comment');
  const written = planned(TEMPLATE, { tag: 'replace-node', target: refAt(TEMPLATE, [0, 0, 0]), node: { ...comment, value: ' Dark home page. ' } });
  assert.equal(written, TEMPLATE.replace(/\/\* The home page[^*]*\*\//, '/* Dark home page. */'));
});

test('a gesture that would leave the comment as page text is not spliced', () => {
  const source = '{a && (\n  // c\n  <p></p>\n)}\n<main></main>\n';
  const added: PageNode = nodeAt('<i></i>\n', [0]);
  assert.equal(
    planned(source, { tag: 'insert-node', target: refAt(source, [0, 0]), placement: 'first-child', content: { tag: 'nodes', nodes: [added] } }),
    undefined,
  );
  assert.equal(planned(source, { tag: 'remove-node', target: refAt(source, [0, 0, 1]) }), undefined, 'nothing would be left in the parentheses');
  assert.equal(planned(source, { tag: 'move-node', target: refAt(source, [0, 0, 1]), destination: refAt(source, [1]), placement: 'last-child' }), undefined);
});

test('a copy that leaves the branch takes its comment as a template comment', () => {
  const source = '{a && (\n  // c\n  <p></p>\n)}\n<main></main>\n';
  const written = planned(source, {
    tag: 'insert-node',
    target: refAt(source, [1]),
    placement: 'last-child',
    content: { tag: 'copy', source: refAt(source, [0, 0, 1]) },
  });
  assert.ok(written !== undefined);
  assert.match(written, /<main>\s*\{\/\* c \*\/\}\s*<p><\/p>\s*<\/main>/);
});

test('printed among markup, the comment is written in braces', () => {
  const comment = nodeAt(TEMPLATE, [0, 0, 0]);
  assert.match(serializeNodes([comment]), /^\{\/\* The home page.*\*\/\}\n$/);
});

test('the contract refuses an unknown comment form', () => {
  assert.throws(() => parsePageNode({ id: 'n1', kind: 'comment', value: ' c ', script: 'html' }));
});
