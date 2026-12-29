// Goal: a page nested as deep as a browser renders works end to end, and the
// one depth Stacki refuses is the browser's own (AGENTS.md rule 11). Chromium
// and WebKit stop nesting HTML at 512 open elements, so that is the bound:
// PLATFORM_LIMITS.htmlTreeDepthMax, which LIMITS.treeDepthMax is.
//
// Methodology: build pages whose deepest node sits exactly at the bound (512
// nested elements around a text node), as plain elements and as components,
// and run each through every stage a page crosses: the parser with source
// offsets, the IPC clone and wire parser, the tree invariants, the writer and
// a second parse of what it wrote, the marked preview writer, the source
// projection, the Navigator's structure model and the canvas move parser. The
// same stages run again in a child process with half of a thread's stack, so
// a walk that recurses once per level would show here before it shows in the
// app. Growth is counted, not timed, so a busy machine cannot change it: for a
// page eight times as deep the stages after the parse run about eight times the
// code and take about twelve times the memory, not sixty-four times or more.
// One level deeper fails at each boundary with the platform's number.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const loadRenderer = require('../../helpers/rendererModule');
// Before the code it counts (see countedWork.ts).
const { countWork } = loadRenderer('test/helpers/countedWork.ts');
const { parsePage, serializePage, serializePageMarked } = require('#dist/electron/parse/astroParser.js');
const { assertTreeInvariants, parsePageNode, parsePageResult } = require('#dist/shared/page/pageNode.js');
const { projectPage } = require('#dist/shared/page/sourceProjection.js');
const { parseCanvasMove } = require('#dist/shared/page/canvasMove.js');
const { LIMITS, PLATFORM_LIMITS } = require('#dist/shared/core/limits.js');
const structure = loadRenderer('src/features/structure/structureModel.ts');

const FRONTMATTER = '---\nimport Card from "./Card.astro";\n---\n';
const SHAPES = [
  { label: 'elements', open: '<div class="level">', close: '</div>' },
  { label: 'components', open: '<Card>', close: '</Card>' },
];

// `levels` paired tags around one word: the word sits at depth `levels`.
function nestedSource(shape, levels) {
  return FRONTMATTER + shape.open.repeat(levels) + 'deep' + shape.close.repeat(levels);
}

// The first child at every level, from the root down: the page's one chain.
function chainOf(nodes) {
  const chain = [];
  let node = nodes[0];
  for (let level = 0; node !== undefined && level <= LIMITS.treeDepthMax + 1; level++) {
    chain.push(node);
    node = Array.isArray(node.children) ? node.children[0] : undefined;
  }
  return chain;
}

// Every stage a page crosses, in order. Returns what the assertions read.
function runStages(source) {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  const received = parsePageResult(structuredClone(parsed));
  assertTreeInvariants(parsed.model.nodes);
  const written = serializePage(parsed.model);
  const again = parsePage(written, { locs: true });
  assert.equal(again.editable, true, 'what the writer wrote parses again');
  assert.equal(serializePage(again.model), written, 'writing is stable');
  const marked = serializePageMarked(parsed.model);
  const projection = projectPage(source, received);
  return { parsed, received, written, marked, projection };
}

test('the depth bound is the browser parser ceiling', () => {
  assert.equal(PLATFORM_LIMITS.htmlTreeDepthMax, 512);
  assert.equal(LIMITS.treeDepthMax, PLATFORM_LIMITS.htmlTreeDepthMax);
});

for (const shape of SHAPES) {
  test(`a page of ${LIMITS.treeDepthMax} nested ${shape.label} opens, saves, previews and navigates`, () => {
    const { parsed, received, written, marked, projection } = runStages(nestedSource(shape, LIMITS.treeDepthMax));
    const chain = chainOf(parsed.model.nodes);
    assert.equal(chain.length, LIMITS.treeDepthMax + 1, 'every level is a node, the word included');
    const deepest = chain[chain.length - 1];
    assert.equal(deepest.kind, 'text');
    assert.equal(deepest.value, 'deep');
    assert.equal(chainOf(received.model.nodes).length, chain.length, 'the wire parser keeps every level');
    assert.equal(written.split('deep').length, 2, 'the word is written once');
    assert.match(marked, /avb-s:/, 'the preview writer marks the nodes');
    assert.equal(projection.tag, 'valid');
    assert.equal(projection.nodes.length, chain.length, 'the projection lists every node');
    assert.equal(projection.nodes[projection.nodes.length - 1].path.length, chain.length, 'the deepest path has a step per level');

    const collapsed = structure.collapseMap(parsed.model.nodes, { collapsed: true });
    assert.equal(collapsed.size, LIMITS.treeDepthMax, 'every parent has a row that opens');
    assert.equal(structure.navigatorAncestors(parsed.model.nodes, deepest.id).length, LIMITS.treeDepthMax);
    assert.equal(structure.findVisibleNode(parsed.model.nodes, deepest.id)?.node, deepest);
    assert.equal(structure.findNavigatorNode(parsed.model.nodes, deepest.id), deepest);

    // A node as deep as a tree goes moves on the canvas: its path has a step per level, the root's included.
    const from = Array.from({ length: LIMITS.treeDepthMax + 1 }, () => 0);
    const move = parseCanvasMove({ scope: '', from, count: 1, parent: from.slice(0, -2), index: 0, anchor: { path: from.slice(0, -1), placement: 'before' } });
    assert.ok(move, 'a move of the deepest node parses');
    assert.equal(move.from.length, LIMITS.treeDepthMax + 1);
  });
}

// Growth between a page 64 deep and one 512 deep. Linear work reads about 8; work per level on everything under it, 64.
const LEVELS_SMALL = Math.floor(LIMITS.treeDepthMax / 8);
const GROWTH_MAX = 24;

test('the code the stages after the parse run grows with the depth, not its square', () => {
  const afterParse = (levels) => {
    const source = nestedSource(SHAPES[0], levels);
    const parsed = parsePage(source, { locs: true });
    assert.equal(parsed.editable, true);
    return () => {
      const received = parsePageResult(structuredClone(parsed));
      assertTreeInvariants(parsed.model.nodes);
      serializePage(parsed.model);
      serializePageMarked(parsed.model);
      projectPage(source, received);
      structure.collapseMap(parsed.model.nodes, { collapsed: true });
    };
  };
  // Blocks only: a node's id and its indent are as long as it is deep, so the characters of a deep page grow faster.
  const growth = countWork(afterParse(LIMITS.treeDepthMax)).blocks / countWork(afterParse(LEVELS_SMALL)).blocks;
  assert.ok(growth < GROWTH_MAX, `eight times as deep ran ${growth.toFixed(1)} times the code`);
});

test('the memory the stages after the parse take grows with the depth, not its square', () => {
  // The preview writer once read every level's whole text again (markedGlue). Reading joined text makes the engine copy
  // it flat first, inside one step that no count of code sees; the copies take memory, over fifty times as much for this page.
  // A process of its own, with room to finish before anything is collected, so what is in use is all that was taken.
  const script = [
    `const { parsePage, serializePage, serializePageMarked } = require(${JSON.stringify(require.resolve('#dist/electron/parse/astroParser.js'))});`,
    `const { parsePageResult } = require(${JSON.stringify(require.resolve('#dist/shared/page/pageNode.js'))});`,
    `const { projectPage } = require(${JSON.stringify(require.resolve('#dist/shared/page/sourceProjection.js'))});`,
    'const pageOf = (source) => { const parsed = parsePage(source, { locs: true }); return { source, parsed, received: parsePageResult(parsed) }; };',
    `const small = pageOf(${JSON.stringify(nestedSource(SHAPES[0], LEVELS_SMALL))});`,
    `const large = pageOf(${JSON.stringify(nestedSource(SHAPES[0], LIMITS.treeDepthMax))});`,
    'const stages = {',
    '  wire: (page) => parsePageResult(page.parsed),',
    '  write: (page) => serializePage(page.parsed.model),',
    '  preview: (page) => serializePageMarked(page.parsed.model),',
    '  project: (page) => projectPage(page.source, page.received),',
    '};',
    'const taken = (stage, page) => { const before = process.memoryUsage().heapUsed; stage(page); return process.memoryUsage().heapUsed - before; };',
    'const output = {};',
    'for (const [name, stage] of Object.entries(stages)) { stage(small); output[name] = { small: taken(stage, small), large: taken(stage, large) }; }',
    'console.log(JSON.stringify(output));',
  ].join('\n');
  const roomy = ['--min-semi-space-size=256', '--max-semi-space-size=256'];
  const output = JSON.parse(execFileSync(process.execPath, [...roomy, '--eval', script], { encoding: 'utf8' }));
  assert.deepEqual(Object.keys(output), ['wire', 'write', 'preview', 'project']);
  for (const [name, { small, large }] of Object.entries(output)) {
    assert.ok(small > 0, `${name}: nothing was collected while the small page was measured (${small})`);
    assert.ok(large > small, `${name}: nothing was collected while the large page was measured (${large})`);
    assert.ok(large / small < GROWTH_MAX, `${name}: eight times as deep took ${(large / small).toFixed(1)} times the memory`);
  }
});

test('a deep page needs no more than half of a thread stack', () => {
  // Node's default stack is about 984 KB, as is a renderer's. Every stage of
  // Stacki's runs here in 512 KB: the parser, the wire parser, both writers and
  // the projection. The wire value is the platform's to make, so the parent
  // writes it at its full stack and the child reads it from stdin: V8's
  // JSON.stringify recurses in C++ once per level of the value, and on Windows
  // its frames are large enough that it alone ran out of 512 KB (issue #131),
  // while JSON.parse is iterative and needs no stack for depth. What this
  // measures is then Stacki's code alone, on every system. On an arm64 Mac the
  // deepest of Stacki's stages, the marked writer, needs about 448 KB.
  const wire = JSON.stringify(parsePage(nestedSource(SHAPES[0], LIMITS.treeDepthMax), { locs: true }));
  const script = [
    `const { parsePage, serializePage, serializePageMarked } = require(${JSON.stringify(require.resolve('#dist/electron/parse/astroParser.js'))});`,
    `const { parsePageResult } = require(${JSON.stringify(require.resolve('#dist/shared/page/pageNode.js'))});`,
    `const { projectPage } = require(${JSON.stringify(require.resolve('#dist/shared/page/sourceProjection.js'))});`,
    `const source = ${JSON.stringify(nestedSource(SHAPES[0], LIMITS.treeDepthMax))};`,
    'const parsed = parsePage(source, { locs: true });',
    "if (!parsed.editable) { throw new Error('not editable'); }",
    "const received = parsePageResult(JSON.parse(require('node:fs').readFileSync(0, 'utf8')));",
    'serializePage(parsed.model);',
    'serializePageMarked(parsed.model);',
    "if (projectPage(source, received).tag !== 'valid') { throw new Error('not projected'); }",
  ].join('\n');
  // The wire text goes on stdin, not the command line, which Windows caps at 32,767 characters.
  assert.doesNotThrow(() => execFileSync(process.execPath, ['--stack-size=512', '--eval', script], { input: wire, stdio: 'pipe' }));
});

test('one level past the browser ceiling is refused with its number', () => {
  for (const shape of SHAPES) {
    const parsed = parsePage(nestedSource(shape, LIMITS.treeDepthMax + 1), { locs: true });
    assert.equal(parsed.editable, false, `${shape.label}: too deep to render as written`);
    assert.match(parsed.reason, /nesting limit/);
  }
  // Ids are paths, `n0.0.0`: the node at `level` has one step per level above it.
  const idAt = (level) => 'n0' + '.0'.repeat(level);
  let tree = { kind: 'text', id: idAt(LIMITS.treeDepthMax + 1), value: 'deep' };
  for (let level = LIMITS.treeDepthMax; level >= 0; level--) {
    tree = { kind: 'element', id: idAt(level), name: 'div', children: [tree] };
  }
  assert.throws(() => parsePageNode(tree), new RegExp(`exceeds depth ${PLATFORM_LIMITS.htmlTreeDepthMax}`));
  assert.throws(() => assertTreeInvariants([tree]), new RegExp(`exceeds depth ${PLATFORM_LIMITS.htmlTreeDepthMax}`));
  const from = Array.from({ length: LIMITS.treeDepthMax + 2 }, () => 0);
  assert.equal(
    parseCanvasMove({ scope: '', from, count: 1, parent: [], index: 0, anchor: { path: [1], placement: 'before' } }),
    undefined,
    'a path past the deepest node',
  );
  const parent = Array.from({ length: LIMITS.treeDepthMax + 1 }, () => 0);
  assert.equal(
    parseCanvasMove({ scope: '', from: [1], count: 1, parent, index: 0, anchor: { path: [2], placement: 'before' } }),
    undefined,
    'a parent past the deepest parent',
  );
});
