// Goal: while a component instance is given its defaults, the keys that would take that instance out of its
// place are refused when it is the selection, as its element menu refuses them: Delete and Backspace remove it,
// ⌘D duplicates it, ⌘X cuts it, and ⌘⌥G / ⌘⌥A (Ctrl+Alt elsewhere) wrap it in a new element. Every other key,
// including the near misses of those chords, still reaches the app.
// Method: isRootStructureKey, the test useDefaultsKeyboard applies to each key press while the root is selected,
// is fed presses shaped as each platform sends them (macOS Option types "©" and "å", so a wrap chord is named
// by its physical key) and must answer true for exactly the refused keys.
const assert = require('node:assert/strict');
const test = require('node:test');
const load = require('../../helpers/rendererModule');

const { isRootStructureKey } = load('src/features/componentDefaults/useDefaultsKeyboard.ts');

function press({ key, code = '', meta = false, ctrl = false, alt = false, shift = false }) {
  return { key, code, metaKey: meta, ctrlKey: ctrl, altKey: alt, shiftKey: shift };
}

test('the keys that would move, copy away or wrap the root are refused', () => {
  const refused = [
    ['Delete', press({ key: 'Delete' })],
    ['Backspace', press({ key: 'Backspace' })],
    ['⌘D', press({ key: 'd', code: 'KeyD', meta: true })],
    ['Ctrl+D', press({ key: 'd', code: 'KeyD', ctrl: true })],
    ['⌘X', press({ key: 'x', code: 'KeyX', meta: true })],
    ['⌘⌥G', press({ key: '©', code: 'KeyG', meta: true, alt: true })],
    ['⌘⌥A', press({ key: 'å', code: 'KeyA', meta: true, alt: true })],
    ['Ctrl+Alt+G', press({ key: 'g', code: 'KeyG', ctrl: true, alt: true })],
    ['Ctrl+Alt+A', press({ key: 'a', code: 'KeyA', ctrl: true, alt: true })],
    ['⌘[', press({ key: '[', code: 'BracketLeft', meta: true })],
    ['Ctrl+]', press({ key: ']', code: 'BracketRight', ctrl: true })],
  ];
  for (const [name, refusedPress] of refused) {
    assert.equal(isRootStructureKey(refusedPress), true, name);
  }
});

test('every other key reaches the app', () => {
  const allowed = [
    ['⌘C', press({ key: 'c', code: 'KeyC', meta: true })],
    ['⌘V', press({ key: 'v', code: 'KeyV', meta: true })],
    ['D', press({ key: 'd', code: 'KeyD' })],
    ['G', press({ key: 'g', code: 'KeyG' })],
    ['⌥G', press({ key: '©', code: 'KeyG', alt: true })],
    ['⌘G', press({ key: 'g', code: 'KeyG', meta: true })],
    ['⌘⌥⇧G', press({ key: 'G', code: 'KeyG', meta: true, alt: true, shift: true })],
    ['ArrowUp', press({ key: 'ArrowUp', code: 'ArrowUp' })],
  ];
  for (const [name, allowedPress] of allowed) {
    assert.equal(isRootStructureKey(allowedPress), false, name);
  }
});
