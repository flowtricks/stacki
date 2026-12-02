// The one way the code window shows a place it was opened at: "Open as code" on a setting, a trace chip, an audit
// finding, a Settings > Packages "Used in" row and the "1 of 3" stepper. The first line is scrolled to the middle of
// the view (or to the top when the range is too tall to centre), the cursor goes on the token (`column`) or where the
// line's text starts, and lines `line`..`lineLast` take a line-wide fill that fades out on its own (a CSS animation).
// Owner, 2026-12-02: the old go-to left a faint selection near the top edge, which read as nothing happening.
// A line band, not a selection: nothing stays selected, typing is never caught by it, and an edit inside it ends it.
// With reduced motion the band does not fade: it shows, still, and is taken away. One band at a time: a new reveal
// (a new revealSerial, also when the file is already open) replaces the last.
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { assert } from '../../shared/core/assert';

/** How long the band shows before it is taken away; the CSS fade ends inside it. */
export const REVEAL_FLASH_MS = 1600;

/** A banded line's class: `fade` animates out, `still` (reduced motion) does not. */
export const REVEAL_FLASH_CLASSES = { fade: 'cm-reveal-flash', still: 'cm-reveal-still' } as const;

export type RevealMotion = keyof typeof REVEAL_FLASH_CLASSES;

/** A range taller than this many lines is scrolled to the top of the view, not centred, so its start stays in sight. */
const CENTRED_LINES_MAX = 8;

interface Band {
  readonly line: number;
  readonly lineLast: number;
  readonly motion: RevealMotion;
}

const flashEffect = StateEffect.define<Band | undefined>();

/** The line decorations for lines `line`..`lineLast` of `state` (1-based, inclusive), clamped to the document. */
export function revealFlashLines(state: EditorState, line: number, lineLast: number, motion: RevealMotion = 'fade'): DecorationSet {
  assert(Number.isSafeInteger(line), 'A revealed line is a whole number');
  assert(line >= 1, 'A revealed line is 1-based');
  assert(lineLast >= line, 'A revealed range ends on or after its first line');
  const decoration = Decoration.line({ class: REVEAL_FLASH_CLASSES[motion] });
  const first = Math.min(line, state.doc.lines);
  const last = Math.min(lineLast, state.doc.lines);
  const ranges = [];
  for (let current = first; current <= last; current += 1) {
    ranges.push(decoration.range(state.doc.line(current).from));
  }
  assert(ranges.length <= state.doc.lines, 'A band covers at most the whole document');
  return Decoration.set(ranges);
}

const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (decorations, transaction) => {
    const effect = transaction.effects.find((each) => each.is(flashEffect));
    if (effect !== undefined) {
      return effect.value === undefined ? Decoration.none : revealFlashLines(transaction.state, effect.value.line, effect.value.lineLast, effect.value.motion);
    }
    // An edit ends the band: the lines it pointed at may no longer be the ones that were meant.
    return transaction.docChanged ? Decoration.none : decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const BAND_FILL = 'color-mix(in srgb, var(--accent, #0099ff) 30%, transparent)';

const flashTheme = EditorView.theme({
  [`.${REVEAL_FLASH_CLASSES.fade}`]: { animation: `cm-reveal-flash ${REVEAL_FLASH_MS}ms ease-out forwards` },
  [`.${REVEAL_FLASH_CLASSES.still}`]: { backgroundColor: BAND_FILL },
  '@keyframes cm-reveal-flash': {
    '0%': { backgroundColor: BAND_FILL },
    '40%': { backgroundColor: BAND_FILL },
    '100%': { backgroundColor: 'transparent' },
  },
});

/** The editor extension the reveal needs: add it once, where the editor is made. */
export function revealFlash(): Extension {
  return [flashField, flashTheme];
}

/** What to reveal, in the editor's own lines (1-based, inclusive). */
export interface RevealTarget {
  readonly line: number;
  /** The last line banded; `line` alone when undefined. */
  readonly lineLast: number | undefined;
  /** 1-based on `line`; undefined puts the cursor where the line's text starts, its indent left out. */
  readonly column: number | undefined;
}

/** The document offset the cursor goes to for `target`, clamped to the document and to its line. */
export function revealOffset(state: EditorState, target: Pick<RevealTarget, 'line' | 'column'>): number {
  assert(Number.isSafeInteger(target.line), 'revealOffset: a line is a whole number');
  assert(target.column === undefined || Number.isSafeInteger(target.column), 'revealOffset: a column is a whole number');
  const line = state.doc.line(Math.max(1, Math.min(target.line, state.doc.lines)));
  const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
  const column = target.column === undefined ? indent + 1 : Math.max(1, target.column);
  const offset = line.from + Math.min(column - 1, line.length);
  assert(offset >= line.from, 'revealOffset: the cursor is on its line');
  assert(offset <= line.to, 'revealOffset: the cursor is not past its line');
  return offset;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Puts the cursor on the target, scrolls to it, bands its lines and takes the band away once it has faded. The scroll
 * is asked again a frame later: an editor made a moment ago (a code window just opened, or retargeted to another file)
 * measures its lines on that frame, and a scroll worked out before it lands short. Returns the way to cancel the frame
 * and the timer (the effect's cleanup).
 */
export function revealCode(view: EditorView, target: RevealTarget): () => void {
  const offset = revealOffset(view.state, target);
  const line = view.state.doc.lineAt(offset).number;
  const lineLast = Math.max(line, Math.min(target.lineLast ?? target.line, view.state.doc.lines));
  assert(lineLast >= line, 'revealCode: the band ends on or after its first line');
  const y = lineLast - line > CENTRED_LINES_MAX ? 'start' : 'center';
  const scrollAt = view.state.doc.line(line).from;
  view.dispatch({
    selection: { anchor: offset },
    effects: [EditorView.scrollIntoView(scrollAt, { y, yMargin: 24 }), flashEffect.of({ line, lineLast, motion: prefersReducedMotion() ? 'still' : 'fade' })],
  });
  view.focus();
  let frame = window.requestAnimationFrame(() => {
    frame = window.requestAnimationFrame(() => {
      // The cursor's line, not `scrollAt`: the document may have changed in the frames between.
      view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.lineAt(view.state.selection.main.head).from, { y, yMargin: 24 }) });
    });
  });
  const timer = window.setTimeout(() => view.dispatch({ effects: flashEffect.of(undefined) }), REVEAL_FLASH_MS);
  return () => {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}
