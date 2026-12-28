// Whether a person moved the focus to an element with the keyboard, for the tips that show at once on it (TipAnchor, HelpTip).
// `:focus-visible` alone does not answer it: a field one types in matches however it was focused, and any control matches when a
// dialog opened with Enter puts the focus in it. The tip then opened by itself, over the fields below. So the key that moves
// the focus is asked for as well.

const MOVING_KEYS: ReadonlySet<string> = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

// The documents watched, and whether a key is moving the focus in each right now.
const moving = new WeakMap<Document, boolean>();

/** Starts watching `document` for those keys; asking again changes nothing. One listener per document, kept for its life. */
export function watchFocusKeys(document: Document): void {
  if (moving.has(document)) {
    return;
  }
  moving.set(document, false);
  document.addEventListener(
    'keydown',
    (event) => {
      if (MOVING_KEYS.has(event.key)) {
        moving.set(document, true);
        // The focus moves within the key's own task, so whatever is focused later was not reached with this press.
        setTimeout(() => moving.set(document, false), 0);
      }
    },
    { capture: true },
  );
}

/** Whether focus arrived from the keyboard, never from a press, a script or a dialog opening. */
export function keyboardFocus(element: Element): boolean {
  if (moving.get(element.ownerDocument) !== true) {
    return false;
  }
  try {
    return element.matches(':focus-visible');
  } catch {
    return false;
  }
}
