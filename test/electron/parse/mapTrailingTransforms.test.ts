// Goal: a loop followed by array steps that leave each item as it renders — `.flatMap((node) => [node, " "])`, a
// space after every item, and `.filter(Boolean)` — is a visual loop, not a wall of code. Its markup (a conditional
// with two branches in the Lumos IntroInline component) is selectable and editable, and the steps after the call are
// kept byte for byte on every write. Anything after `.map(…)` the editor does not know leaves the expression exactly
// as it was read before this feature.
// Method: parse the IntroInline template and its variants and check the model; serialize each straight back and
// compare bytes; plan real intents (set-attribute, move-node) and node restatements (a new condition, a new loop
// head) against a snapshot the way main does, apply the splices, and check that only the intended bytes changed and
// the result still parses to the same shape; compile the marked preview with both Astro compilers; and feed the
// negative space (unknown methods, side effects, non-markup returns, a dropped item) through the same parser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transform } from '@astrojs/compiler';
import { transform as transformModern } from '@astrojs/compiler-rs';
import { parsePage, serializePage, serializePageMarked } from '#dist/electron/parse/astroParser.js';
import { parsePageResult, type PageNode } from '#dist/shared/page/pageNode.js';
import { readLoopTail } from '#dist/shared/page/loopTail.js';
import { parseLoopHead } from '#dist/shared/page/loopSource.js';
import { readTemplateCode } from '#dist/shared/page/templateCode.js';
import { toFilePath, toIntentId } from '#dist/shared/core/brand.js';
import { encodeUtf8, decodeUtf8 } from '#dist/shared/core/span.js';
import { toIntent } from '#dist/shared/engine/intent.js';
import { planIntent } from '#dist/shared/engine/planner.js';
import { applySplices } from '#dist/shared/engine/splice.js';
import { buildEditIntent } from '#dist/electron/documents/editRequests.js';
import type { Edit, NodeRef } from '#dist/shared/engine/editRequest.js';
import { snapshotOf } from '../../simulator/project.ts';

const TAIL = '\n        .flatMap((node) => [node, " "])';

const intro = `{render && parts.length > 0 && (
  <Section paddingTop="large" paddingBottom="large">
    <p class:list={["intro-inline_wrap text-style-h2", className]}>
      {tokens
        .map((token, i) =>
          token.kind === "image" ? (
            <span class="intro-inline_image" style={\`--i: \${i}; --n: \${tokens.length}\`}>
              <Image src={token.src} alt={token.alt} widths={[240, 480]} sizes="8rem" />
            </span>
          ) : (
            <span class:list={["intro-inline_word", token.italic && "is-italic"]} style={\`--i: \${i}; --n: \${tokens.length}\`}>
              {token.text}
            </span>
          ),
        )${TAIL}}
    </p>
  </Section>
)}
`;

// Paths in the IntroInline tree: condition › then › Section › p › loop › condition › branch › span.
const LOOP = [0, 0, 0, 0, 0];
const CONDITION = [...LOOP, 0];
const IMAGE_SPAN = [...CONDITION, 0, 0];
const WORD_SPAN = [...CONDITION, 1, 0];
const IMAGE = [...IMAGE_SPAN, 0];

function parsed(source: string) {
  const result = parsePageResult(parsePage(source, { locs: true }));
  assert.ok(result.editable, 'the page parses and the wire parser accepts the model');
  return result.model;
}

// The parser's own model, which carries how each node was written (`source`): what a round trip prints from.
function written(source: string): unknown {
  const result = parsePage(source, { locs: true });
  assert.ok(result.editable, 'the page parses');
  return result.model;
}

function nodeAt(nodes: readonly PageNode[], path: readonly number[]): PageNode {
  let list: readonly PageNode[] = nodes;
  let node: PageNode | undefined;
  for (const step of path) {
    node = list[step];
    assert.ok(node !== undefined, `a node at ${path.join('/')}`);
    list = 'children' in node && Array.isArray(node.children) ? node.children : [];
  }
  assert.ok(node !== undefined, 'the path names a node');
  return node;
}

function refAt(source: string, path: readonly number[]): NodeRef {
  const node = nodeAt(parsed(source).nodes, path);
  assert.ok(node.start !== undefined && node.end !== undefined, 'the parse carries source ranges');
  return { path, kind: node.kind, span: { start: node.start, end: node.end } };
}

// One edit as main writes it: the intent built against the authored snapshot, planned, and its splices applied.
function applied(source: string, edit: Edit): string {
  const snapshot = snapshotOf(toFilePath('/project/src/components/content/IntroInline.astro'), encodeUtf8(source));
  const draft = buildEditIntent(edit, snapshot);
  assert.ok(draft.ok, `the edit builds: ${draft.ok ? '' : draft.error}`);
  const intent = toIntent({
    id: toIntentId('loop-tail-edit'),
    file: snapshot.path,
    authoredChecksum: snapshot.checksum,
    anchor: draft.value.anchor,
    operation: draft.value.operation,
  });
  const plan = planIntent({ authored: snapshot, current: snapshot }, intent);
  assert.ok(plan.ok, `the intent plans: ${plan.ok ? '' : plan.error}`);
  const changed = decodeUtf8(applySplices(snapshot.bytes, plan.value.splices));
  assert.ok(changed.ok);
  return changed.value;
}

function introLoop(source: string) {
  const model = parsed(source);
  const loop = nodeAt(model.nodes, LOOP);
  assert.equal(loop.kind, 'map');
  return { model, loop };
}

test('IntroInline reads as a loop over tokens holding an If/Else of two editable spans', () => {
  const { model, loop } = introLoop(intro);
  assert.ok(loop.kind === 'map');
  assert.equal(loop.tail, TAIL);
  assert.equal(loop.bodyParts, undefined, 'the callback is not shown as code');
  assert.deepEqual(parseLoopHead(loop.head), { source: 'tokens', item: 'token', index: 'i' });
  const condition = nodeAt(model.nodes, CONDITION);
  assert.ok(condition.kind === 'cond');
  assert.equal(condition.op, '?');
  assert.equal(condition.test, 'token.kind === "image"');
  const imageSpan = nodeAt(model.nodes, IMAGE_SPAN);
  const wordSpan = nodeAt(model.nodes, WORD_SPAN);
  const image = nodeAt(model.nodes, IMAGE);
  assert.ok(imageSpan.kind === 'element');
  assert.deepEqual(imageSpan.props?.['class'], { type: 'string', value: 'intro-inline_image' });
  assert.ok(wordSpan.kind === 'element');
  assert.deepEqual(wordSpan.props?.['class:list'], { type: 'expr', value: '["intro-inline_word", token.italic && "is-italic"]' });
  assert.ok(image.kind === 'component');
  assert.equal(image.name, 'Image');
  assert.deepEqual(image.props?.['src'], { type: 'expr', value: 'token.src' });
  assert.deepEqual(image.props?.['alt'], { type: 'expr', value: 'token.alt' });
  // Every node inside the loop is placed on its own bytes.
  assert.ok(intro.slice(imageSpan.start, imageSpan.end).startsWith('<span class="intro-inline_image"'));
  assert.ok(intro.slice(wordSpan.start, wordSpan.end).endsWith('</span>'));
  assert.ok(intro.slice(image.start, image.end).startsWith('<Image src={token.src}'));
  assert.equal(serializePage(written(intro)), intro);
});

test('the shared reader names each step a tail is made of, and refuses anything else', () => {
  assert.deepEqual(readLoopTail(TAIL), [{ kind: 'join', separator: '" "', text: ' ', code: TAIL }]);
  assert.deepEqual(
    readLoopTail(".filter(Boolean)\n  .flatMap(n => [n, ', '])")?.map((step) => step.kind),
    ['filter-boolean', 'join'],
  );
  for (const bad of [
    '',
    '.join(" ")',
    '.flatMap((node) => [other, " "])',
    '.flatMap((node) => [node, sideEffect()])',
    '.flatMap((node) => [node, " "]).reverse()',
    '.filter(isVisible)',
    '.flatMap((node) => [node, "\\u00a0"])',
    '?.flatMap((node) => [node, " "])',
  ]) {
    assert.equal(readLoopTail(bad), undefined, bad);
  }
});

test('a class on one branch writes only that class', () => {
  const changed = applied(intro, {
    tag: 'set-attribute',
    target: refAt(intro, IMAGE_SPAN),
    name: 'class',
    value: { type: 'string', value: 'intro-inline_image is-large' },
  });
  assert.equal(changed, intro.replace('class="intro-inline_image"', 'class="intro-inline_image is-large"'));
  assert.equal(introLoop(changed).loop.tail, TAIL);
});

test('a style and a bound prop inside the branches write only their attribute', () => {
  const styled = applied(intro, {
    tag: 'set-attribute',
    target: refAt(intro, WORD_SPAN),
    name: 'data-word',
    value: { type: 'expr', value: 'token.text' },
  });
  assert.equal(
    styled,
    intro.replace(
      'style={`--i: ${i}; --n: ${tokens.length}`}>\n              {token.text}',
      'style={`--i: ${i}; --n: ${tokens.length}`} data-word={token.text}>\n              {token.text}',
    ),
  );
  const bound = applied(intro, {
    tag: 'set-attribute',
    target: refAt(intro, IMAGE),
    name: 'alt',
    value: { type: 'expr', value: 'token.caption' },
  });
  assert.equal(bound, intro.replace('alt={token.alt}', 'alt={token.caption}'));
  assert.equal(introLoop(bound).loop.tail, TAIL);
});

test('a new condition replaces only the condition', () => {
  const condition = nodeAt(parsed(intro).nodes, CONDITION);
  assert.ok(condition.kind === 'cond');
  const changed = applied(intro, { tag: 'replace-node', target: refAt(intro, CONDITION), node: { ...condition, test: 'token.kind === "picture"' } });
  assert.equal(changed, intro.replace('token.kind === "image"', 'token.kind === "picture"'));
  assert.equal(introLoop(changed).loop.tail, TAIL);
});

test('a new loop head keeps the steps after the call', () => {
  const { loop } = introLoop(intro);
  assert.ok(loop.kind === 'map');
  const changed = applied(intro, { tag: 'replace-node', target: refAt(intro, LOOP), node: { ...loop, head: 'words .map((token, i) => (' } });
  const after = introLoop(changed).loop;
  assert.ok(after.kind === 'map');
  assert.equal(after.tail, TAIL);
  assert.deepEqual(parseLoopHead(after.head), { source: 'words', item: 'token', index: 'i' });
  // Only the list's own text changes: the lines the chain was written on, the callback and the tail stay.
  assert.equal(changed, intro.replace('{tokens\n', '{words\n'));
});

test('children reorder inside a branch without touching the loop around them', () => {
  const source = intro.replace(
    '<Image src={token.src} alt={token.alt} widths={[240, 480]} sizes="8rem" />',
    '<Image src={token.src} alt={token.alt} widths={[240, 480]} sizes="8rem" />\n              <em class="intro-inline_caption">{token.alt}</em>',
  );
  const caption = [...IMAGE_SPAN, 1];
  const changed = applied(source, { tag: 'move-node', target: refAt(source, caption), destination: refAt(source, IMAGE), placement: 'before' });
  assert.equal(
    changed,
    intro.replace(
      '<Image src={token.src} alt={token.alt} widths={[240, 480]} sizes="8rem" />',
      '<em class="intro-inline_caption">{token.alt}</em>\n              <Image src={token.src} alt={token.alt} widths={[240, 480]} sizes="8rem" />',
    ),
  );
  assert.equal(introLoop(changed).loop.tail, TAIL);
});

test('a model edit printed whole keeps the tail and parses back to the same loop', () => {
  const model = parsed(intro);
  // A structural change the source can no longer be kept for: the loop loses its as-written text and a class
  // changes, so the printer writes the loop fresh.
  const json: unknown = JSON.parse(
    JSON.stringify(model, (key: string, value: unknown) => (key === 'source' ? undefined : value)).replace('"intro-inline_image"', '"intro-inline_picture"'),
  );
  const edited = parsePageResult({ editable: true, model: json });
  assert.ok(edited.editable);
  const printed = serializePage(edited.model);
  const again = introLoop(printed).loop;
  assert.ok(again.kind === 'map');
  assert.equal(again.tail?.trim(), TAIL.trim());
  assert.match(printed, /class="intro-inline_picture"/);
});

test('the marked preview keeps the join and compiles with both Astro compilers', async () => {
  const marked = serializePageMarked(parsed(intro));
  assert.match(marked, /intro-inline_image[^>]*data-avb-p/);
  assert.ok(marked.includes(`${TAIL}}`), 'the preview joins the items as the page does');
  const legacy = await transform(marked, { filename: '/IntroInline.astro' });
  assert.deepEqual(
    legacy.diagnostics.filter((diagnostic) => diagnostic.severity === 1),
    [],
  );
  const modern = await transformModern(marked, { filename: '/IntroInline.astro' });
  assert.deepEqual(
    (modern.diagnostics ?? []).filter((diagnostic: { readonly severity: unknown }) => diagnostic.severity === 'error' || diagnostic.severity === 1),
    [],
  );
});

test('variants: concise markup, &&, a block body and stacked steps are loops with a tail', () => {
  const variants: readonly (readonly [string, string, string])[] = [
    ['{items.map((item) => <li>{item}</li>).flatMap((node) => [node, ", "])}\n', 'element', '.flatMap((node) => [node, ", "])'],
    ['{items.map((item) => item.on && <b>{item.name}</b>).filter(Boolean)}\n', 'cond', '.filter(Boolean)'],
    ["{items.map(item => (\n  <li>{item}</li>\n)).filter(Boolean)\n  .flatMap(n => [n, ' '])}\n", 'element', ".filter(Boolean)\n  .flatMap(n => [n, ' '])"],
    [
      '{items.map((item) => {\n  const label = item.name;\n  return (\n    <li>{label}</li>\n  );\n}).flatMap((node) => [node, " "])}\n',
      'element',
      '.flatMap((node) => [node, " "])',
    ],
  ];
  for (const [source, child, tail] of variants) {
    const model = parsed(source);
    const loop = model.nodes[0];
    assert.ok(loop?.kind === 'map', source);
    assert.equal(loop.tail, tail, source);
    assert.equal(loop.children[0]?.kind, child, source);
    assert.equal(serializePage(written(source)), source, source);
  }
  // The block body's declarations are the loop's, not the join's: the Code row and the binding scope read them.
  const block = variants[3]?.[0] ?? '';
  assert.deepEqual(
    readTemplateCode(block.trimEnd(), 'loop')?.names.map((name) => name.name),
    ['label'],
  );
});

test('negative space: anything after the call the editor does not know stays exactly as before', () => {
  const unknown = [
    // Unknown methods and side effects.
    '{items.map((item) => <li>{item}</li>).join(" ")}\n',
    '{items.map((item) => <li>{item}</li>).flatMap((node) => [node, log(node)])}\n',
    '{items.map((item) => <li>{item}</li>).flatMap((node) => [node, " "]).reverse()}\n',
    '{items.map((item) => <li>{item}</li>).filter(isVisible)}\n',
    // A step that drops the item it was given.
    '{items.map((item) => <li>{item}</li>).flatMap((node) => [other, " "])}\n',
    // A loop whose callback returns no markup.
    '{items.map((item) => item.name).flatMap((node) => [node, ", "])}\n',
    // A join with nothing before it.
    '{items.flatMap((node) => [node, " "])}\n',
  ];
  for (const source of unknown) {
    const model = parsed(source);
    const node = model.nodes[0];
    assert.ok(node !== undefined, source);
    assert.equal(node.kind === 'map' ? node.tail : undefined, undefined, source);
    if (node.kind === 'map') {
      assert.ok(node.bodyParts !== undefined || node.children.length === 0, `${source} stays code`);
    }
    assert.equal(serializePage(written(source)), source, source);
  }
});

test('the wire parser refuses a tail the editor does not know', () => {
  const model = parsed(intro);
  const bad: unknown = JSON.parse(JSON.stringify(model).replace(JSON.stringify(TAIL), JSON.stringify('.join(" ")')));
  assert.throws(() => parsePageResult({ editable: true, model: bad }), /tail/);
});
