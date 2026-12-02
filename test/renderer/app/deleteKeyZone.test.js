// Goal: Delete and Backspace delete the page's selection only when they are meant for it. A
// control that answered the key itself (preventDefault) keeps it; a key in a Settings view or a
// dialog is that view's; and a key that reaches the body because the button just pressed in such
// a view removed itself (a sitemap address's remove button) is left alone until the next press
// elsewhere or the canvas takes the focus. Outside those, Delete still deletes: from the
// Navigator, from the body after a press on the page's own chrome, and twice in a row.
// Method: jsdom for the document; the real tracker (deleteKeyZone.ts) installed on it; the real
// key handler (appKeys.ts) driven with real KeyboardEvents; removeNode records its calls.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const load = require('../../helpers/rendererModule');

const dom = new JSDOM(
  '<body><div id="navigator"><button id="row">Layout</button></div>' +
    '<div class="settings-panel"><ul id="urls"><li id="item"><button id="remove">x</button></li></ul><input id="add"></div>' +
    '<div role="dialog"><button id="dialog-button">OK</button></div></body>',
  { pretendToBeVisual: true },
);
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;

// One bundle, so the tracker the test installs is the one the handler reads.
const { handleAppKeyDown, trackDeleteKeyZone, lastPressElsewhere } = load('src/app/model/appKeys.ts');

function press(target, key = 'Backspace', { prevented = false } = {}) {
  const removed = [];
  const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  if (prevented) {
    event.preventDefault();
  }
  Object.defineProperty(event, 'target', { value: target });
  handleAppKeyDown(event, {
    cmsOpenRef: { current: false },
    historyRef: { current: { past: [], future: [] } },
    pageStateRef: { current: { pageState: { editable: true } } },
    selectedIdRef: { current: 'layout' },
    pseudoPickRef: { current: undefined },
    removeNode: (id) => removed.push(id),
    setRightTab: () => {},
  });
  return removed;
}

function pointerDown(element) {
  element.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
}

test('Delete deletes the selection from the Navigator and the page chrome, again and again', () => {
  const stop = trackDeleteKeyZone(document, window);
  try {
    const row = document.getElementById('row');
    pointerDown(row);
    assert.deepEqual(press(row, 'Delete'), ['layout']);
    assert.deepEqual(press(document.body, 'Delete'), ['layout'], 'the row went; the next Delete still works');
    pointerDown(document.body);
    assert.deepEqual(press(document.body), ['layout']);
  } finally {
    stop();
  }
});

test('a key a control already answered, or pressed in a Settings view or a dialog, is not a delete', () => {
  const stop = trackDeleteKeyZone(document, window);
  try {
    assert.deepEqual(press(document.getElementById('row'), 'Backspace', { prevented: true }), []);
    assert.deepEqual(press(document.getElementById('remove')), []);
    assert.deepEqual(press(document.getElementById('dialog-button'), 'Delete'), []);
  } finally {
    stop();
  }
});

test('after a Settings button removes itself, the Backspace that reaches the body is left alone', () => {
  const stop = trackDeleteKeyZone(document, window);
  try {
    const remove = document.getElementById('remove');
    pointerDown(remove);
    assert.equal(lastPressElsewhere(), true);
    document.getElementById('item').remove(); // The row goes as its button is clicked; focus falls to the body.
    assert.deepEqual(press(document.body), [], 'the page root is not deleted');
    assert.deepEqual(press(document.body, 'Delete'), []);
    // The canvas taking the focus (the window blurs) or a press on the page's own chrome ends it.
    window.dispatchEvent(new dom.window.Event('blur'));
    assert.equal(lastPressElsewhere(), false);
    assert.deepEqual(press(document.body), ['layout']);
    pointerDown(document.getElementById('add'));
    assert.equal(lastPressElsewhere(), true);
    pointerDown(document.getElementById('row'));
    assert.equal(lastPressElsewhere(), false);
  } finally {
    stop();
  }
  assert.equal(lastPressElsewhere(), false, 'a stopped tracker leaves no zone behind');
});
