// Whether the person is typing right now, so a restart of the preview waits for them (restartScheduler.ts, the
// `typing` hold). Typing is a key pressed within `typingIdleMs` while an editable field has focus: an input, a text
// area, a code editor or anything content-editable. A field merely focused, with nothing typed for a while, does not
// hold a restart: the reload is of the preview frame, which never takes the app's focus, caret or unsent text.
import { assert } from '../../../../shared/core/assert';

export const TYPING_WATCH_LIMITS = {
  /** Keys this recent count as typing. */
  typingIdleMs: 2_000,
} as const satisfies Record<string, number>;

let lastKeyMs = Number.NEGATIVE_INFINITY;
let watching = false;

/** Starts noting key presses. Idempotent; the app calls it once. */
export function watchTyping(now: () => number = Date.now): void {
  if (watching) {
    return;
  }
  watching = true;
  window.addEventListener(
    'keydown',
    () => {
      lastKeyMs = now();
    },
    true,
  );
}

/** Whether `element` takes typed text. */
export function isEditable(element: Element | undefined): boolean {
  if (element === undefined) {
    return false;
  }
  if (element instanceof HTMLTextAreaElement) {
    return !element.readOnly;
  }
  if (element instanceof HTMLInputElement) {
    return !element.readOnly && !NON_TEXT_INPUTS.has(element.type);
  }
  if (element instanceof HTMLElement && element.isContentEditable) {
    return true;
  }
  return false;
}

const NON_TEXT_INPUTS: ReadonlySet<string> = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'file', 'submit', 'reset', 'image']);

/** Whether a key was pressed in an editable field within the last `typingIdleMs`. */
export function typingNow(nowMs: number, focused: Element | undefined = document.activeElement ?? undefined): boolean {
  assert(Number.isFinite(nowMs), 'typingNow: the time is a number');
  if (!isEditable(focused)) {
    return false;
  }
  return nowMs - lastKeyMs < TYPING_WATCH_LIMITS.typingIdleMs;
}
