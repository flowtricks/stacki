// Goal: ⌘⌥G wraps the selection in a div and ⌘⌥A in an <a> (Ctrl+Alt+G and Ctrl+Alt+A
// elsewhere), the chords Webflow gives Wrap in → Box and Link block. One table in
// src/editor/wrapShortcuts.ts names them for the key handler, the canvas replay, the
// defaults canvas's guard and the element menu's tooltip, so these pin that table.
// Method: wrapTagOfPress is fed key presses shaped as each platform sends them (macOS
// Option turns G into "©" and A into "å", so the letter comes from the physical key),
// and the near misses that belong to other shortcuts must read as no wrap. The press
// the app replays from the canvas is read back through the same matcher, and the labels
// are checked in both platforms' forms and as aria-keyshortcuts names. Last, no wrap
// chord may sit on the history keys or the range reserved for apps.
const assert = require('node:assert/strict');
const test = require('node:test');
const load = require('../../helpers/rendererModule');

const { WRAP_SHORTCUTS, isWrapShortcut, wrapShortcutLabel, wrapShortcutPress, wrapTagOfPress } = load('src/editor/wrapShortcuts.ts');
const { ariaKeyShortcuts } = load('src/lib/shortcutLabel.ts');
const { HISTORY_SHORTCUTS } = load('shared/properties/keyPress.ts');
const { APP_RESERVED_SHORTCUTS } = load('shared/properties/appShortcuts.ts');

function press({ key, code, meta = false, ctrl = false, alt = false, shift = false }) {
  return { key, code, metaKey: meta, ctrlKey: ctrl, altKey: alt, shiftKey: shift };
}

test('the table holds exactly the two Webflow chords', () => {
  assert.deepEqual({ ...WRAP_SHORTCUTS }, { 'Mod+Alt+G': 'div', 'Mod+Alt+A': 'a' });
});

test('macOS ⌘⌥G and ⌘⌥A wrap, read from the physical key Option changed', () => {
  assert.equal(wrapTagOfPress(press({ key: '©', code: 'KeyG', meta: true, alt: true })), 'div');
  assert.equal(wrapTagOfPress(press({ key: 'å', code: 'KeyA', meta: true, alt: true })), 'a');
});

test('Windows and Linux Ctrl+Alt+G and Ctrl+Alt+A wrap', () => {
  assert.equal(wrapTagOfPress(press({ key: 'g', code: 'KeyG', ctrl: true, alt: true })), 'div');
  assert.equal(wrapTagOfPress(press({ key: 'a', code: 'KeyA', ctrl: true, alt: true })), 'a');
});

test('the chords of other shortcuts are no wrap', () => {
  const misses = [
    ['⌘G', press({ key: 'g', code: 'KeyG', meta: true })],
    ['⌥G opens History on the rail', press({ key: '©', code: 'KeyG', alt: true })],
    ['⌥A opens the AI chat on the rail', press({ key: 'å', code: 'KeyA', alt: true })],
    ['⌘⌥⇧G', press({ key: 'G', code: 'KeyG', meta: true, alt: true, shift: true })],
    ['⌘⇧A makes a component', press({ key: 'a', code: 'KeyA', meta: true, shift: true })],
    ['⌘⌥Z', press({ key: 'Ω', code: 'KeyZ', meta: true, alt: true })],
    ['plain G', press({ key: 'g', code: 'KeyG' })],
  ];
  for (const [name, miss] of misses) {
    assert.equal(wrapTagOfPress(miss), undefined, name);
  }
});

test('the press replayed from the canvas reads back as its own wrap, with the platform modifier', () => {
  for (const [shortcut, tag] of Object.entries(WRAP_SHORTCUTS)) {
    const mac = wrapShortcutPress(shortcut, 'darwin');
    assert.equal(mac.metaKey, true, `${shortcut} holds ⌘ on a Mac`);
    assert.equal(mac.ctrlKey, false, `${shortcut} holds no Ctrl on a Mac`);
    const windows = wrapShortcutPress(shortcut, 'win32');
    assert.equal(windows.ctrlKey, true, `${shortcut} holds Ctrl on Windows`);
    assert.equal(windows.metaKey, false, `${shortcut} holds no Windows key`);
    for (const replayed of [mac, windows]) {
      assert.equal(replayed.altKey, true, `${shortcut} holds Alt`);
      assert.equal(replayed.shiftKey, false, `${shortcut} holds no Shift`);
      assert.equal(wrapTagOfPress(replayed), tag, shortcut);
    }
  }
});

test('only the table chords are wrap shortcuts', () => {
  assert.equal(isWrapShortcut('Mod+Alt+G'), true);
  assert.equal(isWrapShortcut('Mod+Alt+A'), true);
  for (const other of ['Mod+Alt+Z', 'Mod+G', 'Alt+G', 'Mod+Alt+Shift+G', '', 'toString', 'constructor']) {
    assert.equal(isWrapShortcut(other), false, other);
  }
});

test('labels name the chord in each platform form and in aria names', () => {
  assert.equal(wrapShortcutLabel('div', 'darwin'), '⌘⌥G');
  assert.equal(wrapShortcutLabel('a', 'darwin'), '⌘⌥A');
  assert.equal(wrapShortcutLabel('div', 'win32'), 'Ctrl+Alt+G');
  assert.equal(wrapShortcutLabel('a', 'linux'), 'Ctrl+Alt+A');
  assert.equal(ariaKeyShortcuts(wrapShortcutLabel('div', 'darwin')), 'Meta+Alt+G');
  assert.equal(ariaKeyShortcuts(wrapShortcutLabel('a', 'win32')), 'Control+Alt+A');
});

test('no wrap chord sits on the history keys or the app command range', () => {
  for (const shortcut of Object.keys(WRAP_SHORTCUTS)) {
    assert.equal(Object.hasOwn(HISTORY_SHORTCUTS, shortcut), false, `${shortcut} is no history key`);
    assert.equal(APP_RESERVED_SHORTCUTS.includes(shortcut), false, `${shortcut} is outside the app range`);
  }
});
