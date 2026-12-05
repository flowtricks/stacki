// How Stacki names a key press, once, for every place that matches shortcuts:
// the editor's own undo and redo (src/app/model/appKeys.ts, Studio's
// useEditorKeys.ts and its canvas forwarding), the shortcuts an app claims or
// forwards (appShortcuts.ts), and the app SDK in every app frame (appSdk.ts
// writes this very function's text into stacki-sdk.js). When two of those named
// a press differently, Ctrl+Z on a German keyboard undid in the canvas and
// redid in an app window (flowtricks/stacki-releases#6).
//
// The rule, in the order shortcutOfPress applies it:
// 1. A key that types a single Latin letter (`key` is a to z) is that letter, so
//    QWERTZ, AZERTY and Dvorak follow the letter printed on the key: German
//    Ctrl+Z (`key: 'z'`, `code: 'KeyY'`) is Mod+Z.
// 2. A digit is read from its physical key (`Digit1`, `Numpad1`), because the
//    digit row types symbols on many layouts: AZERTY types `&` without Shift,
//    and Shift or Option turn `1` into `!` or `⁄`. The reserved app range
//    Mod+Alt+Shift+1 to 9 depends on it.
// 3. A letter key whose `key` is no ASCII character is read from its position
//    (`code`): a Cyrillic or Greek layout (`я` on KeyZ is Z, so Ctrl+Я undoes,
//    as menu accelerators treat it), macOS Option (`˚` on KeyK is K) and dead
//    keys (`Dead` on KeyU is U). A key that types ASCII punctuation is no letter
//    (Dvorak's `;` on KeyZ, AZERTY's `,` on KeyM). Known limit: on a non-US
//    Latin Mac, Option with a moved letter reads by position (German ⌥Z is
//    Alt+Y), because the event no longer carries the printed letter.
// 4. Space and the named keys by `key`; a synthetic press without a code by the
//    digit it types. Anything else (a bare modifier, punctuation) is no shortcut.
//
// The text is canonical: modifiers in the order Mod, Alt, Shift, then the key
// (`Mod+Shift+Z`). Mod is ⌘ on macOS and Ctrl elsewhere, as Electron's CmdOrCtrl.
import { err, ok, type Result } from '../core/result';
import { toRecord } from '../core/record';

/** A key press, as a KeyboardEvent carries it. */
export interface KeyPress {
  readonly key: string;
  readonly code: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

export const KEY_PRESS_LIMITS = {
  /** `key` and `code` are short names (`ArrowRight`, `NumpadDecimal`); 32 leaves room. */
  nameCharsMax: 32,
} as const satisfies Record<string, number>;

/** The step of history each history shortcut asks for, as canonical text. The app SDK forwards the same table. */
export const HISTORY_SHORTCUTS = {
  'Mod+Z': 'undo',
  'Mod+Shift+Z': 'redo',
  'Mod+Y': 'redo',
} as const satisfies Record<string, 'undo' | 'redo'>;
export type HistoryStep = (typeof HISTORY_SHORTCUTS)[keyof typeof HISTORY_SHORTCUTS];

/**
 * A press as canonical shortcut text, or undefined for a key no shortcut uses.
 *
 * Self-contained on purpose: appSdk.ts writes this function's own source into
 * the SDK every app frame runs, so the SDK and the editor cannot name a press
 * differently. It therefore references nothing outside its body and uses only
 * ES2019 syntax (no `?.`, no `??`); test/shared/properties/keyPress.test.ts
 * runs that source in an empty context against the same table.
 */
export function shortcutOfPress(press: KeyPress): string | undefined {
  const namedKeys = ['Escape', 'Enter', 'Backspace', 'Delete', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  let name: string | undefined;
  const letterCode = /^Key([A-Z])$/.exec(press.code);
  const digitCode = /^(?:Digit|Numpad)([0-9])$/.exec(press.code);
  if (/^[A-Za-z]$/.test(press.key)) {
    name = press.key.toUpperCase();
  } else if (digitCode !== null) {
    name = digitCode[1];
  } else if (letterCode !== null && !/^[ -~]$/.test(press.key)) {
    // Only when the key types no ASCII character: Dvorak's `;` on KeyZ is not Z.
    name = letterCode[1];
  } else if (press.key === ' ') {
    name = 'Space'; // i18n-ignore: key name, shown like Cmd and Esc, which stay English.
  } else if (namedKeys.indexOf(press.key) >= 0) {
    name = press.key;
  } else if (/^[0-9]$/.test(press.key)) {
    name = press.key;
  } else {
    return undefined;
  }
  if (name === undefined) {
    return undefined;
  }
  const parts: string[] = [];
  if (press.metaKey || press.ctrlKey) {
    parts.push('Mod');
  }
  if (press.altKey) {
    parts.push('Alt');
  }
  if (press.shiftKey) {
    parts.push('Shift');
  }
  parts.push(name);
  return parts.join('+');
}

/** The history step a press asks for (Mod+Z undo, Mod+Shift+Z and Mod+Y redo), or undefined. */
export function historyStepOfPress(press: KeyPress): HistoryStep | undefined {
  const shortcut = shortcutOfPress(press);
  if (shortcut === undefined) {
    return undefined;
  }
  for (const [text, step] of Object.entries(HISTORY_SHORTCUTS)) {
    if (text === shortcut) {
      return step;
    }
  }
  return undefined;
}

/**
 * A press that crossed a boundary (a frame's message, IPC). `key` is required;
 * `code` may be absent (a replayed press has none) and reads as ''; an absent
 * modifier was not held. Anything else is refused with the field named.
 */
export function parseKeyPress(input: unknown): Result<KeyPress, string> {
  const value = toRecord(input);
  if (value === undefined) {
    return err('A key press is an object');
  }
  const key = value['key'];
  if (typeof key !== 'string') {
    return err('key must be a string');
  }
  if (key.length === 0 || key.length > KEY_PRESS_LIMITS.nameCharsMax) {
    return err(`key is 1 to ${KEY_PRESS_LIMITS.nameCharsMax} characters`);
  }
  // Absent, not null: a JSON null is a malformed press, refused below.
  const code = value['code'] === undefined ? '' : value['code'];
  if (typeof code !== 'string') {
    return err('code must be a string');
  }
  if (code.length > KEY_PRESS_LIMITS.nameCharsMax) {
    return err(`code is at most ${KEY_PRESS_LIMITS.nameCharsMax} characters`);
  }
  const modifiers = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
  for (const modifier of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey'] as const) {
    const held = value[modifier] === undefined ? false : value[modifier];
    if (typeof held !== 'boolean') {
      return err(`${modifier} must be true or false`);
    }
    modifiers[modifier] = held;
  }
  return ok({ key, code, ...modifiers });
}
