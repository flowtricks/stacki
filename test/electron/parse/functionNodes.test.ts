// Goal: markup a function in the template returns is the page's own nodes, and the function's code is never written by
// anyone but the person. Each shape the Navigator models (an IIFE, async, `function`, nested, after `cond &&`, a `.then`
// callback, early and multiple returns, a returned loop or ternary, destructured and typed parameters, template
// literals, a `<>` root) parses as one `function` node whose parts are the code verbatim and whose children are the
// markup; an unedited page writes back byte for byte, an edited root writes back with every part as it was (and a
// returned expression on its `return` line, where a line break would end the statement); the canvas copy compiles in
// both Astro compilers. Shapes it cannot model safely stay one expression, untouched: markup in a declaration or a push,
// in a callback that is not called where it stands, in a generator, past the root bound, and plain expressions.
// Method: the shipping parser with offsets; the planner's own intents against a snapshot, comparing the bytes; the wire
// boundary with malformed parts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transform } from '@astrojs/compiler';
import { transform as transformModern } from '@astrojs/compiler-rs';
import { transform as compileJavaScript } from 'esbuild';
import { parsePage, serializePage, serializePageMarked } from '#dist/electron/parse/astroParser.js';
import { parsePageNode, parsePageResult } from '#dist/shared/page/pageNode.js';
import type { ParserNode } from '#dist/electron/parse/astroParserTypes.js';
import { LIMITS } from '#dist/shared/core/limits.js';
import { TEMPLATE_CODE_LIMITS } from '#dist/shared/page/templateCodeTypes.js';
import { toFilePath, toIntentId } from '#dist/shared/core/brand.js';
import { encodeUtf8, decodeUtf8 } from '#dist/shared/core/span.js';
import { toIntent, type Operation } from '#dist/shared/engine/intent.js';
import { planIntent } from '#dist/shared/engine/planner.js';
import { applySplices } from '#dist/shared/engine/splice.js';
import { snapshotOf } from '../../simulator/project.ts';
import { anchorAt } from '../../simulator/oracleIntent.ts';

const FRONT = '---\nconst items = [{ title: "a" }];\nconst show = true;\nconst a = 1;\n---\n';

function modelOf(source: string) {
  const result = parsePage(source, { locs: true });
  assert.ok(result.editable, 'the fixture parses');
  assert.equal(parsePageResult(result).editable, true, 'the wire boundary accepts it');
  return result.model;
}

function all(nodes: readonly ParserNode[], depth = 0): readonly ParserNode[] {
  assert.ok(depth <= LIMITS.treeDepthMax);
  return nodes.flatMap((node) => [node, ...all(node.children ?? [], depth + 1)]);
}

const kinds = (nodes: readonly ParserNode[]) => all(nodes).map((node) => (node.kind === 'element' || node.kind === 'component' ? node.name : node.kind));

// The template expression, and the node kinds the page reads under the `<div>` it stands in.
const SHAPES: readonly (readonly [string, string, readonly string[]])[] = [
  ['an IIFE', '{(() => { const x = 1; return (<p>{x}</p>); })()}', ['function', 'p', 'expr']],
  ['an async IIFE', '{(async () => { const d = await Promise.resolve(items); return <h2>{d.length}</h2>; })()}', ['function', 'h2', 'expr']],
  ['a function expression', '{(function () { const x = 2; return <p>{x}</p>; })()}', ['function', 'p', 'expr']],
  ['after a condition', '{show && (() => { const x = 1; return <p>{x}</p>; })()}', ['cond', 'branch', 'function', 'p', 'expr']],
  ['a .then callback', '{await Promise.resolve(items).then((list) => { const n = list.length; return <p>{n}</p>; })}', ['function', 'p', 'expr']],
  [
    'an early return and a later one',
    '{(() => {\n    if (!a) return <p>none</p>;\n    const y = a + 1;\n    return (\n      <section class="y">{y}</section>\n    );\n  })()}',
    ['function', 'p', 'text', 'section', 'expr'],
  ],
  ['a returned ternary', '{(() => { const k = a; return k ? <b>yes</b> : <i>no</i>; })()}', ['function', 'cond', 'branch', 'b', 'text', 'branch', 'i', 'text']],
  ['a returned loop', '{(() => { const top = items.slice(0, 1); return top.map((item) => <li>{item.title}</li>); })()}', ['function', 'map', 'li', 'expr']],
  [
    'a loop in an IIFE in a condition',
    '{show && (() => { const xs = items; return <ul>{xs.map((x) => <li>{x.title}</li>)}</ul>; })()}',
    ['cond', 'branch', 'function', 'ul', 'map', 'li', 'expr'],
  ],
  ['nested IIFEs', '{(() => { const n = 1; return (() => { const m = n + 1; return <i>{m}</i>; })(); })()}', ['function', 'function', 'i', 'expr']],
  ['destructured parameters', '{(({ title }, [first]) => { const t = title + first; return <h3>{t}</h3>; })(items[0], [1])}', ['function', 'h3', 'expr']],
  [
    'TypeScript syntax',
    '{((item: { title: string }): unknown => { const t: string = item.title as string; return <h4>{t}</h4>; })(items[0])}',
    ['function', 'h4', 'expr'],
  ],
  ['template literals', '{(() => { const s = `a ${a} }`; return <p class={`x-${s}`}>{`${s}!`}</p>; })()}', ['function', 'p', 'expr']],
  ['a fragment root', '{(() => { const d = items[0]; return <><h5>{d.title}</h5><p>more</p></>; })()}', ['function', 'Fragment', 'h5', 'expr', 'p', 'text']],
  ['a Fragment around a function', '<Fragment>\n    {(() => { const z = 1; return <em>{z}</em>; })()}\n  </Fragment>', ['Fragment', 'function', 'em', 'expr']],
];

for (const [name, expression, expected] of SHAPES) {
  test(`${name}: the markup is nodes, the code is kept, the canvas copy compiles`, async () => {
    const source = `${FRONT}<div>\n  ${expression}\n</div>\n`;
    const model = modelOf(source);
    const div = model.nodes[0];
    assert.equal(div?.kind, 'element');
    assert.deepEqual(kinds(div.children ?? []), expected);
    // Every function's parts are the file's text around its markup, and its markup lies where the file has it.
    for (const node of all(model.nodes)) {
      if (node.kind !== 'function') {
        continue;
      }
      assert.ok(node.start !== undefined && node.end !== undefined);
      const written = source.slice(node.start, node.end);
      assert.ok(node.source === written || node.source === `{${written}}`, 'the source is the file’s, braces aside');
      assert.equal(node.parts.length, node.children.length + 1);
      for (const child of node.children) {
        assert.ok(child.start !== undefined && child.end !== undefined);
        assert.ok(node.start <= child.start && child.end <= node.end, 'a root lies inside its function');
      }
    }
    assert.equal(serializePage(model), source, 'an unedited page writes back byte for byte');
    const marked = serializePageMarked(model, '', undefined, source);
    assert.match(marked, /data-avb-p="0\.0(\.\d+)+"/, 'the returned markup carries its path for the canvas');
    const result = await transform(marked, { filename: '/Function.astro' });
    assert.deepEqual(
      result.diagnostics.filter((diagnostic) => diagnostic.severity === 1),
      [],
    );
    const modern = await transformModern(marked, { filename: '/Function.astro' });
    await compileJavaScript(modern.code, { loader: 'ts' });
  });
}

// Shapes that stay one expression: their markup renders some other number of times, or not where it stands.
const OPAQUE = [
  '{a + 1}',
  '{items[0].title}',
  '{(() => a + 1)()}',
  '{(() => { const x = 1; return "<p>not markup</p>"; })()}',
  '{(() => { const el = <p>held</p>; return <div>{el}</div>; })()}',
  '{(() => { const out = []; for (const item of items) out.push(<li>{item.title}</li>); return out; })()}',
  '{(() => items.some((item) => <p>{item.title}</p>))()}',
  '{(() => { const render = () => <p/>; return render(); })()}',
  '{(function* () { yield <p/>; })()}',
  '{run(() => { return <p/>; })}',
] as const;

test('plain expressions and unmodellable functions stay one expression, written back as they were', () => {
  for (const expression of OPAQUE) {
    const source = `${FRONT}<div>\n  ${expression}\n</div>\n`;
    const model = modelOf(source);
    assert.deepEqual(kinds(model.nodes[0]?.children ?? []), ['expr'], expression);
    assert.equal(serializePage(model), source, expression);
  }
});

test('a function returning more pieces of markup than the bound stays one expression', () => {
  const returns = Array.from({ length: TEMPLATE_CODE_LIMITS.markupRootsMax + 1 }, (_, index) => `if (a === ${index}) return <p>${index}</p>;`).join(' ');
  const model = modelOf(`${FRONT}<div>{(() => { ${returns} return null; })()}</div>\n`);
  assert.equal(model.nodes[0]?.children?.[0]?.kind, 'expr');
  const within = Array.from({ length: TEMPLATE_CODE_LIMITS.markupRootsMax }, (_, index) => `if (a === ${index}) return <p>${index}</p>;`).join(' ');
  const modelled = modelOf(`${FRONT}<div>{(() => { ${within} return null; })()}</div>\n`);
  assert.equal(modelled.nodes[0]?.children?.[0]?.children?.length, TEMPLATE_CODE_LIMITS.markupRootsMax);
});

test('an edited root is printed between the code as it was; a returned expression stays on its return line', async () => {
  const source = `${FRONT}<div>\n  {(() => {\n    if (!a) return <p>none</p>;\n    const k = a;\n    return k ? <b>yes</b> : <i>no</i>;\n  })()}\n</div>\n`;
  const model = modelOf(source);
  const drawing = model.nodes[0]?.children?.[0];
  assert.ok(drawing?.kind === 'function');
  const [early, ternary] = drawing.children;
  assert.ok(early?.kind === 'element' && ternary?.kind === 'cond');
  const edited = structuredClone(model);
  const editedFunction = edited.nodes[0]?.children?.[0];
  assert.ok(editedFunction?.kind === 'function');
  const editedEarly = editedFunction.children[0];
  const yes = editedFunction.children[1]?.children?.[0]?.children?.[0];
  assert.ok(editedEarly?.kind === 'element' && yes?.kind === 'element');
  editedEarly.props = { class: { type: 'string', value: 'empty' } };
  editedEarly.attrOrder = ['class'];
  yes.props = { class: { type: 'string', value: 'on' } };
  yes.attrOrder = ['class'];
  const written = serializePage(edited);
  // The code keeps every character: the early return's line, the declaration, and `return ` before the expression.
  assert.match(written, /\n {4}if \(!a\) return <p class="empty">none<\/p>;\n {4}const k = a;\n {4}return k \? \(/);
  assert.match(written, /<b class="on">yes<\/b>/);
  const reread = modelOf(written);
  assert.equal(reread.nodes[0]?.children?.[0]?.kind, 'function', 'what is written reads back as the same function');
  const modern = await transformModern(written, { filename: '/Edited.astro' });
  await compileJavaScript(modern.code, { loader: 'ts' });
});

function plan(source: string, path: readonly number[], operation: Operation) {
  const snapshot = snapshotOf(toFilePath('/project/Function.astro'), encodeUtf8(source));
  const intent = toIntent({
    id: toIntentId('function-markup'),
    file: snapshot.path,
    authoredChecksum: snapshot.checksum,
    anchor: anchorAt(snapshot, path),
    operation,
  });
  const planned = planIntent({ authored: snapshot, current: snapshot }, intent);
  if (!planned.ok) {
    return undefined;
  }
  const changed = decodeUtf8(applySplices(snapshot.bytes, planned.value.splices));
  assert.ok(changed.ok);
  return changed.value;
}

test('the planner edits returned markup in place and refuses what would leave a return without its markup', () => {
  const source = `${FRONT}<div>\n  {(() => {\n    const label = items[0].title;\n    return (\n      <section class="card"><h2>{label}</h2><span>Read</span></section>\n    );\n  })()}\n</div>\n`;
  modelOf(source);
  // Projection paths: div 0, function 0.0, section 0.0.0, its h2 and span 0.0.0.0 and 0.0.0.1.
  assert.equal(
    plan(source, [0, 0, 0], { tag: 'set-attribute', name: 'class', value: { type: 'string', value: 'card big' } }),
    source.replace('class="card"', 'class="card big"'),
  );
  assert.equal(plan(source, [0, 0, 0, 1], { tag: 'remove-node' }), source.replace('<span>Read</span>', ''));
  assert.equal(
    plan(source, [0, 0, 0, 1], { tag: 'insert-node', placement: 'after', source: '<em>new</em>' }),
    source.replace('<span>Read</span>', '<span>Read</span><em>new</em>'),
  );
  const section = anchorAt(snapshotOf(toFilePath('/project/Function.astro'), encodeUtf8(source)), [0, 0, 0]);
  assert.equal(
    plan(source, [0, 0, 0], { tag: 'wrap-nodes', last: section, open: '<div>', close: '</div>' }),
    source.replace('<section', '<div><section').replace('</section>', '</section></div>'),
    'a wrap keeps the root and the code exactly as written',
  );
  // The root itself is the return's: taking it, or standing a sibling beside it, is refused.
  assert.equal(plan(source, [0, 0, 0], { tag: 'remove-node' }), undefined);
  assert.equal(plan(source, [0, 0, 0], { tag: 'insert-node', placement: 'after', source: '<p>x</p>' }), undefined);
  assert.equal(plan(source, [0, 0], { tag: 'insert-node', placement: 'last-child', source: '<p>x</p>' }), undefined);
});

test('function parts are validated at the page and serialization boundaries', () => {
  const source = `${FRONT}<div>{(() => { const x = 1; return <p>{x}</p>; })()}</div>\n`;
  const node = modelOf(source).nodes[0]?.children?.[0];
  assert.ok(node?.kind === 'function');
  assert.doesNotThrow(() => parsePageNode(node));
  const jsonNull: unknown = JSON.parse('null');
  for (const parts of [jsonNull, {}, ['{only one}'], ['{', 3], ['no brace', '}'], ['{', 'no brace'], ['{', '', '}']]) {
    assert.throws(() => parsePageNode({ ...node, parts }), /Function\.parts/);
    assert.throws(() => serializePage({ ...modelOf(source), nodes: [{ ...node, parts }] }), /Function\.parts/);
  }
});
