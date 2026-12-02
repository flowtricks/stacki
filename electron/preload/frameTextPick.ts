// The one owner of two decisions about words inside a closed component (docs/canvas-selection.md): which words a point
// names, and which words stay picked after the click. frameTextMarks.ts finds the words on the page and draws them; it
// asks here, and nothing else writes the pick. Why one place: the pick used to be reassigned from whatever the last
// redraw happened to find, so any feature that rebuilt the text catalog or patched the page (a save, a content rescan)
// silently threw away the person's click.
//
// The rule for the pick: only the person moves it. A click (another set of words, or none), typing in other words, or the
// selection leaving the instance forgets it. A redraw that cannot find the words does not.

import type { CanvasTextTarget } from '../../shared/properties/canvasText';
import { assert } from '../../shared/core/assert';

export interface TextMatchAt {
  readonly kind: 'text';
  readonly target: CanvasTextTarget;
  readonly element: Element;
  /** The text nodes that read the words; empty for the words being typed in, which the editor's element stands for. */
  readonly nodes: readonly Text[];
}

/** Prop text that can be selected but not typed in: the element that prints it, named by its blocked entry. */
export interface RefusedWords {
  readonly kind: 'refused';
  readonly key: string;
  /** The page instance whose prop prints the words, when the catalog names it. */
  readonly scope: string | undefined;
  readonly element: Element;
}

/** Words the pointer can be on, dashed, hovered and picked: text to type in, or read-only prop text. */
export type Words = TextMatchAt | RefusedWords;

/** The picked words, found again on each redraw by their catalog key and the element clicked. */
export interface WordsPick {
  readonly kind: Words['kind'];
  readonly key: string;
  readonly scope: string | undefined;
  readonly element: Element;
}

export type PickState =
  | { readonly kind: 'none' }
  /** Words of the selected instance. */
  | { readonly kind: 'held'; readonly pick: WordsPick }
  /** Words clicked before the app's selection reached their instance (or their loop copy): it arrives a message later. */
  | { readonly kind: 'awaiting'; readonly pick: WordsPick; readonly scope: string };

export const NO_PICK: PickState = { kind: 'none' };

/** What one redraw can see; the frame answers from the page as it is at that moment. */
export interface PickView {
  /** The words an editor is open on. */
  readonly typing: Words | undefined;
  /** The picked words among the ones now marked. */
  readonly keptAmongMarked: (pick: WordsPick) => Words | undefined;
  /** The clicked words wherever they are, marked or not. */
  readonly clickedAnywhere: (pick: WordsPick) => Words | undefined;
  /** Whether the app's selection names something, and not this instance. A selection naming nothing is no answer. */
  readonly selectsElsewhere: (scope: string) => boolean;
  /** Whether the selection is this instance, in the copy holding the element. */
  readonly selectsCopy: (scope: string, element: Element) => boolean;
}

/** A click names new words, or none: either way it replaces whatever was picked. */
export function pickAfterClick(hit: Words | undefined, selectsCopy: PickView['selectsCopy']): PickState {
  if (hit === undefined) {
    return NO_PICK;
  }
  const pick = pickOf(hit);
  const scope = pick.scope;
  if (scope === undefined || selectsCopy(scope, hit.element)) {
    return { kind: 'held', pick };
  }
  return { kind: 'awaiting', pick, scope };
}

interface Redrawn {
  readonly state: PickState;
  readonly drawn: Words | undefined;
}

function redrawHeld(pick: WordsPick, view: PickView): Redrawn {
  const { scope } = pick;
  // The selection moved to something else: the person has left these words. An empty selection is not that: while a
  // save re-reads the page the app says it selects nothing for a moment, then names the instance again.
  if (scope !== undefined && view.selectsElsewhere(scope)) {
    return { state: NO_PICK, drawn: undefined };
  }
  const found = view.keptAmongMarked(pick);
  if (found !== undefined) {
    return { state: { kind: 'held', pick: pickOf(found) }, drawn: found };
  }
  // Still selected but unreadable just now: a save is rebuilding the catalog (it is briefly empty), or the page is
  // being patched. Words with no instance have nothing to be remembered under.
  return { state: scope === undefined ? NO_PICK : { kind: 'held', pick }, drawn: undefined };
}

/** The pick after one redraw, and the words to draw as picked (none while they cannot be found). */
export function pickAfterRedraw(state: PickState, view: PickView): Redrawn {
  if (view.typing !== undefined) {
    return { state: { kind: 'held', pick: pickOf(view.typing) }, drawn: view.typing };
  }
  switch (state.kind) {
    case 'none':
      return { state, drawn: undefined };
    case 'awaiting':
      // The selection arrived: the words are among the instance's marked ones now.
      return view.selectsCopy(state.scope, state.pick.element) ? redrawHeld(state.pick, view) : { state, drawn: view.clickedAnywhere(state.pick) };
    case 'held':
      return redrawHeld(state.pick, view);
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

export function keyOf(words: Words): string {
  return words.kind === 'text' ? words.target.key : words.key;
}

export function scopeOf(words: Words): string | undefined {
  return words.kind === 'text' ? words.target.scope : words.scope;
}

export function pickOf(words: Words): WordsPick {
  return { kind: words.kind, key: keyOf(words), scope: scopeOf(words), element: words.element };
}

// The same words under two catalogs: a content scan prefixes its refresh counter to a key (`cms:2:`), so a catalog
// republished after a save names them with another number.
export function sameKey(left: string, right: string | undefined): boolean {
  const bare = (key: string) => key.replace(/^cms:\d+:/, '');
  return right !== undefined && bare(left) === bare(right);
}

/** Whether `words` are the ones `pick` names, wherever they are drawn now. */
export function isPickedWords(words: Words, pick: WordsPick): boolean {
  return words.kind === pick.kind && sameKey(keyOf(words), pick.key);
}

/**
 * Of two sets of words that both hold a point, the one the point names. The element the browser hits there decides:
 * words are also reachable from anywhere in their instance (a stretched link lies over a card's words), so where two
 * boxes of one card overlap, the words on top win, and of nested words the innermost.
 */
export function preferredWords<T extends Words>(current: T | undefined, candidate: T, top: Element | undefined): T {
  if (current === undefined) {
    return candidate;
  }
  const onCurrent = top !== undefined && current.element.contains(top);
  const onCandidate = top !== undefined && candidate.element.contains(top);
  if (onCandidate !== onCurrent) {
    return onCandidate ? candidate : current;
  }
  const preferred = current.element.contains(candidate.element) ? candidate : current;
  assert(preferred === current || preferred === candidate, 'One of the two is preferred');
  return preferred;
}
