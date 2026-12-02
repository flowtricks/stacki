// The brief highlight a go-to leaves on the lines it opened at: "Open as code" on a setting, a trace chip, an audit
// finding. The lines take a fill that fades out on its own (a CSS animation), so the eye finds them and the code
// is left as it was. A line band, not a selection: nothing stays selected, and typing is never captured by it.
// One decoration at a time; a new go-to replaces the last, and an edit inside the band ends it.
import { StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { assert } from '../../shared/core/assert';

/** How long the band shows before it is taken away; the CSS fade ends inside it. */
export const REVEAL_FLASH_MS = 1800;

/** The lines to band, 1-based and inclusive, in the editor's own line numbers; undefined clears it. */
const flashEffect = StateEffect.define<{ readonly line: number; readonly lineLast: number } | undefined>();

const flashLine = Decoration.line({ class: 'cm-reveal-flash' });

/** The line decorations for lines `line`..`lineLast` of `state`, clamped to the document. */
export function revealFlashLines(state: EditorState, line: number, lineLast: number): DecorationSet {
  assert(line >= 1, 'A revealed line is 1-based');
  assert(lineLast >= line, 'A revealed range ends on or after its first line');
  const first = Math.min(line, state.doc.lines);
  const last = Math.min(lineLast, state.doc.lines);
  const ranges = [];
  for (let current = first; current <= last; current += 1) {
    ranges.push(flashLine.range(state.doc.line(current).from));
  }
  assert(ranges.length <= state.doc.lines, 'A band covers at most the whole document');
  return Decoration.set(ranges);
}

const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (decorations, transaction) => {
    const effect = transaction.effects.find((each) => each.is(flashEffect));
    if (effect !== undefined) {
      return effect.value === undefined ? Decoration.none : revealFlashLines(transaction.state, effect.value.line, effect.value.lineLast);
    }
    return transaction.docChanged ? Decoration.none : decorations;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const flashTheme = EditorView.theme({
  '.cm-reveal-flash': { animation: `cm-reveal-flash ${REVEAL_FLASH_MS}ms ease-out forwards` },
  '@keyframes cm-reveal-flash': {
    '0%': { backgroundColor: 'rgba(0, 153, 255, 0.26)' },
    '35%': { backgroundColor: 'rgba(0, 153, 255, 0.26)' },
    '100%': { backgroundColor: 'transparent' },
  },
});

export function revealFlash(): Extension {
  return [flashField, flashTheme];
}

/** Bands lines `line`..`lineLast` and takes the band away once it has faded. Returns the way to cancel the timer. */
export function flashRevealedLines(view: EditorView, line: number, lineLast: number): () => void {
  view.dispatch({ effects: flashEffect.of({ line, lineLast }) });
  const timer = window.setTimeout(() => {
    view.dispatch({ effects: flashEffect.of(undefined) });
  }, REVEAL_FLASH_MS);
  return () => window.clearTimeout(timer);
}
