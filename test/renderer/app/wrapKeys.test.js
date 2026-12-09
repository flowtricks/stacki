// Goal: ⌘⌥G wraps the selection in a div and ⌘⌥A in an <a> (Ctrl+Alt on Windows and Linux),
// from a Navigator selection and from the canvas alike, and only where the element menu's
// Wrap in would act: never while typing in a field, a code editor or canvas text, never on a
// page that cannot be edited, never on the frontmatter or with nothing selected, and never
// after another control has answered the key. A key that does not wrap is left to the browser.
// Method: handleAppKeyDown is driven with event-shaped objects, as pseudoElementStructure.test.js
// does: a Navigator press has a focused element as its target, a canvas press is the replay
// appNodeEdits.ts dispatches on the document (built here by wrapShortcutPress, the function the
// replay uses). wrapNode is the one place a wrap starts, so a call to it is what "wrapped" means;
// whether the node may be wrapped at all (canWrapNode, the role) is wrapNode's own check, held by
// navigatorContextMenu.test.js and navigatorWrapSave.test.js.
const assert = require('node:assert/strict');
const test = require('node:test');
const load = require('../../helpers/rendererModule');

class FakeElement {
  constructor({ field = false, editable = false } = {}) {
    this.field = field;
    this.isContentEditable = editable;
  }
  closest(selector) {
    return this.field && selector.includes('input') ? this : undefined;
  }
}
globalThis.HTMLElement = FakeElement;
globalThis.window = { getSelection: () => '' };
// The key handlers' modules reach CodeMirror, which reads the document's style when it loads to know the browser.
globalThis.document = { activeElement: undefined, documentElement: { style: {} } };

const { handleAppKeyDown } = load('src/app/model/appKeys.ts');
const { wrapShortcutPress } = load('src/editor/wrapShortcuts.ts');

const MAC_DIV = { key: '©', code: 'KeyG', metaKey: true, ctrlKey: false, altKey: true, shiftKey: false };
const MAC_LINK = { key: 'å', code: 'KeyA', metaKey: true, ctrlKey: false, altKey: true, shiftKey: false };
const WINDOWS_DIV = { key: 'g', code: 'KeyG', metaKey: false, ctrlKey: true, altKey: true, shiftKey: false };
const WINDOWS_LINK = { key: 'a', code: 'KeyA', metaKey: false, ctrlKey: true, altKey: true, shiftKey: false };

const PATHS = [
  ['Navigator', () => new FakeElement()],
  ['canvas', () => ({})],
];

function press(chord, options = {}) {
  const { target = {}, editable = true, defaultPrevented = false, cmsOpen = false } = options;
  // An explicit `selection: undefined` is "nothing selected", so it must not fall back to the default.
  const selection = Object.hasOwn(options, 'selection') ? options.selection : 'card';
  const wrapped = [];
  let prevented = false;
  const event = {
    ...chord,
    defaultPrevented,
    target,
    preventDefault: () => {
      prevented = true;
    },
  };
  handleAppKeyDown(event, {
    cmsOpenRef: { current: cmsOpen },
    pageStateRef: { current: { pageState: { editable } } },
    historyRef: { current: { past: [], future: [] } },
    selectedIdRef: { current: selection },
    pseudoPickRef: { current: undefined },
    nodeClipboardRef: { current: undefined },
    openCodeWindowRef: { current: undefined },
    wrapNode: (id, tag) => wrapped.push([id, tag]),
    removeNode: () => assert.fail('a wrap chord removes nothing'),
    duplicateNode: () => assert.fail('a wrap chord duplicates nothing'),
    copyNode: () => assert.fail('a wrap chord copies nothing'),
    setLeftTab: () => assert.fail('a wrap chord opens no panel'),
    setRightTab: () => assert.fail('a wrap chord switches no tab'),
    setCreateRequest: () => assert.fail('a wrap chord makes no component'),
    setInsertOpen: () => assert.fail('a wrap chord opens no palette'),
  });
  return { wrapped, prevented };
}

const NOTHING = { wrapped: [], prevented: false };

test('⌘⌥G wraps in a div and ⌘⌥A in an <a>, from the Navigator and the canvas', () => {
  for (const [path, target] of PATHS) {
    assert.deepEqual(press(MAC_DIV, { target: target() }), { wrapped: [['card', 'div']], prevented: true }, `⌘⌥G from the ${path}`);
    assert.deepEqual(press(MAC_LINK, { target: target() }), { wrapped: [['card', 'a']], prevented: true }, `⌘⌥A from the ${path}`);
  }
});

test('Ctrl+Alt+G and Ctrl+Alt+A wrap on Windows and Linux', () => {
  assert.deepEqual(press(WINDOWS_DIV), { wrapped: [['card', 'div']], prevented: true });
  assert.deepEqual(press(WINDOWS_LINK), { wrapped: [['card', 'a']], prevented: true });
});

test('the press replayed from the canvas wraps on each platform', () => {
  for (const platform of ['darwin', 'win32', 'linux']) {
    assert.deepEqual(press(wrapShortcutPress('Mod+Alt+G', platform)), { wrapped: [['card', 'div']], prevented: true }, `div on ${platform}`);
    assert.deepEqual(press(wrapShortcutPress('Mod+Alt+A', platform)), { wrapped: [['card', 'a']], prevented: true }, `<a> on ${platform}`);
  }
});

test('typing keeps the keys: a field, a code editor and canvas text wrap nothing', () => {
  for (const chord of [MAC_DIV, MAC_LINK, WINDOWS_DIV, WINDOWS_LINK]) {
    assert.deepEqual(press(chord, { target: new FakeElement({ field: true }) }), NOTHING, 'in a field');
    // CodeMirror's content and the canvas's text editor are contenteditable.
    assert.deepEqual(press(chord, { target: new FakeElement({ editable: true }) }), NOTHING, 'in editable text');
  }
});

test('nothing wraps where the menu would not act', () => {
  for (const chord of [MAC_DIV, MAC_LINK]) {
    assert.deepEqual(press(chord, { editable: false }), NOTHING, 'a page that cannot be edited');
    assert.deepEqual(press(chord, { selection: undefined }), NOTHING, 'nothing selected');
    assert.deepEqual(press(chord, { selection: 'frontmatter' }), NOTHING, 'the frontmatter');
    assert.deepEqual(press(chord, { defaultPrevented: true }), NOTHING, 'a control answered the key');
    assert.deepEqual(press(chord, { cmsOpen: true }), NOTHING, 'the CMS is open');
  }
});

test('near misses are left to the browser', () => {
  const misses = [
    ['⌘G', { ...MAC_DIV, key: 'g', altKey: false }],
    ['⌘⌥⇧G', { ...MAC_DIV, key: 'G', shiftKey: true }],
  ];
  for (const [name, chord] of misses) {
    assert.deepEqual(press(chord), NOTHING, name);
  }
});
