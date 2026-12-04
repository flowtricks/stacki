// Shows one prop's field in the Settings panel: the field a click on the canvas named by picking the words that prop prints
// (a section's title printed with set:html). The panel may not have that field yet when the pick arrives (the selection of
// its instance follows a message later, and the tab is switching), so it is looked for again on the next frames, a bounded
// number of times. Found, it is scrolled into view and its input box takes the app's blue focus ring for a moment, the ring
// keyboard focus draws, then fades; a click anywhere ends it sooner. Real focus is never moved: the caret stays where it was,
// so Delete and the other keys still act on the canvas selection until the person clicks the field.
import { assert } from '../../../shared/core/assert';
import './propFieldReveal.css';

/**
 * Frames the field is looked for before the reveal gives up, about two seconds: the first selection after the app opens
 * mounts the whole Settings panel, which can take most of a second on a large page.
 */
export const REVEAL_FRAMES_MAX = 120;
const REVEAL_FRAME_MS = 16;
/** How long the ring stays before it fades, in milliseconds. */
export const REVEAL_RING_MS = 1500;
/** How long the fade takes: the animation in propFieldReveal.css. */
const REVEAL_FADE_MS = 400;
export const RINGED_CLASS = 'prop-field-ringed';
const FADING_CLASS = 'is-fading';

// The input box a field shows: a rich or multi-line editor is ringed whole, a plain field its own input. The first match wins.
const INPUT_BOX = '.rich-content, .bind-input, .cm-editor, textarea, input:not([type="hidden"]), [contenteditable="true"], [role="combobox"]';

// The one reveal in flight, and how to end its ring: a newer pick replaces it.
let pending = 0;
let endRing: (() => void) | undefined;

/** Scrolls the field of prop `name` into view in the shown Settings panel and rings its input box; nothing when it never appears. */
export function revealPropField(name: string, root: ParentNode = document): void {
  assert(name.length > 0, 'revealPropField: a prop has a name');
  pending += 1;
  const ticket = pending;
  let frames = 0;
  const look = (): void => {
    if (ticket !== pending) {
      return;
    }
    const field = shownField(root, name);
    if (field !== undefined) {
      ring(field);
      return;
    }
    frames += 1;
    // A timer, not an animation frame: a window in the background runs no frames, and the field must still be found there.
    if (frames < REVEAL_FRAMES_MAX) {
      window.setTimeout(look, REVEAL_FRAME_MS);
    }
  };
  look();
}

/** Ends the ring now: a click on the canvas, which keeps the window's focus in its frame, says nothing to this window. */
export function endPropFieldReveal(): void {
  pending += 1;
  endRing?.();
}

/** The field of prop `name` that is on screen (the hidden kept panel holds a copy that is not), or undefined. */
export function shownField(root: ParentNode, name: string): HTMLElement | undefined {
  for (const label of Array.from(root.querySelectorAll<HTMLElement>('label[data-prop-name]'))) {
    if (label.dataset['propName'] !== name || label.getClientRects().length === 0) {
      continue;
    }
    const field = label.closest<HTMLElement>('.props-field') ?? label.parentElement ?? undefined;
    if (field !== undefined) {
      return field;
    }
  }
  return undefined;
}

/** The element a field's ring is drawn on: its input box, or the field itself when it shows none. */
export function inputBoxOf(field: HTMLElement): HTMLElement {
  return field.querySelector<HTMLElement>(INPUT_BOX) ?? field;
}

function ring(field: HTMLElement): void {
  endRing?.();
  const box = inputBoxOf(field);
  field.scrollIntoView({ block: 'nearest' });
  box.classList.remove(FADING_CLASS);
  box.classList.add(RINGED_CLASS);
  const view = box.ownerDocument.defaultView ?? window;
  let timer = 0;
  // A click anywhere in the app ends the ring at once. A click on the canvas never reaches this window (the frame takes it, and
  // the very click that picked moves the window's focus into the frame), so the canvas ends it through endPropFieldReveal.
  const end = (): void => {
    view.clearTimeout(timer);
    view.removeEventListener('pointerdown', end, true);
    box.classList.remove(RINGED_CLASS, FADING_CLASS);
    if (endRing === end) {
      endRing = undefined;
    }
  };
  // Its time up, the ring fades, then goes.
  timer = view.setTimeout(() => {
    box.classList.add(FADING_CLASS);
    timer = view.setTimeout(end, REVEAL_FADE_MS);
  }, REVEAL_RING_MS);
  view.addEventListener('pointerdown', end, true);
  endRing = end;
  assert(box.classList.contains(RINGED_CLASS), 'revealPropField: the input box is ringed');
}
