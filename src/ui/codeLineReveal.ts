// Revealing one line of a file in the code window, as a "Used in" row (Settings > Packages) asks: the line scrolled to
// the middle of the view, the cursor on the token (the import's specifier, a part's name), and the whole line given a
// clear fill that fades out after LINE_REVEAL_MS. Owner, 2026-12-02: the old go-to left a faint selection near the top
// edge, which read as nothing happening. A line band, not a selection: nothing stays selected, typing is never caught
// by it, and an edit ends it. With reduced motion the band does not fade: it shows, still, and is taken away.
//
// Kept apart from CodeEditor so it can be unified with the setting-trace reveal (branch feat/open-as-code-trace,
// src/ui/codeRevealFlash.ts) at integration: both band lines through one StateField and a timer.
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { assert } from '../../shared/core/assert';

/** How long the band shows; the fade ends inside it. */
export const LINE_REVEAL_MS = 1500;

/** The class the revealed line carries while it is banded: `-fade` animates out, `-still` (reduced motion) does not. */
export const LINE_REVEAL_CLASSES = { fade: 'cm-line-reveal-fade', still: 'cm-line-reveal-still' } as const;

type Band = { readonly line: number; readonly motion: keyof typeof LINE_REVEAL_CLASSES } | undefined;

const bandEffect = StateEffect.define<Band>();

/** The decoration that bands 1-based `line` of `state`, clamped to the document. */
export function lineRevealDecorations(state: EditorState, band: Exclude<Band, undefined>): DecorationSet {
  assert(Number.isSafeInteger(band.line), 'lineRevealDecorations: a line is a whole number');
  assert(band.line >= 1, 'lineRevealDecorations: a line is 1-based');
  const line = state.doc.line(Math.min(band.line, state.doc.lines));
  return Decoration.set([Decoration.line({ class: LINE_REVEAL_CLASSES[band.motion] }).range(line.from)]);
}

const bandField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (decorations, transaction) => {
    const effect = transaction.effects.find((each) => each.is(bandEffect));
    if (effect !== undefined) {
      return effect.value === undefined ? Decoration.none : lineRevealDecorations(transaction.state, effect.value);
    }
    // An edit ends the band: the line it pointed at may no longer be the one that was meant.
    return transaction.docChanged ? Decoration.none : decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const BAND_FILL = 'color-mix(in srgb, var(--accent, #0099ff) 30%, transparent)';

const bandTheme = EditorView.theme({
  [`.${LINE_REVEAL_CLASSES.fade}`]: { animation: `cm-line-reveal ${LINE_REVEAL_MS}ms ease-out forwards` },
  [`.${LINE_REVEAL_CLASSES.still}`]: { backgroundColor: BAND_FILL },
  '@keyframes cm-line-reveal': {
    '0%': { backgroundColor: BAND_FILL },
    '45%': { backgroundColor: BAND_FILL },
    '100%': { backgroundColor: 'transparent' },
  },
});

/** The editor extension the reveal needs: add it once, where the editor is made. */
export function codeLineReveal(): Extension {
  return [bandField, bandTheme];
}

export interface LineRevealTarget {
  /** 1-based, in the editor's own lines. */
  readonly line: number;
  /** 1-based; undefined puts the cursor where the line's text starts, its indent left out. */
  readonly column: number | undefined;
}

/** The document offset the cursor goes to for `target`, clamped to the document and to its line. */
export function lineRevealOffset(state: EditorState, target: LineRevealTarget): number {
  assert(Number.isSafeInteger(target.line), 'lineRevealOffset: a line is a whole number');
  const line = state.doc.line(Math.max(1, Math.min(target.line, state.doc.lines)));
  const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
  const column = target.column === undefined ? indent + 1 : Math.max(1, target.column);
  const offset = line.from + Math.min(column - 1, line.length);
  assert(offset >= line.from, 'lineRevealOffset: the cursor is on its line');
  assert(offset <= line.to, 'lineRevealOffset: the cursor is not past its line');
  return offset;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Puts the cursor on the target, scrolls its line to the middle of the view, bands the line and takes the band away
 * once it has faded. The scroll is asked again a frame later: an editor made a moment ago (a code window just opened,
 * or retargeted to another file) measures its lines on that frame, and a scroll worked out before it lands short.
 * Returns the way to cancel the frame and the timer (the effect's cleanup).
 */
export function revealCodeLine(view: EditorView, target: LineRevealTarget): () => void {
  const offset = lineRevealOffset(view.state, target);
  const line = view.state.doc.lineAt(offset).number;
  const motion = prefersReducedMotion() ? 'still' : 'fade';
  view.dispatch({
    selection: { anchor: offset },
    effects: [EditorView.scrollIntoView(offset, { y: 'center' }), bandEffect.of({ line, motion })],
  });
  view.focus();
  let frame = window.requestAnimationFrame(() => {
    frame = window.requestAnimationFrame(() => {
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'center' }) });
    });
  });
  const timer = window.setTimeout(() => view.dispatch({ effects: bandEffect.of(undefined) }), LINE_REVEAL_MS);
  return () => {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}
