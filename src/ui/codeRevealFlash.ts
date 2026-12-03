// The one way the code window shows a place it was opened at: "Open as code" on a setting, a trace chip, an audit
// finding, a Settings > Packages "Used in" row, the "1 of 3" stepper, and in the Files editor an import's declaration
// (the Frontmatter panel's Other files rows). The range is scrolled to the middle of the view (its start to the top
// when it is too tall to centre), the cursor goes on the token (`column`) or where the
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
 *
 * Only the editor's own scroller moves. CodeMirror's scrollIntoView also scrolls every ancestor whose content is
 * taller than its box, `overflow: hidden` ones included, which shifted the whole Files view up by its header's height
 * (seen in the import reveal's screenshots, 2026-12-03); focus is taken without a scroll for the same reason.
 */
export function revealCode(view: EditorView, target: RevealTarget): () => void {
  const offset = revealOffset(view.state, target);
  const line = view.state.doc.lineAt(offset).number;
  const lineLast = Math.max(line, Math.min(target.lineLast ?? target.line, view.state.doc.lines));
  assert(lineLast >= line, 'revealCode: the band ends on or after its first line');
  view.dispatch({
    selection: { anchor: offset },
    effects: flashEffect.of({ line, lineLast, motion: prefersReducedMotion() ? 'still' : 'fade' }),
  });
  view.contentDOM.focus({ preventScroll: true });
  // The lines are read again each time: the document may have changed in the frames between.
  const scroll = (): void => {
    const first = Math.min(line, view.state.doc.lines);
    const last = Math.min(lineLast, view.state.doc.lines);
    const scroller = view.scrollDOM;
    scroller.scrollTop = revealScrollTop(scrollerGeometry(view, { first, last }));
  };
  scroll();
  let frame = window.requestAnimationFrame(() => {
    frame = window.requestAnimationFrame(scroll);
  });
  const timer = window.setTimeout(() => view.dispatch({ effects: flashEffect.of(undefined) }), REVEAL_FLASH_MS);
  return () => {
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}

/** Where a range of lines sits in an editor's scroller, in pixels of the scroller's content. */
export interface RevealGeometry {
  /** The range's top and bottom, from the top of the scroller's content. */
  readonly rangeTop: number;
  readonly rangeBottom: number;
  /** The scroller's visible height. */
  readonly viewHeight: number;
  /** The greatest scroll offset the scroller takes. */
  readonly scrollTopMax: number;
}

/** Space kept above a range that starts at the top of the view, and around one that is centred. */
const REVEAL_MARGIN_PX = 24;

/**
 * The scroll offset that shows a range: centred when it fits in the view with a margin either side, its start near the
 * top of the view when it does not (a long function starts where the eye begins to read), clamped to what can scroll.
 */
export function revealScrollTop(geometry: RevealGeometry): number {
  const { rangeTop, rangeBottom, viewHeight, scrollTopMax } = geometry;
  assert(rangeBottom >= rangeTop, 'revealScrollTop: a range ends on or below its start');
  assert(viewHeight >= 0, 'revealScrollTop: a view has no negative height');
  const height = rangeBottom - rangeTop;
  const fits = height + REVEAL_MARGIN_PX * 2 <= viewHeight;
  const wanted = fits ? rangeTop - Math.floor((viewHeight - height) / 2) : rangeTop - REVEAL_MARGIN_PX;
  const top = Math.max(0, Math.min(wanted, Math.max(0, scrollTopMax)));
  assert(top >= 0, 'revealScrollTop: a scroll offset is not negative');
  return top;
}

function scrollerGeometry(view: EditorView, lines: { readonly first: number; readonly last: number }): RevealGeometry {
  const scroller = view.scrollDOM;
  // Line blocks count from the top of the document; the document starts this far into the scroller's content.
  const documentOffset = view.documentTop - scroller.getBoundingClientRect().top + scroller.scrollTop;
  const first = view.lineBlockAt(view.state.doc.line(lines.first).from);
  const last = view.lineBlockAt(view.state.doc.line(lines.last).from);
  return {
    rangeTop: documentOffset + first.top,
    rangeBottom: documentOffset + Math.max(first.bottom, last.bottom),
    viewHeight: scroller.clientHeight,
    scrollTopMax: scroller.scrollHeight - scroller.clientHeight,
  };
}
