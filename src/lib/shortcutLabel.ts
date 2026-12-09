type ShortcutModifier = 'primary' | 'primary-shift' | 'primary-alt';

// Each modifier as a Mac label writes it (glyphs, ⌘ first, as the rest of the app does) and as Windows and Linux do.
const MODIFIER_PREFIXES = {
  primary: { mac: '⌘', other: 'Ctrl+' },
  'primary-shift': { mac: '⌘⇧', other: 'Ctrl+Shift+' },
  'primary-alt': { mac: '⌘⌥', other: 'Ctrl+Alt+' },
} as const satisfies Record<ShortcutModifier, { readonly mac: string; readonly other: string }>;

export function currentDesktopPlatform(): NodeJS.Platform {
  if (typeof window === 'undefined') {
    return 'linux';
  }
  return window.avb?.platform ?? (/Mac|iPhone|iPad/.test(navigator.platform) ? 'darwin' : /Win/.test(navigator.platform) ? 'win32' : 'linux');
}

export function shortcutLabel(key: string, modifier: ShortcutModifier, platform: NodeJS.Platform): string {
  const prefixes = MODIFIER_PREFIXES[modifier];
  return `${platform === 'darwin' ? prefixes.mac : prefixes.other}${key}`;
}

// The modifier glyphs a Mac label is written with, as the names `aria-keyshortcuts` expects.
const GLYPH_MODIFIERS: Readonly<Record<string, string>> = { '⌘': 'Meta', '⌥': 'Alt', '⌃': 'Control', '⇧': 'Shift' };
const GLYPH_KEYS: Readonly<Record<string, string>> = { '⌫': 'Backspace' };
const WORD_KEYS: Readonly<Record<string, string>> = { Ctrl: 'Control', Del: 'Delete' };

/**
 * A shortcut as shown ("⌥E", "⌘⇧D", "Ctrl+C", "⌫") in the form `aria-keyshortcuts` takes ("Alt+E", "Meta+Shift+D", "Control+C",
 * "Backspace"). Why: a screen reader cannot be told to announce a glyph, and the tooltip that shows the glyph is hidden from it,
 * so the element itself must carry the chord in the standard names.
 */
export function ariaKeyShortcuts(display: string): string {
  const parts: string[] = [];
  let rest = display;
  // A chord has a handful of modifiers; the bound keeps a malformed label from looping.
  for (let guard = 0; guard < 8; guard += 1) {
    const modifier = GLYPH_MODIFIERS[rest.charAt(0)];
    if (modifier === undefined) {
      break;
    }
    parts.push(modifier);
    rest = rest.slice(1);
  }
  const tail = rest
    .split('+')
    .map((word) => WORD_KEYS[word] ?? GLYPH_KEYS[word] ?? word)
    .filter((word) => word.length > 0);
  return [...parts, ...tail].join('+');
}

// "Add to chat": ⌘L on a Mac, Ctrl+L elsewhere. Nothing else in the app takes it (the application menu has no L,
// and the code editor's line select is Ctrl+L on a Mac and Alt+L elsewhere, both left alone here).

/** The parts of a key event the shortcut is read from. */
export interface AddToChatKeyEvent {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

export function isAddToChatKey(event: AddToChatKeyEvent, platform: NodeJS.Platform): boolean {
  const primary = platform === 'darwin' ? event.metaKey : event.ctrlKey;
  return primary && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'l';
}
