// The editor's own keyboard shortcuts as one table: what each does, its default keys, and the rules for a person's
// own key (Settings > Shortcuts). The table is what the Settings list shows, what a tooltip names, what the
// application menu's accelerators are built from (electron/app/applicationMenu.ts) and what the canvas frames
// forward (electron/preload/frameShortcutKeys.ts).
//
// The handlers keep reading the default keys they always read. A person's own key is turned into the default press
// before they see it (src/lib/shortcuts/shortcutKeys.ts), and a default key whose shortcut was given another one is
// held back. Why: some twenty listeners read these keys, each with its own guards; translating in one place leaves
// every guard as it is, and a listener added later needs no change to follow a person's keys.
//
// Shortcuts are canonical text (keyPress.ts): `Mod+Shift+A`, where Mod is ⌘ on macOS and Ctrl on Windows and Linux.
// Function keys and punctuation have names here too, which the app SDK's rule leaves out.
import { assert } from '../core/assert';
import { toRecord } from '../core/record';
import { APP_RESERVED_SHORTCUTS } from './appShortcuts';
import { shortcutOfPress, type KeyPress } from './keyPress';

interface ShortcutRow {
  readonly id: string;
  /** The default keys, the first one shown in tooltips. */
  readonly keys: readonly string[];
  /** Who runs it: a key listener in the page, or an application menu item, whose accelerator works wherever focus is. */
  readonly run: 'page' | 'menu';
  /** Whether it also works while a field has the caret. Such a key needs Mod or a function key, so typing is never taken. */
  readonly scope: 'anywhere' | 'outsideFields';
}

export const EDITOR_SHORTCUTS = [
  { id: 'panel.elements', keys: ['Alt+E'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.pages', keys: ['Alt+P'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.navigator', keys: ['Alt+N'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.assets', keys: ['Alt+K'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.cms', keys: ['Alt+D'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.variables', keys: ['Alt+V'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.history', keys: ['Alt+G'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.components', keys: ['Alt+C'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.properties', keys: ['K'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.apps', keys: ['Alt+B'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.code', keys: ['Alt+O'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.files', keys: ['Alt+F'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.selectors', keys: ['Alt+S'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.audits', keys: ['Alt+U'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.projectSettings', keys: ['Alt+Z'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.ai', keys: ['Alt+A'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.secrets', keys: ['Alt+R'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.mcp', keys: ['Alt+M'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.instructions', keys: ['Alt+I'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.agents', keys: ['Alt+Q'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.robots', keys: ['Alt+T'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.sitemap', keys: ['Alt+X'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.fonts', keys: ['Alt+Y'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.redirects', keys: ['Alt+L'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.packages', keys: ['Alt+H'], run: 'page', scope: 'outsideFields' },
  { id: 'panel.config', keys: ['Alt+J'], run: 'page', scope: 'outsideFields' },
  { id: 'edit.undo', keys: ['Mod+Z'], run: 'menu', scope: 'anywhere' },
  { id: 'edit.redo', keys: ['Mod+Shift+Z', 'Mod+Y'], run: 'menu', scope: 'anywhere' },
  { id: 'edit.insert', keys: ['Mod+E', 'Mod+F', 'Mod+K'], run: 'menu', scope: 'anywhere' },
  { id: 'edit.duplicate', keys: ['Mod+D'], run: 'page', scope: 'outsideFields' },
  { id: 'edit.delete', keys: ['Delete', 'Backspace'], run: 'page', scope: 'outsideFields' },
  { id: 'edit.wrapBox', keys: ['Mod+Alt+G'], run: 'page', scope: 'outsideFields' },
  { id: 'edit.wrapLink', keys: ['Mod+Alt+A'], run: 'page', scope: 'outsideFields' },
  { id: 'edit.createComponent', keys: ['Mod+Shift+A'], run: 'page', scope: 'anywhere' },
  { id: 'edit.classField', keys: ['Mod+Enter'], run: 'page', scope: 'anywhere' },
  { id: 'edit.openCode', keys: ['Enter'], run: 'page', scope: 'outsideFields' },
  { id: 'edit.copySelection', keys: ['Mod+Shift+C'], run: 'menu', scope: 'anywhere' },
  // Read by the code editors themselves (src/ui/codeComments/commentKeys.ts), so nothing hears them elsewhere.
  { id: 'code.commentLine', keys: ['Mod+Slash'], run: 'page', scope: 'anywhere' },
  { id: 'code.commentBlock', keys: ['Mod+Shift+Slash'], run: 'page', scope: 'anywhere' },
  { id: 'view.preview', keys: ['Alt+Shift+P'], run: 'page', scope: 'outsideFields' },
  { id: 'view.styleTab', keys: ['S'], run: 'page', scope: 'outsideFields' },
  { id: 'view.settingsTab', keys: ['D'], run: 'page', scope: 'outsideFields' },
  { id: 'view.followCanvas', keys: ['0'], run: 'page', scope: 'outsideFields' },
  { id: 'view.columnGuide', keys: ['Shift+G'], run: 'page', scope: 'outsideFields' },
  { id: 'view.terminal', keys: ['Mod+J'], run: 'page', scope: 'anywhere' },
  { id: 'view.refresh', keys: ['Mod+R'], run: 'menu', scope: 'anywhere' },
  { id: 'view.hardRefresh', keys: ['Mod+Shift+R'], run: 'menu', scope: 'anywhere' },
  { id: 'project.settings', keys: ['Mod+Comma'], run: 'menu', scope: 'anywhere' },
  { id: 'project.open', keys: ['Mod+O'], run: 'menu', scope: 'anywhere' },
  { id: 'project.close', keys: ['Mod+Shift+W'], run: 'menu', scope: 'anywhere' },
  { id: 'project.pull', keys: ['Alt+Shift+G'], run: 'page', scope: 'outsideFields' },
  { id: 'ai.addToChat', keys: ['Mod+L'], run: 'page', scope: 'anywhere' },
  { id: 'ai.screenshot', keys: ['Mod+Shift+S'], run: 'page', scope: 'anywhere' },
] as const satisfies readonly ShortcutRow[];

export type EditorShortcutId = (typeof EDITOR_SHORTCUTS)[number]['id'];
export type EditorShortcut = ShortcutRow & { readonly id: EditorShortcutId };

/** The keys a person chose, by shortcut; one that is absent keeps its defaults. */
export type CustomShortcuts = Readonly<{ [Id in EditorShortcutId]?: string }>;

/**
 * Keys no shortcut can take: the ones every program uses for text (copy, paste, save), the ones the editor reads as
 * plain keys (screen sizes 1 to 9, the arrows, Escape), and the menu's own zoom, window and developer items. On a Mac
 * ⌘C works in a text field only through its menu item, so moving it would break copying text.
 */
export const FIXED_SHORTCUTS: readonly string[] = [
  ...['Mod+A', 'Mod+C', 'Mod+V', 'Mod+X', 'Mod+S', 'Mod+Shift+V'],
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9'],
  ...['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'Tab', 'Shift+Tab', 'Space'],
  ...['Mod+0', 'Mod+Minus', 'Mod+Equal', 'Mod+Shift+Equal', 'F11', 'F12', 'Mod+Shift+I', 'Mod+Alt+I', 'Mod+Alt+R'],
  ...['Mod+H', 'Mod+Alt+H', 'Mod+M', 'Mod+Q', 'Mod+W', 'Alt+F4'],
  ...APP_RESERVED_SHORTCUTS,
];

// Punctuation by its physical key, with the character an Electron accelerator and a label write for it.
const PUNCTUATION: Readonly<Record<string, string>> = {
  Backquote: '`',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Comma: ',',
  Equal: '=',
  Minus: '-',
  Period: '.',
  Quote: "'",
  Semicolon: ';',
  Slash: '/',
};
const FUNCTION_KEY = /^F(?:[1-9]|1[0-9]|2[0-4])$/;
const NAMED_KEYS: readonly string[] = ['Escape', 'Enter', 'Backspace', 'Delete', 'Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const MODIFIERS = ['Mod', 'Alt', 'Shift'] as const;

export function editorShortcut(id: EditorShortcutId): EditorShortcut {
  const found = EDITOR_SHORTCUTS.find((shortcut) => shortcut.id === id);
  assert(found !== undefined, `editorShortcut: ${id} is in the table`);
  return found;
}

function isEditorShortcutId(id: string): id is EditorShortcutId {
  return EDITOR_SHORTCUTS.some((shortcut) => shortcut.id === id);
}

/** A press as canonical text, function keys and punctuation included; undefined for a bare modifier or an unknown key. */
export function chordOfPress(press: KeyPress): string | undefined {
  const known = shortcutOfPress(press);
  if (known !== undefined) {
    return known;
  }
  const name = FUNCTION_KEY.test(press.key) ? press.key : Object.hasOwn(PUNCTUATION, press.code) ? press.code : undefined;
  if (name === undefined) {
    return undefined;
  }
  const held = { Mod: press.metaKey || press.ctrlKey, Alt: press.altKey, Shift: press.shiftKey };
  return [...MODIFIERS.filter((modifier) => held[modifier]), name].join('+');
}

/** Canonical text, or undefined for anything else: a stored or sent key is outside data. */
export function parseChord(input: unknown): string | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  const parts = input.split('+');
  const key = parts.at(-1) ?? '';
  const known = /^[A-Z0-9]$/.test(key) || FUNCTION_KEY.test(key) || NAMED_KEYS.includes(key) || Object.hasOwn(PUNCTUATION, key);
  if (!known) {
    return undefined;
  }
  const held = MODIFIERS.filter((modifier) => parts.slice(0, -1).includes(modifier));
  return [...held, key].join('+') === input ? input : undefined;
}

/** Whether a key fits a shortcut: one that works while typing, or that the menu runs, needs Mod or a function key. */
export function chordFits(id: EditorShortcutId, chord: string): boolean {
  if (editorShortcut(id).scope === 'outsideFields') {
    return true;
  }
  return chord.startsWith('Mod+') || FUNCTION_KEY.test(keyOf(chord));
}

/** The keys a shortcut answers to now: the person's own, or its defaults. */
export function keysInUse(id: EditorShortcutId, custom: CustomShortcuts): readonly string[] {
  const own = custom[id];
  return own === undefined ? editorShortcut(id).keys : [own];
}

/** What holds a key, other than `id` itself: another shortcut, a fixed key, or nothing. */
export type ChordHolder = { readonly kind: 'free' } | { readonly kind: 'fixed' } | { readonly kind: 'shortcut'; readonly id: EditorShortcutId };

export function chordHolder(chord: string, id: EditorShortcutId, custom: CustomShortcuts): ChordHolder {
  if (FIXED_SHORTCUTS.includes(chord)) {
    return { kind: 'fixed' };
  }
  const other = EDITOR_SHORTCUTS.find((shortcut) => shortcut.id !== id && keysInUse(shortcut.id, custom).includes(chord));
  return other === undefined ? { kind: 'free' } : { kind: 'shortcut', id: other.id };
}

/**
 * Stored or sent keys, keeping each entry that still makes sense: a known shortcut, a key it can take, not a fixed one
 * and not one an earlier entry took. One bad entry (an older build's shortcut, a hand edit) never costs the others.
 */
export function parseCustomShortcuts(input: unknown): CustomShortcuts {
  const value = toRecord(input) ?? {};
  const taken = new Set<string>();
  const custom: { [Id in EditorShortcutId]?: string } = {};
  for (const { id } of EDITOR_SHORTCUTS) {
    const chord = parseChord(value[id]);
    if (chord === undefined || !chordFits(id, chord)) {
      continue;
    }
    if (FIXED_SHORTCUTS.includes(chord) || taken.has(chord)) {
      continue;
    }
    taken.add(chord);
    custom[id] = chord;
  }
  return custom;
}

/** What a press means while a person's own keys are in force. */
export type PressMeaning =
  /** Nothing of theirs: the ordinary listeners read it. */
  | { readonly kind: 'ordinary' }
  /** A person's own key for this shortcut. */
  | { readonly kind: 'custom'; readonly id: EditorShortcutId }
  /** A default key whose shortcut has another key now: it must do nothing. */
  | { readonly kind: 'retired' };

export function pressMeaning(press: KeyPress, custom: CustomShortcuts): PressMeaning {
  const chord = chordOfPress(press);
  if (chord === undefined) {
    return { kind: 'ordinary' };
  }
  let retired = false;
  for (const [id, own] of Object.entries(custom)) {
    assert(isEditorShortcutId(id), 'pressMeaning: the keys were parsed');
    if (own === chord) {
      return { kind: 'custom', id };
    }
    retired ||= editorShortcut(id).keys.includes(chord);
  }
  return { kind: retired ? 'retired' : 'ordinary' };
}

/** The press a shortcut's first default key makes, as the platform sends it: what the listeners are handed for a person's own key. */
export function defaultPress(id: EditorShortcutId, platform: NodeJS.Platform): KeyPress {
  const chord = editorShortcut(id).keys[0];
  assert(chord !== undefined, 'defaultPress: every shortcut has a default key');
  const held = chord.split('+').slice(0, -1);
  const key = keyOf(chord);
  const shiftKey = held.includes('Shift');
  const mod = held.includes('Mod');
  const code = /^[A-Z]$/.test(key) ? `Key${key}` : /^[0-9]$/.test(key) ? `Digit${key}` : key;
  const typed = /^[A-Z]$/.test(key) && !shiftKey ? key.toLowerCase() : (PUNCTUATION[key] ?? key);
  return { key: typed, code, metaKey: mod && platform === 'darwin', ctrlKey: mod && platform !== 'darwin', altKey: held.includes('Alt'), shiftKey };
}

/** The key as a tooltip writes it: `⌘⇧A` on macOS, `Ctrl+Shift+A` on Windows and Linux. */
export function chordLabel(chord: string, platform: NodeJS.Platform): string {
  const mac = platform === 'darwin';
  const key = keyOf(chord);
  const glyphs: Readonly<Record<string, string>> = { Mod: '⌘', Alt: '⌥', Shift: '⇧' };
  const words: Readonly<Record<string, string>> = { Mod: 'Ctrl' }; // i18n-ignore: key names are not translated.
  const named: Readonly<Record<string, string>> = {
    ...PUNCTUATION,
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Escape: 'Esc', // i18n-ignore: key names are not translated.
    Delete: mac ? '⌦' : 'Del', // i18n-ignore: key names are not translated.
    ...(mac ? { Backspace: '⌫' } : {}),
  };
  const held = chord.split('+').slice(0, -1);
  const shown = named[key] ?? key;
  return mac ? `${held.map((part) => glyphs[part] ?? part).join('')}${shown}` : [...held.map((part) => words[part] ?? part), shown].join('+');
}

/** The key as an Electron accelerator. */
export function chordAccelerator(chord: string): string {
  const key = keyOf(chord);
  const held = chord.split('+').slice(0, -1);
  return [...held.map((part) => (part === 'Mod' ? 'CmdOrCtrl' : part)), PUNCTUATION[key] ?? key].join('+'); // i18n-ignore: keyboard accelerator.
}

interface FrameShortcut {
  readonly chord: string;
  /** `livePreview`: outside fields, and in the live preview too, where the canvas does not select. */
  readonly scope: 'anywhere' | 'outsideFields' | 'livePreview';
}

/** What a canvas frame needs to know about the person's keys: which to hand to the app, and which defaults do nothing now. */
export interface FrameShortcutKeys {
  readonly forward: readonly FrameShortcut[];
  readonly retired: readonly string[];
}

// These two also work from the live preview, where the canvas does not select (electron/preload/frameDesign.ts).
const LIVE_PREVIEW_SHORTCUTS: readonly EditorShortcutId[] = ['view.preview', 'project.pull'];

export function frameShortcutKeys(custom: CustomShortcuts): FrameShortcutKeys {
  const forward: FrameShortcut[] = [];
  const retired: string[] = [];
  for (const { id, keys, run, scope } of EDITOR_SHORTCUTS) {
    const chord = custom[id];
    if (chord === undefined) {
      continue;
    }
    retired.push(...keys);
    // A menu item's accelerator fires from inside a frame by itself.
    if (run === 'page') {
      forward.push({ chord, scope: LIVE_PREVIEW_SHORTCUTS.includes(id) ? 'livePreview' : scope });
    }
  }
  return { forward, retired };
}

/** The same, read back inside the frame: malformed parts are left out. */
export function parseFrameShortcutKeys(input: unknown): FrameShortcutKeys {
  const value = toRecord(input) ?? {};
  const rows: readonly unknown[] = Array.isArray(value['forward']) ? value['forward'] : [];
  const keys: readonly unknown[] = Array.isArray(value['retired']) ? value['retired'] : [];
  const forward = rows.flatMap((row): readonly FrameShortcut[] => {
    const entry = toRecord(row);
    const chord = parseChord(entry?.['chord']);
    const scope = entry?.['scope'];
    if (chord === undefined) {
      return [];
    }
    return scope === 'anywhere' || scope === 'outsideFields' || scope === 'livePreview' ? [{ chord, scope }] : [];
  });
  return { forward, retired: keys.flatMap((key) => parseChord(key) ?? []) };
}

function keyOf(chord: string): string {
  const key = chord.split('+').at(-1);
  assert(key !== undefined, 'keyOf: a chord has a key');
  return key;
}
