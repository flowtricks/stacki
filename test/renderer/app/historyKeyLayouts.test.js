// Goal: the editor's own undo and redo keys (appKeys.ts handleHistoryKey) name a
// press by the same rule as app frames (shared/properties/keyPress.ts), so on a
// German, French, Dvorak or Russian keyboard the key that the person reads as Z
// undoes in the editor exactly as it does in an app window
// (flowtricks/stacki-releases#6).
// Method: jsdom for the document; the real handler driven with real
// KeyboardEvents carrying the key and code each layout sends; undo and redo
// record their calls, and each press is also named by the SDK's path
// (forwardedShortcutOf) so the two are compared row by row.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const load = require('../../helpers/rendererModule');

const dom = new JSDOM('<body></body>', { pretendToBeVisual: true });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Element = dom.window.Element;

const { handleHistoryKey } = load('src/app/model/appKeys.ts');
const { forwardedShortcutOf } = load('shared/properties/appShortcuts.ts');

function step(init) {
  const calls = [];
  const event = new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  const handled = handleHistoryKey(event, {
    historyRef: { current: { past: [1], future: [1] } },
    undo: async () => calls.push('undo'),
    redo: async () => calls.push('redo'),
  });
  return { handled, step: calls[0], prevented: event.defaultPrevented };
}

const ROWS = [
  ['US Ctrl+Z', { key: 'z', code: 'KeyZ', ctrlKey: true }, 'undo'],
  ['US ⌘⇧Z', { key: 'z', code: 'KeyZ', metaKey: true, shiftKey: true }, 'redo'],
  ['US Ctrl+Y', { key: 'y', code: 'KeyY', ctrlKey: true }, 'redo'],
  ['German Ctrl+Z', { key: 'z', code: 'KeyY', ctrlKey: true }, 'undo'],
  ['German Ctrl+Y', { key: 'y', code: 'KeyZ', ctrlKey: true }, 'redo'],
  ['German Ctrl+Shift+Z', { key: 'Z', code: 'KeyY', ctrlKey: true, shiftKey: true }, 'redo'],
  ['French ⌘Z', { key: 'z', code: 'KeyW', metaKey: true }, 'undo'],
  ['French ⌘W', { key: 'w', code: 'KeyZ', metaKey: true }, undefined],
  ['Dvorak Ctrl+Z', { key: 'z', code: 'Slash', ctrlKey: true }, 'undo'],
  ['Dvorak Ctrl+;', { key: ';', code: 'KeyZ', ctrlKey: true }, undefined],
  ['Russian Ctrl+Я', { key: 'я', code: 'KeyZ', ctrlKey: true }, 'undo'],
  ['Russian Ctrl+Н', { key: 'н', code: 'KeyY', ctrlKey: true }, 'redo'],
  ['Ctrl+Alt+Z is no history key', { key: 'z', code: 'KeyZ', ctrlKey: true, altKey: true }, undefined],
  ['Z alone', { key: 'z', code: 'KeyZ' }, undefined],
];

test('the editor undoes and redoes by the same name an app frame forwards', () => {
  for (const [label, init, expected] of ROWS) {
    const result = step(init);
    assert.equal(result.step, expected, label);
    assert.equal(result.handled, expected !== undefined, `${label}: handled`);
    assert.equal(result.prevented, expected !== undefined, `${label}: the key goes no further`);
    const press = {
      key: init.key,
      code: init.code,
      metaKey: init.metaKey === true,
      ctrlKey: init.ctrlKey === true,
      altKey: init.altKey === true,
      shiftKey: init.shiftKey === true,
    };
    assert.equal(forwardedShortcutOf(press), expected, `${label}: an app frame forwards the same step`);
  }
});
