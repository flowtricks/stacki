import { record } from '../../shared/validation';
import { railActionOf } from '../../../vendor/stacki/src/app/railShortcuts';
import { isReservedShortcut, shortcutOfPress } from '../../../vendor/stacki/shared/properties/appShortcuts';
import { historyStepOfPress, parseKeyPress, type HistoryStep } from '../../../vendor/stacki/shared/properties/keyPress';
const keys = new Set([
  'z',
  'y',
  'c',
  'd',
  'v',
  'f',
  'e',
  // ⇧G shows or hides the column guide (guideSettings.ts).
  'g',
  'backspace',
  'delete',
  // S switches the right panel to Style; D (above) to Settings, as on Desktop (inspectorTabKeys.ts).
  's',
  // The device keys, one per toolbar position (usePreviewSizing useDeviceShortcuts); sent by
  // their own listener below, in both canvas modes and from the preview mode.
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  'escape',
  'enter',
  // The Navigator's arrows: ↑ parent, ↓ first child, ← → siblings (navigatorArrows.ts).
  'arrowup',
  'arrowdown',
  'arrowleft',
  'arrowright',
]);
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const DEVICE_KEY = /^[1-9]$/;
export function forwardPreviewKeys(post: (message: unknown) => void, interactive: () => boolean) {
  // The app command range (APP_RESERVED_SHORTCUTS, ⌘⌥⇧1 to 9), as Desktop's canvas forwards it
  // (frameDesign.ts forwardShortcut): the editor's own listener (AppsHost.tsx) never sees a key
  // pressed in here, so an app's command would not run while the canvas has focus. Forwarded in
  // both canvas modes and from fields, as Desktop does: no Stacki shortcut or typed text uses it.
  // The message is Desktop's, so one parser (previewMessages.ts) reads it in both editors.
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.isComposing) {
        return;
      }
      const shortcut = shortcutOfPress(event);
      if (shortcut === undefined) {
        return;
      }
      if (isReservedShortcut(shortcut)) {
        event.preventDefault();
        post({ type: 'avb:shortcut', name: 'appCommand', shortcut });
      }
    },
    true,
  );
  // The rail's panel chords (railShortcuts.ts), as Desktop's canvas forwards them: Option and a letter, in
  // select mode only. A field in the page, or the canvas's text editor, keeps them to type.
  window.addEventListener(
    'keydown',
    (event) => {
      if (interactive() || event.isComposing || keyInField(event.target)) {
        return;
      }
      if (!isPanelChord(event)) {
        return;
      }
      event.preventDefault();
      post({ type: 'studio:key', key: event.key, code: event.code, altKey: true });
    },
    true,
  );
  // Arrow keys, as Desktop's canvas forwards them (frameDesign.ts forwardShortcut): a click on
  // the canvas puts keyboard focus in here, so without this they scroll the page instead of
  // moving the selection. Caught on the way down, before the page's own handlers, and in both
  // canvas modes, so a page carousel in interact mode does not take them either. A field in the
  // page, or the canvas's own text editor, keeps them for its caret.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!ARROWS.has(event.key)) {
        return;
      }
      if (interactive() || event.isComposing) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
        return;
      }
      if (keyInField(event.target)) {
        return;
      }
      event.preventDefault();
      post({ type: 'studio:key', key: event.key, ctrlKey: false, metaKey: false, shiftKey: false });
    },
    true,
  );
  // The device keys 1 to 9, as Desktop's frame forwards them (frameDesign.ts forwardShortcut): a
  // click in the page puts keyboard focus in here, and the preview mode draws no toolbar, so the
  // editor's listener never sees them otherwise. Sent from select mode, interact mode and the
  // preview mode alike, and left to the page too (no preventDefault); a field keeps its digits.
  window.addEventListener(
    'keydown',
    (event) => {
      if (!isDeviceKey(event)) {
        return;
      }
      if (keyInField(event.target)) {
        return;
      }
      post({ type: 'studio:key', key: event.key, ctrlKey: false, metaKey: false, shiftKey: false });
    },
    true,
  );
  document.addEventListener('keydown', (event) => {
    if (ARROWS.has(event.key)) {
      return; // Forwarded above.
    }
    if (DEVICE_KEY.test(event.key)) {
      return; // Forwarded above.
    }
    // Undo and redo are named by the editor's one rule (keyPress.ts) and replayed as the letter it read:
    // German Ctrl+Z types z on KeyY, Russian Ctrl+Я types я on KeyZ, and both undo, as in Desktop's canvas.
    const step = historyStepOfPress(event);
    const key = step === undefined ? event.key : historyLetter(step, event.shiftKey);
    const insert = (event.metaKey || event.ctrlKey) && ['f', 'e'].includes(key.toLowerCase());
    if (
      event.defaultPrevented ||
      event.isComposing ||
      (event.target instanceof Element && event.target.closest('#studio-live-cursors')) ||
      interactive() ||
      !keys.has(key.toLowerCase()) ||
      (['f', 'e'].includes(key.toLowerCase()) && !insert) ||
      event.altKey ||
      (!insert && event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable=true], [contenteditable=plaintext-only]'))
    ) {
      return;
    }
    event.preventDefault();
    post({
      type: 'studio:key',
      key,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
    });
  });
}
// The letter a history step is replayed as, which the editor's listener names back to the same step: Mod+Z and
// Mod+Shift+Z are z, Mod+Y is y.
function historyLetter(step: HistoryStep, shift: boolean): string {
  if (step === 'redo') {
    return shift ? 'z' : 'y';
  }
  return 'z';
}
function isPanelChord(event: Pick<KeyboardEvent, 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'key' | 'code'>): boolean {
  return event.altKey && railActionOf(event) !== undefined;
}
export function receivePreviewKey(input: unknown) {
  const value = record(input);
  if (value['altKey'] === true) {
    receivePanelChord(value);
    return;
  }
  // The frame's message is a press from outside the editor: parsed, and a malformed one dropped.
  const parsed = parseKeyPress(value);
  if (!parsed.ok) {
    return;
  }
  const press = parsed.value;
  if (!keys.has(press.key.toLowerCase())) {
    return;
  }
  window.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: press.key,
      ctrlKey: press.ctrlKey,
      metaKey: press.metaKey,
      shiftKey: press.shiftKey,
      cancelable: true,
    }),
  );
}

// A forwarded panel chord, replayed for the rail's listener (EditorRail.tsx); any other ⌥ press is dropped.
function receivePanelChord(value: Readonly<Record<string, unknown>>): void {
  const code = value['code'];
  if (typeof code !== 'string') {
    return;
  }
  const press = { key: '', code, altKey: true, shiftKey: false, metaKey: false, ctrlKey: false };
  if (isPanelChord(press)) {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, altKey: true, cancelable: true }));
  }
}

/** A device key sent from the preview mode's frame: the editor replays it as it does the canvas's. */
export function receivePreviewDeviceKey(input: unknown) {
  const value = record(input);
  if (typeof value['key'] === 'string' && DEVICE_KEY.test(value['key'])) {
    receivePreviewKey(value);
  }
}

// A digit 1 to 9 with no modifier. Shift is ruled out by the key itself (it makes "!" of "1" on
// most layouts), so a key that still reads as a digit is the plain one.
function isDeviceKey(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) {
    return false;
  }
  return DEVICE_KEY.test(event.key);
}

// A field in the page, or the canvas's text editor (contenteditable), types with the key.
function keyInField(target: EventTarget | null): boolean {
  if (target instanceof Element) {
    if (target.closest('#studio-live-cursors')) {
      return true;
    }
    return target.closest('input, textarea, select, [contenteditable=true], [contenteditable=""], [contenteditable=plaintext-only]') !== null;
  }
  return false;
}
