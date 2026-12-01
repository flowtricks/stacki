// Goal: the canvas offers to type only into words an instance really shows. Where
// a spread passes the words as the file writes them, typing writes the
// instance's own attribute beside the spread. Where what shows is not known (an
// unknown spread, a loop's items) nothing is offered, so neither the component's
// default nor a replaced attribute is ever presented as the text on screen.
// Method: a real page with one Card per way of spreading is parsed, the prop
// edits are built as the desktop shell builds them, and each instance's offer
// and write are checked.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule');

const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { canvasPropEdits } = loadRenderer('src/app/model/canvasPropText.ts');
const { createTreeIndex } = loadRenderer('src/editor/editorTree.ts');

const ROOT = '/site';
const SOURCES = {
  '/site/src/pages/index.astro': [
    '---',
    "import Card from '../components/Card.astro';",
    'const words = { heading: "From the object" };',
    'const items = [{ heading: "One" }];',
    '---',
    '<Card id="filled" {...words} />',
    '<Card id="replaced" heading="Written, replaced" {...words} />',
    '<Card id="overrides" {...words} heading="Own words" />',
    '<Card id="unknown" {...make()} />',
    '<Card id="maybe-over" heading="Fallback" {...make()} />',
    '<Card id="other-keys" {...{ other: 1 }} />',
    '{items.map((item) => <Card id="looped" {...item} />)}',
  ].join('\n'),
  '/site/src/components/Card.astro': '---\nconst { heading = "Default words" } = Astro.props;\n---\n<h2>{heading}</h2>',
};
const COMPONENTS = [{ name: 'Card', path: `${ROOT}/src/components/Card.astro`, schema: [{ name: 'heading', type: 'string', default: 'Default words' }] }];

function parsed(file) {
  const result = parsePage(SOURCES[file], { locs: true });
  assert.equal(result.editable, true, `${file} parses`);
  return result.model;
}

async function offers() {
  const page = parsed('/site/src/pages/index.astro');
  const tree = createTreeIndex(page.nodes);
  const writes = [];
  const found = await canvasPropEdits(
    { pathFor: (id) => tree.path(id) },
    {
      label: 'Component text',
      projectPath: ROOT,
      file: '/site/src/pages/index.astro',
      nodes: page.nodes,
      imports: page.imports,
      frontmatter: page.extraFrontmatter,
      components: COMPONENTS,
      relative: (file) => file.slice(ROOT.length + 1),
      read: async (file) => (SOURCES[file] ? parsed(file) : undefined),
      setProp: (nodeId, prop, value, placement) => writes.push({ nodeId, prop, value, placement }),
    },
  );
  const idOf = (nodeId) => page.nodes.find((node) => node.id === nodeId)?.props?.id?.value;
  return { offered: new Map(found.map((edit) => [idOf(edit.prop?.nodeID), edit])), found, writes };
}

test('only words that really show are offered', async () => {
  const { offered, found } = await offers();
  assert.deepEqual(
    [...offered].map(([id, edit]) => [id, edit.target.value]),
    [
      ['filled', 'From the object'],
      ['replaced', 'From the object'],
      ['overrides', 'Own words'],
      ['other-keys', 'Default words'],
    ],
  );
  assert.equal(found.length, 4, 'no instance whose words are unknown offers any text');
});

test('typing states where the attribute must stand beside the spread', async () => {
  const { offered, writes } = await offers();
  const after = { side: 'after', attribute: '...words' };
  for (const id of ['filled', 'replaced', 'overrides', 'other-keys']) {
    await offered.get(id).apply('Typed');
  }
  assert.deepEqual(
    writes.map((write) => write.placement),
    [after, after, after, undefined],
  );
});
