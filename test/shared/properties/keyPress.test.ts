// Goal: one key press has one name everywhere Stacki matches shortcuts
// (shared/properties/keyPress.ts), whatever the keyboard layout: the editor's
// undo and redo, an app's claims and forwarded keys, and the SDK an app frame
// runs all read German Ctrl+Z as Mod+Z (flowtricks/stacki-releases#6).
// Method: a table of the events real layouts send (US, German QWERTZ, French
// AZERTY with its digit row, Dvorak, Russian, macOS Option, dead keys, Shift and
// Caps Lock) is run through shortcutOfPress, through the very source text the SDK
// embeds (evaluated in an empty context, which also proves that text references
// nothing outside itself), through historyStepOfPress and forwardedShortcutOf,
// and through a claim parsed from the expected text; all must agree. Then the
// boundary parser is given one good press and each bad shape.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { APP_FORWARDED_KEYS, forwardedShortcutOf, parseShortcut, parseShortcutClaims } from '#dist/shared/properties/appShortcuts.js';
import { appSdkSource } from '#dist/shared/properties/appSdk.js';
import { HISTORY_SHORTCUTS, KEY_PRESS_LIMITS, historyStepOfPress, parseKeyPress, shortcutOfPress } from '#dist/shared/properties/keyPress.js';

interface Row {
  readonly layout: string;
  readonly key: string;
  readonly code: string;
  readonly modifiers: readonly ('meta' | 'ctrl' | 'alt' | 'shift')[];
  readonly shortcut: string | undefined;
}

const row = (layout: string, key: string, code: string, modifiers: Row['modifiers'], shortcut: string | undefined): Row => ({
  layout,
  key,
  code,
  modifiers,
  shortcut,
});

const ROWS: readonly Row[] = [
  row('US', 'z', 'KeyZ', ['ctrl'], 'Mod+Z'),
  row('US', 'Z', 'KeyZ', ['meta', 'shift'], 'Mod+Shift+Z'),
  row('US', 'y', 'KeyY', ['ctrl'], 'Mod+Y'),
  row('US Caps Lock', 'Z', 'KeyZ', ['ctrl'], 'Mod+Z'),
  row('German QWERTZ', 'z', 'KeyY', ['ctrl'], 'Mod+Z'),
  row('German QWERTZ', 'Z', 'KeyY', ['ctrl', 'shift'], 'Mod+Shift+Z'),
  row('German QWERTZ', 'y', 'KeyZ', ['ctrl'], 'Mod+Y'),
  row('French AZERTY', 'a', 'KeyQ', ['ctrl'], 'Mod+A'),
  row('French AZERTY', 'q', 'KeyA', ['ctrl'], 'Mod+Q'),
  row('French AZERTY', 'z', 'KeyW', ['meta'], 'Mod+Z'),
  row('French AZERTY', 'w', 'KeyZ', ['meta'], 'Mod+W'),
  row('French AZERTY', 'm', 'Semicolon', ['ctrl'], 'Mod+M'),
  row('French AZERTY', ',', 'KeyM', ['ctrl'], undefined),
  // The digit row types symbols without Shift and digits with it; either way the digit is the key's.
  row('French AZERTY', '&', 'Digit1', ['ctrl'], 'Mod+1'),
  row('French AZERTY', '1', 'Digit1', ['ctrl', 'alt', 'shift'], 'Mod+Alt+Shift+1'),
  row('French AZERTY', 'é', 'Digit2', [], '2'),
  row('Dvorak', 'z', 'Slash', ['ctrl'], 'Mod+Z'),
  row('Dvorak', 's', 'Semicolon', ['meta'], 'Mod+S'),
  row('Dvorak', ';', 'KeyZ', ['ctrl'], undefined),
  row('Russian', 'я', 'KeyZ', ['ctrl'], 'Mod+Z'),
  row('Russian', 'Я', 'KeyZ', ['ctrl', 'shift'], 'Mod+Shift+Z'),
  row('Russian', 'н', 'KeyY', ['ctrl'], 'Mod+Y'),
  row('Greek', 'ζ', 'KeyZ', ['ctrl'], 'Mod+Z'),
  row('macOS Option', '˚', 'KeyK', ['meta', 'alt'], 'Mod+Alt+K'),
  row('macOS Option', 'Ω', 'KeyZ', ['meta', 'alt'], 'Mod+Alt+Z'),
  row('macOS Option', '⁄', 'Digit1', ['meta', 'alt', 'shift'], 'Mod+Alt+Shift+1'),
  row('US Shift digit', '!', 'Digit1', ['meta', 'shift'], 'Mod+Shift+1'),
  row('Numpad', '7', 'Numpad7', ['ctrl'], 'Mod+7'),
  row('dead key', 'Dead', 'KeyU', ['alt'], 'Alt+U'),
  row('named', 'Escape', 'Escape', [], 'Escape'),
  row('named', ' ', 'Space', ['ctrl'], 'Mod+Space'),
  row('named', 'ArrowUp', 'ArrowUp', ['shift'], 'Shift+ArrowUp'),
  row('synthetic, no code', 'z', '', ['meta'], 'Mod+Z'),
  row('synthetic, no code', '3', '', ['ctrl'], 'Mod+3'),
  row('bare modifier', 'Shift', 'ShiftLeft', ['shift'], undefined),
  row('punctuation', ',', 'Comma', ['ctrl'], undefined),
  row('French AZERTY punctuation', 'ù', 'Quote', ['ctrl'], undefined),
];

function pressOf(entry: Row) {
  return {
    key: entry.key,
    code: entry.code,
    metaKey: entry.modifiers.includes('meta'),
    ctrlKey: entry.modifiers.includes('ctrl'),
    altKey: entry.modifiers.includes('alt'),
    shiftKey: entry.modifiers.includes('shift'),
  };
}

// The SDK's copy, evaluated where nothing but the language's built-ins exists.
const sdkShortcutOfPress: unknown = vm.runInNewContext(`(${shortcutOfPress.toString()})`, {});
assert.equal(typeof sdkShortcutOfPress, 'function');
function sdkName(press: ReturnType<typeof pressOf>): unknown {
  assert.ok(typeof sdkShortcutOfPress === 'function');
  return Reflect.apply(sdkShortcutOfPress, undefined, [press]);
}

test('every layout names a press as the printed letter, the digit key or the named key', () => {
  for (const entry of ROWS) {
    const label = `${entry.layout}: key ${JSON.stringify(entry.key)}, code ${entry.code}`;
    const press = pressOf(entry);
    assert.equal(shortcutOfPress(press), entry.shortcut, label);
    assert.equal(sdkName(press), entry.shortcut, `${label}, as the SDK names it`);
  }
});

test('the editor history, the forwarded keys and claims agree with the name', () => {
  for (const entry of ROWS) {
    const label = `${entry.layout}: key ${JSON.stringify(entry.key)}, code ${entry.code}`;
    const press = pressOf(entry);
    const step = entry.shortcut === undefined ? undefined : Object.entries(HISTORY_SHORTCUTS).find(([text]) => text === entry.shortcut)?.[1];
    assert.equal(historyStepOfPress(press), step, label);
    assert.equal(forwardedShortcutOf(press), entry.shortcut === undefined ? undefined : APP_FORWARDED_KEYS[entry.shortcut], label);
    if (entry.shortcut !== undefined) {
      // An app claims the shortcut as it writes it; the press it hears is that claim.
      assert.deepEqual(parseShortcutClaims([entry.shortcut.toLowerCase()]), [shortcutOfPress(press)], label);
    }
  }
  // The issue's two presses, spelled out.
  assert.equal(historyStepOfPress(pressOf(row('German QWERTZ', 'z', 'KeyY', ['ctrl'], 'Mod+Z'))), 'undo');
  assert.equal(historyStepOfPress(pressOf(row('German QWERTZ', 'y', 'KeyZ', ['ctrl'], 'Mod+Y'))), 'redo');
  assert.equal(historyStepOfPress(pressOf(row('US', 'z', 'KeyZ', ['ctrl', 'alt'], 'Mod+Alt+Z'))), undefined, 'Alt is no history key');
  assert.equal(historyStepOfPress(pressOf(row('US', 'Y', 'KeyY', ['ctrl', 'shift'], 'Mod+Shift+Y'))), undefined);
});

test('every named key a shortcut may use is read back from its press', () => {
  for (const name of ['Escape', 'Enter', 'Backspace', 'Delete', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(shortcutOfPress({ key: name, code: name, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }), parseShortcut(name), name);
  }
  assert.equal(shortcutOfPress({ key: ' ', code: 'Space', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false }), parseShortcut('space'));
});

test('the SDK embeds the shared function, not a copy of its own', () => {
  const sdk = appSdkSource();
  assert.ok(sdk.includes(shortcutOfPress.toString()), 'the SDK carries keyPress.ts shortcutOfPress verbatim');
  assert.ok(!/\/\^Key\(\[A-Z\]\)\$\/\.exec\(code\)/.test(sdk.replace(shortcutOfPress.toString(), '')), 'no second reading of code outside it');
});

// A press as it arrives on the wire, where JSON's null is a value a sender may put in.
function wire(json: string): unknown {
  const value: unknown = JSON.parse(json);
  return value;
}

test('a press from a boundary is parsed: one good shape, each bad one refused', () => {
  assert.deepEqual(parseKeyPress({ key: 'z', code: 'KeyY', ctrlKey: true }), {
    ok: true,
    value: { key: 'z', code: 'KeyY', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
  });
  assert.deepEqual(parseKeyPress({ key: 'Escape' }), {
    ok: true,
    value: { key: 'Escape', code: '', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
  });
  const bad: ReadonlyArray<readonly [unknown, RegExp]> = [
    [undefined, /is an object/],
    ['z', /is an object/],
    [['z'], /is an object/],
    [{}, /key must be a string/],
    [{ key: 7 }, /key must be a string/],
    [{ key: '' }, /key is 1 to 32/],
    [{ key: 'x'.repeat(KEY_PRESS_LIMITS.nameCharsMax + 1) }, /key is 1 to 32/],
    [{ key: 'z', code: 5 }, /code must be a string/],
    [wire('{"key":"z","code":null}'), /code must be a string/],
    [{ key: 'z', code: 'K'.repeat(KEY_PRESS_LIMITS.nameCharsMax + 1) }, /code is at most 32/],
    [{ key: 'z', ctrlKey: 'yes' }, /ctrlKey must be true or false/],
    [{ key: 'z', metaKey: 1 }, /metaKey must be true or false/],
    [wire('{"key":"z","shiftKey":null}'), /shiftKey must be true or false/],
    [{ key: 'z', altKey: {} }, /altKey must be true or false/],
  ];
  for (const [input, message] of bad) {
    const parsed = parseKeyPress(input);
    assert.equal(parsed.ok, false, JSON.stringify(input));
    if (!parsed.ok) {
      assert.match(parsed.error, message, JSON.stringify(input));
    }
  }
  // At the bound exactly, the press still parses: the limit is inclusive.
  assert.equal(parseKeyPress({ key: 'x'.repeat(KEY_PRESS_LIMITS.nameCharsMax), code: 'K'.repeat(KEY_PRESS_LIMITS.nameCharsMax) }).ok, true);
});
