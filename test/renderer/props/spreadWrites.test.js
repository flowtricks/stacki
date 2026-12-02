// Goal: placed attribute writes keep the file's bytes. Several props written
// together (one undo step) each land on their side of the spread; a shorthand
// attribute that has to move lands without disturbing the spread; and a
// keystroke that replaces an unsent one still puts the value where it wins.
// Method: pages are parsed by the built parser, edits go through the app's
// gesture (propsGesture) into the planner (previewEdits), and the whole file is
// compared byte for byte. Placements are the ones readSpreads states.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const loadRenderer = require('../../helpers/rendererModule.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { parsePageResult } = require('#dist/shared/page/pageNode.js');
const { previewEdits } = require('#dist/electron/documents/editPreview.js');
const { NODE_PROJECTOR } = require('#dist/electron/documents/documentDisk.js');
const { parseEdit } = require('#dist/shared/engine/editRequest.js');

const { propsGesture } = loadRenderer('src/editor/editGestures.ts');
const { nodeRefIn } = loadRenderer('src/editor/pageEdits.ts');
const { readSpreads } = loadRenderer('src/editor/spread/spreadFields.ts');

const HEAD = '---\nconst p = { a: 1, b: 2, title: "t" };\nconst title = "short";\n---\n';
const word = (value) => ({ type: 'string', value });

function modelOf(source) {
  const parsed = parsePageResult(parsePage(source, { locs: true }));
  assert.equal(parsed.editable, true, source);
  return parsed.model;
}
const tagOf = (model) => model.nodes.find((node) => node.kind === 'component' || node.kind === 'element');
const placementsOf = (model, node, names) => {
  const reading = readSpreads(node, () => ({ frontmatter: model.extraFrontmatter }));
  return Object.fromEntries(names.flatMap((name) => (reading.field(name).placement ? [[name, reading.field(name).placement]] : [])));
};

// The bytes `gesture` leaves when it is sent against `source`.
function sent(source, gesture) {
  const model = modelOf(source);
  const bytes = Buffer.from(source);
  const origin = { checksum: NODE_PROJECTOR.hash(bytes), source, model };
  const edits = gesture.request((id) => nodeRefIn(origin, id), origin);
  assert.ok(edits, 'the gesture states its edits');
  // Each edit crosses the process boundary: its parser keeps where it must stand.
  for (const edit of edits) {
    assert.deepEqual(parseEdit(JSON.parse(JSON.stringify(edit))).beside, edit.beside);
  }
  const planned = previewEdits('/site/src/pages/index.astro', bytes, origin.checksum, edits);
  assert.equal(planned.ok, true, JSON.stringify(planned));
  return Buffer.from(planned.value.bytes).toString('utf8');
}

function written(source, patch) {
  const model = modelOf(source);
  const node = tagOf(model);
  const placements = placementsOf(model, node, Object.keys(patch));
  return sent(source, propsGesture(node.id, patch, { coalesceKey: undefined, urgency: true, placements }));
}

const CASES = [
  ['two new props on an element, both before the spread', '<div {...p}></div>', { a: word('x'), b: word('y') }, '<div a="x" b="y" {...p}></div>'],
  ['two hidden props of a component move after the spread', '<C a="1" b="2" {...p} />', { a: word('x'), b: word('y') }, '<C {...p} a="x" b="y" />'],
  ['one moves and one is new', '<C a="1" {...p} />', { a: word('x'), b: word('y') }, '<C {...p} a="x" b="y" />'],
  ['a prop already winning is edited where it is', '<C {...p} a="1" id="k" />', { a: word('x') }, '<C {...p} a="x" id="k" />'],
  ['a removal takes only the attribute', '<C {...p} a="1" id="k" />', { a: undefined }, '<C {...p} id="k" />'],
];

for (const [name, tag, patch, expected] of CASES) {
  test(name, () => assert.equal(written(HEAD + tag + '\n', patch), `${HEAD}${expected}\n`));
}

test('a shorthand that has to move lands after the spread, and the spread keeps its bytes', () => {
  const result = written(`${HEAD}<C {title} {...p} />\n`, { title: word('x') });
  assert.equal(result, `${HEAD}<C {...p} title="x" />\n`);
});

test('a CRLF page keeps its line endings around an inline tag', () => {
  const source = `${HEAD}<C a="1" {...p} />\n`.replaceAll('\n', '\r\n');
  assert.equal(written(source, { a: word('x') }), `${HEAD}<C {...p} a="x" />\n`.replaceAll('\n', '\r\n'));
});

for (const [name, tag, expected] of [
  ['component', '<C a="1" {...p} />', '<C {...p} a="xy" />'],
  ['element', '<div {...p} a="1"></div>', '<div a="xy" {...p}></div>'],
]) {
  test(`a keystroke replacing an unsent one still wins on a ${name}`, () => {
    const source = `${HEAD}${tag}\n`;
    const model = modelOf(source);
    const node = tagOf(model);
    const options = (placements) => ({ coalesceKey: 'k', urgency: false, placements });
    const first = propsGesture(node.id, { a: word('x') }, options(placementsOf(model, node, ['a'])));
    // The second keystroke is read from the page as the first predicts it, and replaces it unsent.
    const predicted = first.apply(model);
    const second = propsGesture(node.id, { a: word('xy') }, options(placementsOf(predicted, tagOf(predicted), ['a'])));
    assert.equal(sent(source, second), `${HEAD}${expected}\n`);
  });
}

test('a placement for anything but a spread is refused at the boundary', () => {
  const target = { path: [0], kind: 'component', span: { start: 0, end: 1 } };
  const edit = { tag: 'set-attribute', target, name: 'a', value: word('x') };
  for (const beside of [{ side: 'after', attribute: 'title' }, { side: 'inside', attribute: '...p' }, 'after']) {
    assert.throws(() => parseEdit({ ...edit, beside }), JSON.stringify(beside));
  }
});
