// What changed in the Files editor's text since the last commit, as VS Code's quick diff shows it: each change is a run
// of lines that were added, modified (old lines replaced by new ones) or deleted, found by comparing the committed text
// with the editor's own text line by line (lib/lineDiff.ts). The editor draws a bar beside each change and, when the bar
// is clicked, a panel with the old and new lines (fileChangeMarkers.tsx). Everything here is pure, so each rule is
// testable without an editor.
//
// Line numbers count from 1, as an editor shows them. A deletion covers no line of the current text, so it sits after
// the line it follows: `lineFirst` is that line, or 0 when the deleted lines were the first of the file.
import { assert } from '../../../shared/core/assert';
import { diffRows, type DiffRow } from '../../lib/lineDiff';

export const FILE_CHANGE_LIMITS = {
  /** Unchanged lines the panel shows above and below a change. */
  contextLines: 3,
} as const satisfies Record<string, number>;

export type FileChangeKind = 'added' | 'modified' | 'deleted';

export interface FileChange {
  readonly kind: FileChangeKind;
  /** The first and last lines of the current text the change covers; for a deletion both are the line it follows. */
  readonly lineFirst: number;
  readonly lineLast: number;
  /** The change's rows in the comparison: `rows.slice(rowStart, rowEnd)`, every one of them added or deleted. */
  readonly rowStart: number;
  readonly rowEnd: number;
}

export interface FileComparison {
  readonly rows: readonly DiffRow[];
  readonly changes: readonly FileChange[];
}

/** What undoing one change does to the current text: lines replaced (or removed), or deleted lines put back. */
export type FileChangeRevert =
  | { readonly kind: 'replace'; readonly lineFirst: number; readonly lineLast: number; readonly lines: readonly string[] }
  | { readonly kind: 'insert'; readonly lineAfter: number; readonly lines: readonly string[] };

/** The changes between the committed text and the current one. Line endings are compared as the editor shows them. */
export function compareWithCommitted(committed: string, current: string): FileComparison {
  const rows = diffRows(unifiedLineBreaks(committed), unifiedLineBreaks(current)).rows;
  const changes: FileChange[] = [];
  let lineBefore = 0;
  let index = 0;
  // Each pass consumes at least one row, so the loop is bounded by the row count.
  while (index < rows.length) {
    const row = rows[index];
    assert(row !== undefined, 'compareWithCommitted: the index is inside the rows');
    if (row.kind === 'context') {
      lineBefore = row.after;
      index += 1;
    } else {
      const rowStart = index;
      while (index < rows.length && rows[index]?.kind !== 'context') {
        index += 1;
      }
      const change = changeOf(rows, rowStart, index, lineBefore);
      changes.push(change);
      lineBefore = change.kind === 'deleted' ? lineBefore : change.lineLast;
    }
  }
  assert(
    changes.every((change, at) => at === 0 || (changes[at - 1]?.rowEnd ?? 0) < change.rowStart),
    'compareWithCommitted: changes are apart',
  );
  return { rows, changes };
}

/** The change a click on `line` opens: the one covering it, or a deletion that follows it. */
export function changeAtLine(changes: readonly FileChange[], line: number): number | undefined {
  assert(Number.isSafeInteger(line), 'changeAtLine: a line number is an integer');
  const index = changes.findIndex(
    (change) => markerLine(change) === line || (change.lineFirst <= line && line <= change.lineLast && change.kind !== 'deleted'),
  );
  return index === -1 ? undefined : index;
}

/** The line a change's marker is drawn on: its first line, or for a deletion the line it follows (line 1 at the top). */
export function markerLine(change: FileChange): number {
  if (change.kind === 'deleted') {
    return Math.max(1, change.lineFirst);
  }
  return change.lineFirst;
}

/** `line` kept inside `text`: a change found before the last keystrokes can name a line the text no longer has. */
export function lineWithin(text: { readonly lines: number }, line: number): number {
  return Math.min(Math.max(1, line), text.lines);
}

/** The rows the panel draws for one change: its deleted lines, then its added ones, between a few unchanged lines. */
export function panelRows(comparison: FileComparison, index: number): readonly DiffRow[] {
  const change = comparison.changes[index];
  assert(change !== undefined, 'panelRows: the change exists');
  const { rows } = comparison;
  const changed = rows.slice(change.rowStart, change.rowEnd);
  const deleted = changed.filter((row) => row.kind === 'deleted');
  const added = changed.filter((row) => row.kind === 'added');
  assert(deleted.length + added.length === changed.length, 'panelRows: a change holds only added and deleted rows');
  const above = rows.slice(Math.max(0, change.rowStart - FILE_CHANGE_LIMITS.contextLines), change.rowStart).filter((row) => row.kind === 'context');
  const below = rows.slice(change.rowEnd, change.rowEnd + FILE_CHANGE_LIMITS.contextLines).filter((row) => row.kind === 'context');
  return [...above, ...deleted, ...added, ...below];
}

/** How to put one change back to its committed lines. */
export function revertOf(comparison: FileComparison, index: number): FileChangeRevert {
  const change = comparison.changes[index];
  assert(change !== undefined, 'revertOf: the change exists');
  const lines = comparison.rows
    .slice(change.rowStart, change.rowEnd)
    .filter((row) => row.kind === 'deleted')
    .map((row) => row.text);
  switch (change.kind) {
    case 'deleted':
      assert(lines.length > 0, 'revertOf: a deletion puts lines back');
      return { kind: 'insert', lineAfter: change.lineFirst, lines };
    case 'added':
      assert(lines.length === 0, 'revertOf: an addition has no old lines');
      return { kind: 'replace', lineFirst: change.lineFirst, lineLast: change.lineLast, lines };
    case 'modified':
      return { kind: 'replace', lineFirst: change.lineFirst, lineLast: change.lineLast, lines };
    default: {
      const exhaustive: never = change.kind;
      return exhaustive;
    }
  }
}

function changeOf(rows: readonly DiffRow[], rowStart: number, rowEnd: number, lineBefore: number): FileChange {
  assert(rowStart < rowEnd, 'changeOf: a change holds at least one row');
  const changed = rows.slice(rowStart, rowEnd);
  const afterLines = changed.flatMap((row) => (row.kind === 'added' ? [row.after] : []));
  const deletedCount = changed.length - afterLines.length;
  const lineFirst = afterLines[0];
  const lineLast = afterLines[afterLines.length - 1];
  if (lineFirst === undefined || lineLast === undefined) {
    return { kind: 'deleted', lineFirst: lineBefore, lineLast: lineBefore, rowStart, rowEnd };
  }
  assert(lineFirst === lineBefore + 1, 'changeOf: added lines follow the line before them');
  assert(lineLast - lineFirst + 1 === afterLines.length, 'changeOf: added lines are consecutive');
  return { kind: deletedCount === 0 ? 'added' : 'modified', lineFirst, lineLast, rowStart, rowEnd };
}

// CodeMirror splits lines at \r\n, \r and \n alike and shows none of them, so the comparison does the same: a file
// whose line endings differ from the commit has no changed line to show.
function unifiedLineBreaks(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}
