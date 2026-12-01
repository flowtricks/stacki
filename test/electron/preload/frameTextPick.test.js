// Goal: the two rules behind canvas word selection hold on every platform (docs/canvas-selection.md); the real-window
// table (test/electron/app/canvasSelection.test.js) runs on macOS only. First, only the person moves the pick: a redraw
// that cannot find the words (a save rebuilding the catalog, an empty selection while the page is re-read) keeps it.
// Second, a prop's HTML is matched by position in the live page, where the canvas markers leave a component's template
// whitespace as text nodes of its own beside the words (markup parsed from a string joins them, which hid this).
//   node test/electron/preload/frameTextPick.test.js
// Method: the pick is a pure state machine, driven with plain objects. The matcher runs in jsdom over text nodes built
// one by one, as the page holds them after its markers are removed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const loadRenderer = require('../../helpers/rendererModule');
const { repoPath } = require('../../helpers/sources.js');
const { ROWS } = require('../../helpers/canvasSelectionRows.js');

const dom = new JSDOM('<body></body>');
for (const name of ['document', 'window', 'HTMLElement', 'Node', 'Element', 'Text', 'Comment', 'NodeFilter']) {
  global[name] = name === 'document' ? dom.window.document : name === 'window' ? dom.window : dom.window[name];
}
const { NO_PICK, pickAfterClick, pickAfterRedraw, preferredWords } = loadRenderer('electron/preload/frameTextPick.ts');
const { matchCanvasText } = loadRenderer('electron/preload/frameTextMatch.ts');

const element = document.createElement('p');
const textWords = (key, scope = '0.1') => ({ kind: 'text', target: { key, scope }, element, nodes: [] });
const view = (changes) => ({
  typing: undefined,
  keptAmongMarked: () => undefined,
  clickedAnywhere: () => undefined,
  selectsElsewhere: () => false,
  selectsCopy: () => true,
  ...changes,
});

test('a redraw that cannot find the picked words keeps them', () => {
  const held = pickAfterClick(textWords('cms:1:prop:body'), () => true);
  assert.equal(held.kind, 'held');
  // The catalog is empty while a save rebuilds it.
  const lost = pickAfterRedraw(held, view({}));
  assert.equal(lost.drawn, undefined);
  assert.deepEqual(lost.state, held);
  // It comes back under the next refresh counter, and is drawn again.
  const again = textWords('cms:2:prop:body');
  const found = pickAfterRedraw(lost.state, view({ keptAmongMarked: () => again }));
  assert.equal(found.drawn, again);
  assert.equal(found.state.pick.key, 'cms:2:prop:body');
});

test('the person moves the pick: another instance, another click, or typing', () => {
  const held = pickAfterClick(textWords('a'), () => true);
  assert.deepEqual(pickAfterRedraw(held, view({ selectsElsewhere: () => true })), { state: NO_PICK, drawn: undefined });
  assert.deepEqual(
    pickAfterClick(undefined, () => true),
    NO_PICK,
  );
  const typing = textWords('b');
  assert.equal(pickAfterRedraw(held, view({ typing })).state.pick.key, 'b');
});

test('words clicked before their selection arrives wait for it', () => {
  const awaiting = pickAfterClick(textWords('a'), () => false);
  assert.equal(awaiting.kind, 'awaiting');
  const clicked = textWords('a');
  const waiting = pickAfterRedraw(awaiting, view({ selectsCopy: () => false, selectsElsewhere: () => true, clickedAnywhere: () => clicked }));
  assert.equal(waiting.state, awaiting);
  assert.equal(waiting.drawn, clicked);
  assert.equal(pickAfterRedraw(awaiting, view({ keptAmongMarked: () => clicked })).state.kind, 'held');
});

test('of two boxes holding a point, the words on top win, then the innermost', () => {
  const outer = document.createElement('p');
  const inner = outer.appendChild(document.createElement('strong'));
  const over = document.createElement('p');
  const named = (target) => ({ element: target });
  assert.equal(preferredWords(named(outer), named(over), over).element, over);
  assert.equal(preferredWords(named(over), named(outer), over).element, over);
  assert.equal(preferredWords(named(outer), named(inner), inner).element, inner);
  assert.equal(preferredWords(named(inner), named(outer), inner).element, inner);
});

// A heading as the live page holds it: each string is a text node of its own, an array an element.
function heading(parts) {
  const root = document.createElement('h3');
  root.setAttribute('data-avb-p', 'Heading.astro|0');
  for (const part of parts) {
    if (typeof part === 'string') {
      root.appendChild(document.createTextNode(part));
    } else {
      root.appendChild(document.createElement(part[0])).appendChild(document.createTextNode(part[1]));
    }
  }
  document.body.replaceChildren(root);
  return root;
}
const segmentTarget = (value, segment) => ({
  kind: 'component',
  key: 'k',
  path: `Heading.astro|0#${segment}`,
  parent: 'Heading.astro|0',
  value,
  siblings: [],
  segment,
});
const found = (root, value, segment) => matchCanvasText(segmentTarget(value, segment), root)?.nodes[0];

test('a prop’s HTML is found past the template whitespace around it', () => {
  const plain = heading(['\n  ', 'Global', '\n']);
  assert.equal(found(plain, 'Global', 0), plain.childNodes[1]);
  const marked = heading(['\n  ', 'Go ', ['strong', 'Go'], '\n']);
  assert.equal(found(marked, 'Go ', 0), marked.childNodes[1]);
  assert.equal(found(marked, 'Go', 1), marked.childNodes[2].firstChild);
});

test('HTML printed by the element itself keeps its positions, and other words never match', () => {
  const tight = heading(['First', ['br', ''], 'second']);
  assert.equal(found(tight, 'First', 0), tight.childNodes[0]);
  assert.equal(found(tight, 'second', 2), tight.childNodes[2]);
  assert.equal(found(heading(['\n ', 'Global', '\n']), 'Local', 0), undefined);
});

// The list a feature must not break and the table that holds it never drift apart.
test('every behaviour in docs/canvas-selection.md has its row, and every row its behaviour', () => {
  const behaviours = fs.readFileSync(repoPath('docs/canvas-selection.md'), 'utf8');
  const linked = Array.from(behaviours.matchAll(/^\|[^|\n]+\| `([a-z0-9-]+)` \|$/gm), (match) => match[1]);
  assert.deepEqual(linked.sort(), ROWS.map((row) => row.id).sort());
});
