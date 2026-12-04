// Shows one prop's field in the Settings panel: the field a click on the canvas named by picking the words that prop prints
// (a section's title printed with set:html). The panel may not have that field yet when the pick arrives (the selection of
// its instance follows a message later, and the tab is switching), so it is looked for again on the next frames, a bounded
// number of times. Found, it is scrolled into view and tinted for a moment; the caret stays where it was, so a key the
// person presses next still acts on the canvas selection.
import { assert } from '../../../shared/core/assert';
import './propFieldReveal.css';

/** Frames the field is looked for before the reveal gives up: a selection and a tab switch take two or three. */
export const REVEAL_FRAMES_MAX = 30;
/** How long the tint stays, in milliseconds. */
const REVEAL_TINT_MS = 1200;
const REVEALED_CLASS = 'prop-field-revealed';

// The one reveal in flight: a newer pick replaces it.
let pending = 0;

/** Scrolls the field of prop `name` into view in the shown Settings panel and tints it; nothing when it never appears. */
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
      tint(field);
      return;
    }
    frames += 1;
    if (frames < REVEAL_FRAMES_MAX) {
      requestAnimationFrame(look);
    }
  };
  look();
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

function tint(field: HTMLElement): void {
  field.scrollIntoView({ block: 'nearest' });
  field.classList.remove(REVEALED_CLASS);
  // Read layout so a reveal of the field already tinted starts its fade again.
  void field.offsetWidth;
  field.classList.add(REVEALED_CLASS);
  window.setTimeout(() => field.classList.remove(REVEALED_CLASS), REVEAL_TINT_MS);
  assert(field.classList.contains(REVEALED_CLASS), 'revealPropField: the field is tinted');
}
