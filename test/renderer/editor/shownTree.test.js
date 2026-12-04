// Goal: src/editor/shownTree.ts calls two parses the same tree exactly when they differ only in where their parts sit
// in the text (node spans, attribute spans, an import's slot), so the panels keep their tree across a save's reply and
// never keep one that shows something else.
// Method: real parses of a page and of the same page with text added before it (every offset moves), compared; then
// each kind of shown difference (a value, an attribute order, a child, an import) must count as a change. A page of a
// few thousand nodes is compared too, to show the walk holds any size.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const load = require('../../helpers/rendererModule');
const { sameShownTree } = load('src/editor/shownTree.ts');

const parse = (text) => {
  const parsed = parsePage(text, { locs: true });
  assert.ok(parsed.editable, 'the page parses');
  return parsed.model;
};

const PAGE = [
  '---',
  "import Card from '../components/Card.astro';",
  '---',
  '<main>',
  '  <h1 class="title">Hi</h1>',
  '  <Card tone="red" />',
  '</main>',
  '',
].join('\n');

test('the same tree with moved offsets is the same; any shown change is not', () => {
  const before = parse(PAGE);
  // A frontmatter line moves every offset in the body and changes nothing the body shows.
  const moved = parse(PAGE.replace('---\n<main>', 'const note = 1;\n---\n<main>'));
  assert.notDeepEqual(before.nodes, moved.nodes, 'the offsets did move');
  assert.equal(sameShownTree(before.nodes, moved.nodes), true, 'moved offsets are not news');
  assert.equal(sameShownTree(before.imports, moved.imports), true, 'an import keeps its place in the tree');
  assert.equal(sameShownTree(before, parse(PAGE.replace('"Hi"', '"Hi"'))), true, 'a parse of the same text');
  assert.equal(sameShownTree(before, parse(PAGE.replace('Hi', 'Hello'))), false, 'a text changed');
  assert.equal(sameShownTree(before, parse(PAGE.replace('tone="red"', 'tone="blue"'))), false, 'a value changed');
  assert.equal(sameShownTree(before, parse(PAGE.replace('<h1 class="title">', '<h1 id="x" class="title">'))), false, 'an attribute added');
  assert.equal(sameShownTree(before, parse(PAGE.replace('  <Card tone="red" />\n', ''))), false, 'a child removed');
  assert.equal(
    sameShownTree(before, parse(PAGE.replace("import Card from '../components/Card.astro';", "import Card from './Card.astro';"))),
    false,
    'an import moved',
  );
  assert.equal(sameShownTree(undefined, before), false, 'absent and present differ');
  assert.equal(sameShownTree([], {}), false, 'an array is not an object');
});

// Deep, but within what the parser accepts (LIMITS.treeDepthMax).
const DEPTH = 40;

test('a page of thousands of nodes compares without a depth or size cap', () => {
  const rows = Array.from({ length: 3000 }, (_value, index) => `  <p>Row ${index}</p>`).join('\n');
  const deep = `${'<div>'.repeat(DEPTH)}x${'</div>'.repeat(DEPTH)}`;
  const text = `<main>\n${rows}\n${deep}\n</main>\n`;
  assert.equal(sameShownTree(parse(text).nodes, parse(`---\nconst note = 1;\n---\n${text}`).nodes), true, 'equal however large and deep');
  assert.equal(sameShownTree(parse(text), parse(text.replace('Row 2999', 'Row last'))), false, 'the last row still counts');
});
