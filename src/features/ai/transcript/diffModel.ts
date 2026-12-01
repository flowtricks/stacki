// The pure side of the diff view: what rows a file's change has, which of them are shown, and how
// many lines were added and removed. DiffView.tsx only draws what this module decides, so every rule
// here is testable without a DOM. Which words inside a changed line changed is ui/diffWords.ts.
//
// A diff has no size limit (AGENTS.md section 10 bounds each step, never the file): rows come from
// `diffRows`, and the rows drawn grow a page at a time (DIFF_VIEW_LIMITS).
import { assert } from '../../../../shared/core/assert';
import { diffRows, type DiffRow } from '../../../lib/lineDiff';

export const DIFF_VIEW_LIMITS = {
  /** Unchanged lines kept on each side of a change. */
  contextLines: 3,
  /** An unchanged stretch this short is drawn: a "Show 1 line" button would take as much room as the line. */
  gapInlineMax: 2,
  /** Lines one "Show N lines" press brings back. */
  revealStep: 40,
  /** Rows (changed lines, context and gap rows) drawn before the first "Show more". */
  rowsCompactMax: 400,
  /** Rows one "Show more" brings: a page of the diff, so the DOM grows by a bounded step. A diff of any length is reachable by pressing it. */
  rowsPageMax: 4_000,
} as const satisfies Record<string, number>;

export type FileDiff =
  /** A NUL byte in either side: not text, so no rows. */
  | { readonly kind: 'binary' }
  /** Nothing differs once line endings and the final newline are set aside. */
  | { readonly kind: 'same'; readonly lineEndingsChanged: boolean }
  | {
      readonly kind: 'text';
      /** Deletions before additions inside each changed run, the order a unified diff reads in. */
      readonly rows: readonly DiffRow[];
      readonly added: number;
      readonly removed: number;
      /** False for a change too large to align: the changed region reads as removed then added. */
      readonly exact: boolean;
      /** Both sides as the rows were made from them (line endings normalised): the text to colour. */
      readonly oldText: string;
      readonly newText: string;
    };

export interface ChangeCounts {
  readonly added: number;
  readonly removed: number;
}

export type DiffBlock =
  | { readonly kind: 'row'; readonly index: number; readonly row: DiffRow }
  /** `key` names the gap for `revealed`; `hidden` lines are still folded; one press shows `step` of them. */
  | { readonly kind: 'gap'; readonly key: number; readonly hidden: number; readonly step: number };

export interface VisibleDiff {
  readonly blocks: readonly DiffBlock[];
  /** Blocks left out by the row cap. */
  readonly cut: number;
  /** Blocks in all, before the cap. */
  readonly total: number;
}

/** Lines made of the text with one line ending and no final break: the shape both the rows and the colouring split on. */
export function normalizeDiffText(text: string): string {
  const unified = text.replace(/\r\n?/g, '\n');
  return unified.endsWith('\n') ? unified.slice(0, -1) : unified;
}

/** The comparison of one file. `undefined` on a side is an absent file (a created or deleted one). */
export function buildFileDiff(oldText: string | undefined, newText: string | undefined): FileDiff {
  if ((oldText?.includes('\u0000') ?? false) || (newText?.includes('\u0000') ?? false)) {
    return { kind: 'binary' };
  }
  const oldNormal = normalizeDiffText(oldText ?? '');
  const newNormal = normalizeDiffText(newText ?? '');
  // A created empty file or an emptied one still changes the file's existence, but there is nothing to draw.
  if (oldNormal === newNormal) {
    return { kind: 'same', lineEndingsChanged: (oldText ?? '') !== (newText ?? '') };
  }
  const result = diffRows(oldNormal, newNormal);
  const rows = deletionsFirst(result.rows);
  const counts = countRows(rows);
  assert(counts.added + counts.removed > 0, 'buildFileDiff: different texts have at least one changed row');
  return { kind: 'text', rows, added: counts.added, removed: counts.removed, exact: result.exact, oldText: oldNormal, newText: newNormal };
}

/** Added and removed line counts of rows. */
export function countRows(rows: readonly DiffRow[]): ChangeCounts {
  let added = 0;
  let removed = 0;
  for (const row of rows) {
    if (row.kind === 'added') {
      added += 1;
    } else if (row.kind === 'deleted') {
      removed += 1;
    }
  }
  return { added, removed };
}

/** The counts of a file's change; undefined when it has none to count (binary, or the same text). */
export function countsOf(diff: FileDiff): ChangeCounts | undefined {
  return diff.kind === 'text' ? { added: diff.added, removed: diff.removed } : undefined;
}

/**
 * Inside each run of changed rows the aligner may interleave additions and deletions; a unified diff
 * reads better (and pairs words better) with the run's deletions first, each side in its own order.
 */
function deletionsFirst(rows: readonly DiffRow[]): readonly DiffRow[] {
  const out: DiffRow[] = [];
  let deleted: DiffRow[] = [];
  let added: DiffRow[] = [];
  const flush = (): void => {
    out.push(...deleted, ...added);
    deleted = [];
    added = [];
  };
  for (const row of rows) {
    if (row.kind === 'context') {
      flush();
      out.push(row);
    } else if (row.kind === 'deleted') {
      deleted.push(row);
    } else {
      added.push(row);
    }
  }
  flush();
  assert(out.length === rows.length, 'deletionsFirst: no row is lost or repeated');
  return out;
}

/**
 * The rows to draw: every changed row, `context` unchanged rows around each, and a gap in place of
 * each longer unchanged stretch. `revealed` maps a gap's key (the index of its first hidden row) to
 * how many of its lines the person asked for: from the end nearest the change, so the lines next to
 * a change come first. The row cap is one page of the DOM; `cut` says how many blocks are still to come.
 */
export function visibleBlocks(
  rows: readonly DiffRow[],
  options: { readonly context: number; readonly revealed: ReadonlyMap<number, number>; readonly rowsMax: number },
): VisibleDiff {
  assert(options.context >= 0, 'visibleBlocks: context is a count');
  assert(options.rowsMax > 0, 'visibleBlocks: the row cap is positive');
  const near = new Uint8Array(rows.length);
  rows.forEach((row, index) => {
    if (row.kind === 'context') {
      return;
    }
    const first = Math.max(0, index - options.context);
    const last = Math.min(rows.length - 1, index + options.context);
    for (let at = first; at <= last; at++) {
      near[at] = 1;
    }
  });
  const blocks: DiffBlock[] = [];
  let index = 0;
  while (index < rows.length) {
    const row = rows[index];
    if (row === undefined) {
      break;
    }
    if (near[index] === 1) {
      blocks.push({ kind: 'row', index, row });
      index += 1;
    } else {
      const start = index;
      while (index < rows.length && near[index] === 0) {
        index += 1;
      }
      if (index - start <= DIFF_VIEW_LIMITS.gapInlineMax) {
        pushRows(blocks, rows, start, index);
      } else {
        pushGap(blocks, rows, { start, end: index }, options.revealed.get(start) ?? 0);
      }
    }
  }
  const total = blocks.length;
  return { blocks: blocks.slice(0, options.rowsMax), cut: Math.max(0, total - options.rowsMax), total };
}

function pushRows(blocks: DiffBlock[], rows: readonly DiffRow[], from: number, to: number): void {
  for (let at = from; at < to; at++) {
    const row = rows[at];
    if (row !== undefined) {
      blocks.push({ kind: 'row', index: at, row });
    }
  }
}

function pushGap(blocks: DiffBlock[], rows: readonly DiffRow[], run: { readonly start: number; readonly end: number }, requested: number): void {
  const length = run.end - run.start;
  const shown = Math.min(requested, length);
  const hidden = length - shown;
  // A stretch before the first change reveals from its bottom edge; every other from its top edge: always the side touching a change.
  const leading = run.start === 0;
  const gap: DiffBlock = { kind: 'gap', key: run.start, hidden, step: Math.min(hidden, DIFF_VIEW_LIMITS.revealStep) };
  if (hidden > 0 && leading) {
    blocks.push(gap);
    pushRows(blocks, rows, run.end - shown, run.end);
  } else if (hidden > 0) {
    pushRows(blocks, rows, run.start, run.start + shown);
    blocks.push(gap);
  } else {
    pushRows(blocks, rows, run.start, run.end);
  }
}

// ---------------------------------------------------------------------------
// Labels
// ---------------------------------------------------------------------------

/** "+3 −1" for a change count; the minus sign is U+2212, the one the diff gutter draws. */
export function countsLabel(counts: ChangeCounts): string {
  return `+${counts.added} −${counts.removed}`;
}
