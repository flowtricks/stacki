// How a format reaches a CodeMirror editor (docs/formatting.md, "The shared service"). The editor shows a tab view of
// its source (codeIndentView.ts) and turns each edit back into source in the source's own indentation. A formatter's
// answer is exact bytes, which that conversion must not re-indent, so a format carries its source in an annotation and
// each format is remembered (bounded), so Undo and Redo of it give back the exact bytes from before and after.
import { Annotation, Prec, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { assert } from '../../../shared/core/assert';

/** A format applied to an editor: its view texts and sources, before and after. */
export interface FormatRecord {
  readonly beforeText: string;
  readonly beforeSource: string;
  readonly afterText: string;
  readonly afterSource: string;
}

/** On the transaction that applies a format: the exact source the editor's text now stands for. */
export const formattedSource = Annotation.define<FormatRecord>();

/** The formats an editor remembers for Undo and Redo; older ones fall back to the ordinary conversion. */
export const FORMAT_RECORDS_MAX = 8;

/** The records with `record` added, oldest dropped past the bound. */
export function withFormatRecord(records: readonly FormatRecord[], record: FormatRecord): readonly FormatRecord[] {
  const next = [...records, record].slice(-FORMAT_RECORDS_MAX);
  assert(next.length <= FORMAT_RECORDS_MAX, 'withFormatRecord: bounded');
  assert(next[next.length - 1] === record, 'withFormatRecord: the newest is last');
  return next;
}

/**
 * The exact source an Undo or Redo from `fromText` to `toText` returns to, when it is exactly one of the remembered
 * formats run backwards or forwards; otherwise undefined, and the edit is converted as any other.
 */
export function sourceAfterHistory(records: readonly FormatRecord[], fromText: string, toText: string): string | undefined {
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index];
    if (record !== undefined) {
      if (record.afterText === fromText && record.beforeText === toText) {
        return record.beforeSource;
      }
      if (record.beforeText === fromText && record.afterText === toText) {
        return record.afterSource;
      }
    }
  }
  return undefined;
}

/** What a header button holds to format the editor it belongs to. The editor registers its runner while mounted. */
export interface CodeFormatController {
  readonly run: () => Promise<FormatRunOutcome>;
  readonly register: (runner: (() => Promise<FormatRunOutcome>) | undefined) => void;
}

/** `formatted`: applied (or already formatted); `failed`: a toast said why; `idle`: no editor to format. */
export type FormatRunOutcome = 'formatted' | 'unchanged' | 'failed' | 'idle';

export function createCodeFormatController(): CodeFormatController {
  let current: (() => Promise<FormatRunOutcome>) | undefined;
  return {
    run: () => (current === undefined ? Promise.resolve('idle') : current()),
    register: (runner) => {
      current = runner;
    },
  };
}

/**
 * Whether a key press is Format Document: Shift+Alt+F (Shift+Option+F on a Mac), as VS Code binds it, matched on the
 * physical key. Why not a CodeMirror key name: on a Mac, Option rewrites the typed letter (Shift+Option+F types "Ï"),
 * and CodeMirror deliberately reads Option combinations there as typed characters, so `Shift-Alt-f` never matched.
 */
export function isFormatChord(event: Pick<KeyboardEvent, 'code' | 'shiftKey' | 'altKey' | 'ctrlKey' | 'metaKey'>): boolean {
  if (event.code !== 'KeyF') {
    return false;
  }
  if (event.ctrlKey || event.metaKey) {
    return false;
  }
  return event.shiftKey && event.altKey;
}

/** Format Document for an editor, ahead of the editor's own bindings, so the chord never types a character. */
export function formatKeymap(run: (view: EditorView) => void): Extension {
  return Prec.high(
    EditorView.domEventHandlers({
      keydown: (event, view) => {
        if (!isFormatChord(event)) {
          return false;
        }
        event.preventDefault();
        run(view);
        return true;
      },
    }),
  );
}
