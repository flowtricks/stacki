// Goal: prop text of a component rendered inside a loop (`posts.map(post => <Card heading={post.data.title} />)`) is marked on the
// canvas like any prop text. The report: such a Card's title, date and "Read it" label had no outline at all, because the planner
// skipped every instance inside a loop and so offered the frame nothing to mark. Each bound prop of a loop instance is now a
// blocked text (reason `loop`): dashed while the instance is selected, hovered with the refused look under the pointer, named by
// a double click, in every copy of the loop and in no other instance of the same component.
// Method: the real planner reads a page with loops and checks which props get an entry and with what (positive space: an
// expression prop in a loop; negative space: literals in a loop, props the instance does not set, a branch, an instance
// outside a loop, an expression the binding reader could resolve by name). Then a JSDOM frame with the real marks module
// draws three copies of a tilted card and one unrelated card, with boxes stubbed as the bounding boxes a 3D transform gives.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');

const dom = new JSDOM('<body></body>');
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'NodeFilter']) {
  global[name] = name === 'document' ? dom.window.document : name === 'window' ? dom.window : dom.window[name];
}
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { canvasPropEdits } = loadRenderer('src/app/model/canvasPropText.ts');
const { createTreeIndex } = loadRenderer('src/editor/editorTree.ts');
const { parseCanvasTextCatalog } = loadRenderer('shared/properties/canvasText.ts');

const ROOT = '/site';
const CARD = [
  '---',
  'import Heading from "@/components/typography/Heading.astro";',
  'const { heading, date } = Astro.props;',
  '---',
  '<div class="card"><Heading><Fragment set:html={heading} /></Heading><span class="date">{date}</span></div>',
].join('\n');
const FILES = {
  '/site/src/components/item/Card.astro': CARD,
  '/site/src/components/typography/Heading.astro': '---\nconst { tag: Tag = "h2" } = Astro.props;\n---\n<Tag><slot /></Tag>',
};
const field = (name) => ({ name, type: 'string', required: false });
const COMPONENTS = [
  { name: 'Card', path: '/site/src/components/item/Card.astro', origin: { kind: 'project' }, schema: [field('heading'), field('date')] },
  { name: 'Heading', path: '/site/src/components/typography/Heading.astro', origin: { kind: 'project' }, schema: [field('tag')] },
];
const IMPORT = 'import Card from "@/components/item/Card.astro";';

const parsed = (text) => parsePage(text, { locs: true }).model;
const page = (body, frontmatter = '') => ['---', IMPORT, frontmatter, '---', body].join('\n');

async function plan(source, bound) {
  const model = parsed(source);
  const tree = createTreeIndex(model.nodes);
  const document = { file: 'src/pages/index.astro', source, nodes: model.nodes, pathFor: (id) => tree.path(id) };
  const writes = [];
  const found = await canvasPropEdits(document, {
    projectPath: ROOT,
    file: '/site/src/pages/index.astro',
    nodes: model.nodes,
    imports: model.imports,
    components: COMPONENTS,
    label: 'Component text',
    relative: (file) => file.slice(ROOT.length + 1),
    read: async (file) => (FILES[file] === undefined ? undefined : parsed(FILES[file])),
    setProp: (nodeId, prop, value) => writes.push({ nodeId, prop, value }),
    ...(bound === undefined ? {} : { bound }),
  });
  return { found, writes };
}
const propsOf = (found) => found.map((entry) => entry.target.key.split(':')[2]).sort();

test('(b) a prop bound to loop data is a blocked text of its instance, marked like any prop text', async () => {
  const { found, writes } = await plan(page('{posts.map((post) => <Card heading={post.data.title} date={post.data.date} />)}'));
  assert.deepEqual(propsOf(found), ['date', 'heading']);
  for (const entry of found) {
    assert.equal(entry.target.from, 'prop');
    assert.ok(entry.target.scope, 'the instance is named, so the frame marks it while it is selected');
    assert.equal(entry.bound.kind, 'blocked');
    assert.equal(entry.bound.reason, 'loop');
    assert.match(entry.bound.expression, /^post\.data\./);
    await assert.rejects(entry.apply('Typed'), 'a loop text is never written');
  }
  assert.deepEqual(writes, [], 'no attribute is written for text every copy prints');
});

test('the binding reader is never asked about a loop variable: `post` is no module binding', async () => {
  const asked = [];
  const bound = async (expression) => {
    asked.push(expression);
    return { value: 'From a constant', bound: { kind: 'source', expression, file: '', uses: 1 }, apply: async () => undefined };
  };
  const { found } = await plan(page('{posts.map((post) => <Card heading={post.data.title} />)}', 'const post = "global";'), bound);
  assert.deepEqual(asked, []);
  assert.equal(found[0].bound.kind, 'blocked');
});

test('negative space: literals in a loop, props left unset, branches and plain instances', async () => {
  const literal = await plan(page('{[1, 2].map(() => <Card heading="Same" />)}'));
  assert.deepEqual(literal.found, [], 'one attribute would stand for every copy');
  const unset = await plan(page('{posts.map((post) => <Card heading={post.title} />)}'));
  assert.deepEqual(propsOf(unset.found), ['heading'], 'date is not set by the instance, so nothing is blocked for it');
  const branch = await plan(page('{show && <Card heading={title} />}', 'const title = "x";'));
  assert.deepEqual(branch.found, [], 'a branch is the page’s code, as before');
  const nested = await plan(page('{posts.map((post) => post.ok && <Card heading={post.title} />)}'));
  assert.deepEqual(propsOf(nested.found), ['heading'], 'a branch inside a loop is still a loop');
  const plain = await plan(page('<Card heading="Plain" />'));
  assert.equal(plain.found[0].bound, undefined, 'outside a loop a literal is edited as before');
});

test('the blocked list carries the instance, bounded and parsed', () => {
  const base = { type: 'avb:text-catalog', session: 's', file: 'f', checksum: 'a'.repeat(64), targets: [] };
  assert.equal(parseCanvasTextCatalog({ ...base, blocked: [{ key: 'k', path: 'p', scope: '0.1' }] }).blocked[0].scope, '0.1');
  assert.equal(parseCanvasTextCatalog({ ...base, blocked: [{ key: 'k', path: 'p' }] }).blocked[0].scope, undefined);
  assert.throws(() => parseCanvasTextCatalog({ ...base, blocked: [{ key: 'k', path: 'p', scope: 1 }] }));
});

// The page the frame draws: three copies of one loop instance (path 0.2.0) inside a tilted wrapper, whose boxes are the bounding
// boxes a 3D transform gives, and an unrelated Card (0.3) of the same component.
const copy = (index, top) =>
  `<div data-avb-p="Card.astro|0 0.2.0" data-box="0,${top},300,200">` +
  `<h3 data-avb-p="Heading.astro|0 Card.astro|0.0" data-box="10,${top + 10},280,40">Title ${index}</h3>` +
  `<span data-avb-p="Card.astro|0.1" data-box="10,${top + 60},120,24">Date ${index}</span></div>`;
const FRAME =
  `<div style="transform: perspective(800px) rotateX(10deg)">${copy(1, 0)}${copy(2, 300)}${copy(3, 600)}</div>` +
  '<div data-avb-p="Card.astro|0 0.3" data-box="400,0,300,200"><h3 data-avb-p="Heading.astro|0 Card.astro|0.0" data-box="410,10,280,40">Other</h3>' +
  '<span data-avb-p="Card.astro|0.1" data-box="410,60,120,24">Other date</span></div>';

const frame = new JSDOM(`<body>${FRAME}</body>`);
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment']) {
  global[name] = name === 'document' ? frame.window.document : name === 'window' ? frame.window : frame.window[name];
}
global.NodeFilter = frame.window.NodeFilter;
global.location = frame.window.location;
global.CSSStyleSheet = class {
  replaceSync() {}
};
frame.window.document.adoptedStyleSheets = [];
global.requestAnimationFrame = (run) => {
  run(0);
  return 0;
};
const boxOf = (element) => {
  const [left, top, width, height] = (element.getAttribute('data-box') ?? '0,0,0,0').split(',').map(Number);
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
};
frame.window.Element.prototype.getBoundingClientRect = function box() {
  return boxOf(this);
};
document.elementFromPoint = (x, y) => {
  const inside = [...document.querySelectorAll('[data-box]')].filter((element) => {
    const box = boxOf(element);
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  });
  return inside.at(-1) ?? undefined;
};

const { installTextMarks, refuseBlockedText, regions } = loadRenderer('test/helpers/frameTextEntry.js');
const headings = [...document.querySelectorAll('h3')];
const dates = [...document.querySelectorAll('span')];
regions.set(
  'Card.astro|0.0',
  headings.map((element) => [element.firstChild]),
);
regions.set(
  'Card.astro|0.1',
  dates.map((element) => [element.firstChild]),
);
let focus = new Set();
let copyFocus;
const posted = [];
let CATALOG = {
  type: 'avb:text-catalog',
  session: 's',
  file: 'f',
  checksum: 'c',
  targets: [],
  blocked: [
    { key: 'prop:n:heading:Card.astro|0.0', path: 'Card.astro|0.0', scope: '0.2.0' },
    { key: 'prop:n:date:Card.astro|0.1', path: 'Card.astro|0.1', scope: '0.2.0' },
  ],
};
const redraw = installTextMarks({
  catalog: () => CATALOG,
  editing: () => undefined,
  editingElement: () => undefined,
  focus: () => focus,
  focusCopy: () => copyFocus,
  visible: () => true,
  post: (message) => posted.push(message),
});
const layer = () => document.querySelector('[data-avb-text-marks]');
const move = (x, y) => window.dispatchEvent(new window.MouseEvent('pointermove', { clientX: x, clientY: y }));

test('(c, d) with the loop instance selected every copy’s bound texts are dashed, the unrelated Card’s are not', () => {
  focus = new Set(['0.2.0']);
  redraw();
  assert.equal(layer().children.length, 6, 'two texts in each of three copies');
  const lefts = [...layer().children].map((mark) => mark.style.top);
  assert.ok(lefts.includes('310px') && lefts.includes('610px'), 'the boxes are the transformed bounding boxes');
  assert.ok(![...layer().children].some((mark) => mark.style.left === '410px'), 'another instance of the component keeps no mark');
  assert.match(layer().children[0].style.border, /dashed/);
});

test('negative space: nothing selected, or another instance selected, draws no dashed mark', () => {
  for (const selected of [new Set(), new Set(['0.3']), new Set(['0.2'])]) {
    focus = selected;
    redraw();
    assert.equal(layer().children.length, 0, [...selected].join() || 'no selection');
  }
});

test('hovering a copy’s title reports the refused look in the component green path, and the dash gives way to it', () => {
  focus = new Set(['0.2.0']);
  move(50, 320);
  const hover = posted.at(-1).hover;
  assert.deepEqual([hover.kind, hover.x, hover.y, hover.w, hover.h], ['refused', 10, 310, 280, 40]);
  assert.equal(layer().children.length, 5, 'the hovered text is drawn by the app, the other five stay dashed');
});

test('hovering the unrelated Card’s title reports nothing', () => {
  focus = new Set();
  move(500, 20);
  assert.equal(posted.at(-1).hover, undefined);
});

// The regression behind a hovered dashed mark that vanished with nothing in its place: the frame reported the refused hover
// without the `owner` every text mark carries, the app's parser rejected the whole message, and the page had already dropped
// the dash. A message the frame posts must be one the app accepts, so the hover is drawn solid with its label.
test('the refused hover the frame posts is accepted by the app, so the dash gives way to a drawn outline', () => {
  const { parsePreviewMessage } = loadRenderer('src/features/preview/previewMessages.ts');
  focus = new Set(['0.2.0']);
  move(50, 320);
  const parsed = parsePreviewMessage(posted.at(-1));
  assert.notEqual(parsed, undefined, 'the app accepts the message');
  assert.equal(parsed.kind, 'text-marks');
  assert.deepEqual([parsed.hover.kind, parsed.hover.owner, parsed.hover.label], ['refused', 'component', 'Heading']);
  move(700, 700);
  const away = parsePreviewMessage(posted.at(-1));
  assert.equal(away.hover, undefined, 'the pointer leaving ends the hover, so the dash returns');
  assert.equal(layer().children.length, 6);
});

// With one copy of a looped instance selected, only that copy's data-bound text is dashed or hovered: every copy shares the
// instance's path, so the frame is told the copy's number (as the selection outline is) and filters by it.
test('one selected copy of the loop marks and hovers its own bound text only, and the mark follows the selection', () => {
  focus = new Set(['0.2.0']);
  for (const [copyNumber, top] of [
    [1, 300],
    [2, 600],
    [0, 0],
  ]) {
    copyFocus = copyNumber;
    redraw();
    const tops = [...layer().children].map((mark) => mark.style.top).sort();
    assert.deepEqual(tops, [`${top + 10}px`, `${top + 60}px`].sort(), `copy ${copyNumber} alone is dashed`);
  }
  copyFocus = 1;
  move(50, 20);
  assert.equal(posted.at(-1).hover, undefined, 'the title of another copy is not hovered');
  move(50, 320);
  assert.equal(posted.at(-1).hover.y, 310, 'the selected copy’s title is');
  assert.equal(layer().children.length, 1, 'its dash gives way, the date stays dashed, no other copy is marked');
  copyFocus = undefined;
});

// The report that outlived the fix above: a loop's Card picked in the layers panel had every copy's text dashed. A pick there has
// no clicked copy, so the app sent no copy number, which the frame reads as "every copy", while the outline is drawn on the first.
// The number the app sends now defaults to the first copy, the outline's own default.
test('a pick that names no copy (layers panel) dashes the first copy’s text only, as its outline is drawn', () => {
  const { textFocusCopy, canvasTextFocus } = loadRenderer('shared/properties/canvasTextOverlay.ts');
  assert.equal(textFocusCopy(undefined), 0, 'no clicked copy means the first, as the outline draws');
  assert.equal(textFocusCopy(2), 2, 'a clicked copy is kept');
  assert.throws(() => textFocusCopy(-1));
  assert.equal(canvasTextFocus(['0.2.0'], textFocusCopy(undefined)).occurrence, 0);
  move(700, 700); // The pointer from the test before rests on a title: that hover is not what is counted here.
  focus = new Set(['0.2.0']);
  copyFocus = undefined;
  redraw();
  assert.equal(layer().children.length, 6, 'with no copy named the frame marks every copy: why the app must name one');
  copyFocus = textFocusCopy(undefined);
  redraw();
  assert.deepEqual([...layer().children].map((mark) => mark.style.top).sort(), ['10px', '60px'], 'only the first copy is dashed');
  copyFocus = undefined;
});

// The report behind the tests below: the description of a looped Card (`text={lorem.replace(...)}`) was outlined on hover, but a
// click only selected the Card. Read-only prop text is selected like any prop text; only typing in it is refused.
const click = (x, y) => window.dispatchEvent(new window.MouseEvent('click', { clientX: x, clientY: y }));
const clickAndPicked = (x, y) => {
  move(x, y);
  click(x, y);
  return posted.at(-1).picked;
};

// The same rule for words that can be typed in. Reporting the hover of an unselected instance's words brought it back for them on
// every other copy of the selected instance, because only the read-only words asked which copy is selected.
test('with one copy selected, editable words answer a hover in that copy only, a click in every copy', () => {
  const links = [...document.querySelectorAll('[data-avb-p~="0.2.0"]')].map((card, index) => {
    const link = document.createElement('a');
    link.setAttribute('data-avb-p', 'Card.astro|0.2');
    link.setAttribute('data-box', `10,${index * 300 + 120},120,24`);
    link.textContent = 'Read it all';
    card.append(link);
    return link;
  });
  regions.set(
    '0.2.0.0',
    links.map((link) => [link.firstChild]),
  );
  const readOnlyWords = CATALOG;
  CATALOG = {
    ...readOnlyWords,
    targets: [
      {
        key: 'slot:0.2.0.0',
        path: '0.2.0.0',
        parent: 'Card.astro|0.2',
        value: 'Read it all',
        from: 'slot',
        scope: '0.2.0',
        kind: 'component',
        label: 'Edit text',
        nested: false,
        siblings: [],
      },
    ],
  };
  // A range is boxed as the element around its words.
  frame.window.Range.prototype.getBoundingClientRect = function wordsBox() {
    return boxOf(this.startContainer);
  };
  try {
    focus = new Set(['0.2.0']);
    for (const [selected, other] of [
      [0, 1],
      [1, 0],
      [2, 1],
    ]) {
      copyFocus = selected;
      move(700, 700);
      move(50, other * 300 + 130);
      assert.equal(posted.at(-1).hover, undefined, `copy ${other} is not hovered while copy ${selected} is selected`);
      move(50, selected * 300 + 130);
      assert.equal(posted.at(-1).hover?.y, selected * 300 + 120, `the selected copy ${selected} is`);
    }
    assert.equal(clickAndPicked(50, 130)?.y, 120, 'a click picks the words of another copy at once');
    clickAndPicked(700, 700);
    for (const unselected of [new Set(), new Set(['0.3'])]) {
      focus = unselected;
      copyFocus = 0;
      move(50, 430);
      assert.equal(posted.at(-1).hover?.y, 420, 'with the instance not selected every copy answers');
      move(700, 700);
    }
  } finally {
    delete frame.window.Range.prototype.getBoundingClientRect;
    regions.delete('0.2.0.0');
    links.forEach((link) => link.remove());
    CATALOG = readOnlyWords;
    copyFocus = undefined;
  }
});

test('one click picks read-only text of the selected copy, and the app draws it as picked', () => {
  const { parsePreviewMessage } = loadRenderer('src/features/preview/previewMessages.ts');
  focus = new Set(['0.2.0']);
  copyFocus = 0;
  move(700, 700);
  const picked = clickAndPicked(50, 20);
  assert.deepEqual([picked?.kind, picked?.y, picked?.scope], ['refused', 10, '0.2.0']);
  assert.equal(parsePreviewMessage(posted.at(-1)).picked.owner, 'component', 'the app accepts the pick');
  assert.equal(layer().children.length, 1, 'the picked words are drawn by the app; the date stays dashed');
  move(700, 700);
  assert.equal(posted.at(-1).picked?.y, 10, 'the pick stays when the pointer leaves');
  assert.equal(clickAndPicked(700, 700), undefined, 'a click elsewhere drops it');
});

test('one click picks read-only text before its instance, or its copy, is the selection', () => {
  focus = new Set();
  copyFocus = undefined;
  move(700, 700);
  assert.equal(clickAndPicked(50, 20)?.y, 10, 'picked at once, nothing selected yet');
  focus = new Set(['0.2.0']);
  copyFocus = 0;
  redraw();
  assert.equal(posted.at(-1).picked?.y, 10, 'and kept when the selection arrives');
  // Another copy while the first is still the selection: the words clicked are picked, not the selected copy's.
  assert.equal(clickAndPicked(50, 320)?.y, 310);
  copyFocus = 1;
  redraw();
  assert.equal(posted.at(-1).picked?.y, 310);
  focus = new Set(['0.3']);
  redraw();
  assert.equal(posted.at(-1).picked, undefined, 'another selection drops the pick');
  assert.equal(clickAndPicked(500, 20), undefined, 'words no entry names are not picked');
  copyFocus = undefined;
});

test('a double click on an inline tag among read-only words says why, and one beside them says nothing', () => {
  const paragraph = document.createElement('p');
  paragraph.innerHTML = 'Lorem <strong>dolor sit</strong> amet';
  const beside = document.createElement('div');
  document.body.append(paragraph, beside);
  regions.set('Card.astro|0.2', [[...paragraph.childNodes]]);
  const sent = [];
  const refuse = (target) =>
    refuseBlockedText(
      { ...CATALOG, blocked: [{ key: 'prop:n:text:Card.astro|0.2', path: 'Card.astro|0.2', scope: '0.2.0' }] },
      { target, clientX: 900, clientY: 900, preventDefault() {}, stopImmediatePropagation() {} },
      (message) => sent.push(message),
    );
  refuse(beside);
  assert.equal(sent.length, 0);
  refuse(paragraph.querySelector('strong'));
  assert.deepEqual([sent[0]?.reason, sent[0]?.key], ['source-blocked', 'prop:n:text:Card.astro|0.2']);
  paragraph.remove();
  beside.remove();
});
