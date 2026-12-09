// The keys for the element menu's Wrap in: ⌘⌥G wraps the selection in a div and ⌘⌥A in an <a>
// (Ctrl+Alt+G and Ctrl+Alt+A elsewhere). They are the chords Webflow gives Wrap in → Box and
// Link block, so a person who builds there keeps the habit here.
//
// Nothing else in the app takes them: the rail's ⌥G (History) and ⌥A (AI chat) refuse ⌘ or
// Ctrl, and the code editor's ⌘⌥G (Go to line) stays its own because the app's keys are ignored
// in fields. The key handler (src/app/model/appKeys.ts), the canvas replay (appNodeEdits.ts),
// the defaults canvas's guard (useDefaultsKeyboard.ts) and the menu's tooltip all read this
// table. The canvas frame cannot import it (electron/preload/frameDesign.ts imports nothing),
// so it writes the two keys out and test/electron/preload/frameDesign.test.js holds them to it.
import { assert } from '../../shared/core/assert';
import { shortcutOfPress, type KeyPress } from '../../shared/properties/keyPress';
import { shortcutLabel } from '../lib/shortcutLabel';
import type { WrapperTag } from './wrapRules';

/** Each wrap chord, as canonical shortcut text (shared/properties/keyPress.ts), and the wrapper it writes. */
export const WRAP_SHORTCUTS = {
  'Mod+Alt+G': 'div',
  'Mod+Alt+A': 'a',
} as const satisfies Record<string, WrapperTag>;
export type WrapShortcut = keyof typeof WRAP_SHORTCUTS;

// i18n-ignore: the canonical modifier text every wrap chord starts with; key names are not translated.
const WRAP_PREFIX = 'Mod+Alt+';

/** Whether text names a wrap chord. Own keys only, so `toString` and its kin are none. */
export function isWrapShortcut(text: string): text is WrapShortcut {
  return Object.keys(WRAP_SHORTCUTS).includes(text);
}

/** The wrapper a key press asks for, or undefined for any press that is not a wrap chord. */
export function wrapTagOfPress(press: KeyPress): WrapperTag | undefined {
  const shortcut = shortcutOfPress(press);
  if (shortcut === undefined) {
    return undefined;
  }
  if (isWrapShortcut(shortcut)) {
    // The canonical text is only this for a press that holds both modifiers.
    assert(press.altKey, 'wrapTagOfPress: a wrap chord holds Alt');
    assert(press.metaKey || press.ctrlKey, 'wrapTagOfPress: a wrap chord holds ⌘ or Ctrl');
    return WRAP_SHORTCUTS[shortcut];
  }
  return undefined;
}

/** The chord for a wrapper as the platform writes it: "⌘⌥G" on a Mac, "Ctrl+Alt+G" elsewhere. */
export function wrapShortcutLabel(tag: WrapperTag, platform: NodeJS.Platform): string {
  const entry = Object.entries(WRAP_SHORTCUTS).find(([, wrapper]) => wrapper === tag);
  assert(entry !== undefined, `wrapShortcutLabel: ${tag} has a chord`);
  const letter = wrapLetter(entry[0]);
  return shortcutLabel(letter, 'primary-alt', platform);
}

/**
 * The press the app replays for a chord the canvas forwarded, as the platform sends it (⌘ on a Mac, Ctrl
 * elsewhere), so the one key handler and the defaults canvas's guard decide what it does.
 */
export function wrapShortcutPress(shortcut: WrapShortcut, platform: NodeJS.Platform): KeyPress {
  const letter = wrapLetter(shortcut);
  const mac = platform === 'darwin';
  const press = { key: letter.toLowerCase(), code: `Key${letter}`, metaKey: mac, ctrlKey: !mac, altKey: true, shiftKey: false };
  assert(wrapTagOfPress(press) === WRAP_SHORTCUTS[shortcut], 'wrapShortcutPress: the replayed press reads back as its own chord');
  return press;
}

// The letter a chord ends in: "Mod+Alt+G" is G.
function wrapLetter(shortcut: string): string {
  assert(shortcut.startsWith(WRAP_PREFIX), `wrapLetter: ${shortcut} starts with ${WRAP_PREFIX}`);
  const letter = shortcut.slice(WRAP_PREFIX.length);
  assert(/^[A-Z]$/.test(letter), `wrapLetter: ${shortcut} ends in one capital letter`);
  return letter;
}
