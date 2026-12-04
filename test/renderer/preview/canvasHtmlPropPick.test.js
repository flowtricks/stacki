// Goal: a section whose `title` prop is HTML (`Good care,<br>close to<br><em>home.</em>`) printed with `set:html` behaves like
// any prop text on the canvas: hovering the title outlines it while the section keeps its own faded hover fill, one click on
// it (the italic word included) selects the title, not only the section, and keeps it selected once the app's selection of the
// section arrives, and the pick names the `title` prop so Settings shows that field. The bug: the prop is one catalog target
// per text node (`#0`, `#1`, `#2`), the selected section marks its title once (by `#0`), and the `#2` the click picked was
// never found again, so the pick was dropped and the section alone stayed selected.
// Method: (1) a JSDOM page tagged as the preview renders SectionHero, with per-element boxes, a stubbed `elementFromPoint`
// and animation frames run at once; the real frame code (`installTextMarks`) gets the planner's segmented targets, a click
// on the <em> and then the app's selection, and its `avb:text-marks` messages are read. (2) The app's parser keeps the prop
// name and refuses a malformed one. (3) The Settings reveal finds the shown field by its label and tints it. (4) The overlay
// stylesheet keeps the component's hover fill while words inside it are hovered.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const { ROOT } = require('../../helpers/sources.js');

const TITLE_PATH = 'src/components/SectionHero.astro|0.0.0';
const PAGE = [
  `<section data-avb-p="src/components/wrapper/Section.astro|0 src/components/SectionHero.astro|0 0.0" data-box="0,0,800,400">`,
  `<h1 data-avb-p="${TITLE_PATH}" class="section-hero_title" data-box="30,40,460,190">Good care,<br>close to<br><em data-box="30,170,200,60">home.</em></h1>`,
  '</section>',
].join('');

const dom = new JSDOM(`<body>${PAGE}<div id="panel"></div></body>`, { pretendToBeVisual: true });
const { window } = dom;
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment']) {
  global[name] = name === 'document' ? window.document : name === 'window' ? window : window[name];
}
global.NodeFilter = window.NodeFilter;
global.location = window.location;
global.CSSStyleSheet = class {
  replaceSync() {}
};
window.document.adoptedStyleSheets = [];
global.requestAnimationFrame = (run) => {
  run(0);
  return 0;
};
const boxOf = (element) => {
  const [left, top, width, height] = (element.getAttribute?.('data-box') ?? '0,0,0,0').split(',').map(Number);
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top };
};
window.Element.prototype.getBoundingClientRect = function box() {
  return boxOf(this);
};
window.Range.prototype.getBoundingClientRect = function wordsBox() {
  const holder = this.startContainer.nodeType === 1 ? this.startContainer : this.startContainer.parentElement;
  return boxOf(holder);
};
document.elementFromPoint = (x, y) =>
  [...document.querySelectorAll('[data-box]')]
    .filter((element) => {
      const box = boxOf(element);
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    })
    .at(-1);

// The planner's targets for an HTML prop: one per text node of the element, in document order.
const WORDS = ['Good care,', 'close to', 'home.'];
const CATALOG = {
  type: 'avb:text-catalog',
  session: 's',
  file: 'f',
  checksum: 'c',
  targets: WORDS.map((value, segment) => ({
    kind: 'component',
    key: `cms:1:prop:n0.0:title:${TITLE_PATH}#${segment}`,
    path: `${TITLE_PATH}#${segment}`,
    parent: TITLE_PATH,
    value,
    segment,
    label: 'Edit text',
    nested: false,
    siblings: [],
    tag: 'h1',
    from: 'prop',
    scope: '0.0',
  })),
  blocked: [],
};

let focus = new Set();
const posted = [];
const { installTextMarks } = loadRenderer('test/helpers/frameTextEntry.js');
installTextMarks({
  catalog: () => CATALOG,
  editing: () => undefined,
  editingElement: () => undefined,
  focus: () => focus,
  focusCopy: () => undefined,
  visible: () => true,
  post: (message) => posted.push(message),
});
const move = (x, y) => window.dispatchEvent(new window.MouseEvent('pointermove', { clientX: x, clientY: y }));
const click = (x, y) => window.dispatchEvent(new window.MouseEvent('click', { clientX: x, clientY: y }));

test('the HTML title of an unselected section is hovered as its own words, named for its prop', () => {
  move(700, 380);
  move(60, 200);
  const hover = posted.at(-1).hover;
  assert.ok(hover, 'the title draws a hover of its own');
  assert.equal(hover.scope, '0.0');
  assert.equal(hover.prop, 'title');
  assert.deepEqual([hover.x, hover.y, hover.w, hover.h], [30, 40, 460, 190], 'the outline is the whole title, not one line of it');
});

test('one click on the italic word picks the title, and the pick outlives the selection of the section', () => {
  focus = new Set();
  move(700, 380);
  click(60, 200);
  assert.equal(posted.at(-1).picked?.prop, 'title', 'picked at once, before the app selects the section');
  // The app selects the section a message later; the frame redraws on the next pointer move.
  focus = new Set(['0.0']);
  move(61, 200);
  const picked = posted.at(-1).picked;
  assert.ok(picked, 'still picked once the section is the selection');
  assert.equal(picked.prop, 'title');
  assert.deepEqual([picked.x, picked.y, picked.w, picked.h], [30, 40, 460, 190]);
  // The pointer moving on to the section's body keeps it too.
  move(700, 380);
  assert.equal(posted.at(-1).picked?.prop, 'title', 'the pointer leaving the title does not drop it');
  // A click away drops it.
  click(700, 380);
  assert.equal(posted.at(-1).picked, undefined);
});

test("the app's parser keeps the picked prop's name and refuses a malformed one", () => {
  const { parsePreviewMessage } = loadRenderer('src/features/preview/previewMessages.ts');
  const mark = (prop) => ({ type: 'avb:text-marks', picked: { x: 0, y: 0, w: 10, h: 10, label: 'h1', kind: 'text', scope: '0.0', owner: 'component', prop } });
  assert.equal(parsePreviewMessage(mark('title'))?.picked?.prop, 'title');
  assert.equal(parsePreviewMessage({ ...mark('title'), picked: { ...mark('title').picked, prop: undefined } })?.picked?.prop, undefined);
  for (const bad of ['', 'two words', 'a"b', 7, 'x'.repeat(200)]) {
    assert.equal(parsePreviewMessage(mark(bad)), undefined, `refused: ${JSON.stringify(bad)}`);
  }
});

test('Settings shows the picked prop: its input box takes the blue focus ring, which clears, and focus stays put', () => {
  const { revealPropField, shownField, endPropFieldReveal, RINGED_CLASS, REVEAL_RING_MS } = loadRenderer('src/features/props/propFieldReveal.ts');
  const panel = document.getElementById('panel');
  panel.innerHTML = [
    '<div class="props-field" id="hidden-title"><label data-prop-name="title">title</label><div class="rich-content" contenteditable="true"></div></div>',
    '<div class="props-field" id="text"><label data-prop-name="text">text</label><input id="text-input"></div>',
    '<div class="props-field" id="title"><label data-prop-name="title">title</label><div class="rich-content" id="title-box" contenteditable="true"></div></div>',
  ].join('');
  // The kept, hidden copy of a panel has no boxes; the one on screen does.
  const shown = new Set(['text', 'title']);
  window.Element.prototype.getClientRects = function rects() {
    return shown.has(this.parentElement?.id) ? [boxOf(this)] : [];
  };
  window.Element.prototype.scrollIntoView = function scroll() {
    this.setAttribute('data-scrolled', '');
  };
  assert.equal(shownField(document, 'title')?.id, 'title');
  assert.equal(shownField(document, 'missing'), undefined);
  // Timers run when the test says: the ring's time is not waited out.
  const timers = [];
  const realSetTimeout = window.setTimeout;
  const realClearTimeout = window.clearTimeout;
  window.setTimeout = (run, ms) => timers.push({ run, ms });
  window.clearTimeout = () => {};
  const focused = document.activeElement;
  try {
    revealPropField('title');
    const box = document.getElementById('title-box');
    assert.ok(box.classList.contains(RINGED_CLASS), 'the rich field is ringed whole');
    assert.ok(document.getElementById('title').hasAttribute('data-scrolled'), 'and scrolled into view');
    assert.equal(document.activeElement, focused, 'focus never moves: Delete still acts on the canvas');
    assert.equal(document.querySelectorAll(`.${RINGED_CLASS}`).length, 1, 'the hidden copy is not ringed');
    assert.equal(timers[0]?.ms, REVEAL_RING_MS, 'the ring stays for its time');
    timers.shift().run();
    assert.ok(box.classList.contains('is-fading'), 'then fades');
    timers.shift().run();
    assert.equal(box.classList.contains(RINGED_CLASS), false, 'then clears');
    // A click anywhere clears it at once.
    revealPropField('title');
    assert.ok(box.classList.contains(RINGED_CLASS));
    window.dispatchEvent(new window.MouseEvent('pointerdown'));
    assert.equal(box.classList.contains(RINGED_CLASS), false, 'a click clears it');
    // So does a pick dropped on the canvas.
    revealPropField('text');
    assert.ok(document.getElementById('text-input').classList.contains(RINGED_CLASS), 'a plain field rings its input');
    endPropFieldReveal();
    assert.equal(document.querySelectorAll(`.${RINGED_CLASS}`).length, 0, 'ending the reveal clears it');
  } finally {
    window.setTimeout = realSetTimeout;
    window.clearTimeout = realClearTimeout;
  }
  assert.throws(() => revealPropField(''), /a prop has a name/);
  const css = fs.readFileSync(path.join(ROOT, 'src/features/props/propFieldReveal.css'), 'utf8');
  assert.match(css, /\.prop-field-ringed \{\s*outline: 1px solid var\(--accent\);/, 'the blue focus ring');
  assert.doesNotMatch(css, /--green|rgba\(48, 193, 88/, 'no green tint');
});

test('the section keeps its faded hover fill while words inside it are hovered', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/app/styles.css'), 'utf8');
  const start = css.indexOf('.node-outline.hover.component.text-owner {');
  assert.ok(start >= 0, 'the hovered owner has a rule of its own');
  const rule = css.slice(start, css.indexOf('}', start));
  assert.match(rule, /background:\s*rgba\(48, 193, 88, 0\.14\)/, 'the same fill as any component hover');
  assert.match(rule, /outline-color:\s*var\(--green\)/);
  // Its tag gives way to the words' one label.
  assert.match(css, /\.node-outline\.text-owner \.node-outline-tag \{\s*display: none;/);
});
