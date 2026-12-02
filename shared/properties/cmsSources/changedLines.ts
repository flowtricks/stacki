// Which lines of a file's new text a change wrote, for the Review changes step: the highlighted code shows exactly
// those, as a diff would mark them. A line-level longest common subsequence: lines both texts share in order are
// kept, every other line of the new text is changed. Bounded: past the cell budget (a very long file changed in
// many places) the answer is the span from the first difference to the last, which still covers every change.
import { assert } from '../../core/assert';

export const CHANGED_LINES_LIMITS = {
  /** Cells of the comparison table, old lines times new lines, after the shared top and bottom are set aside. */
  cellsMax: 4_000_000,
  rangesMax: 64,
} as const satisfies Record<string, number>;

export interface LineRange {
  readonly from: number;
  readonly to: number;
}

/** 1-based inclusive ranges of `after`'s lines that are not in `before`; `before` undefined marks every line. */
export function changedLines(before: string | undefined, after: string): readonly LineRange[] {
  const next = after.split('\n');
  if (before === undefined) {
    return next.length === 0 ? [] : [{ from: 1, to: next.length }];
  }
  const previous = before.split('\n');
  let start = 0;
  while (start < previous.length && start < next.length && previous[start] === next[start]) {
    start += 1;
  }
  let endPrevious = previous.length;
  let endNext = next.length;
  while (endPrevious > start && endNext > start && previous[endPrevious - 1] === next[endNext - 1]) {
    endPrevious -= 1;
    endNext -= 1;
  }
  if (endNext === start) {
    return [];
  }
  const middlePrevious = previous.slice(start, endPrevious);
  const middleNext = next.slice(start, endNext);
  if (middlePrevious.length * middleNext.length > CHANGED_LINES_LIMITS.cellsMax) {
    return [{ from: start + 1, to: endNext }];
  }
  const kept = keptLines(middlePrevious, middleNext);
  const ranges: LineRange[] = [];
  for (let index = 0; index < middleNext.length; index += 1) {
    if (kept[index] === true) {
      continue;
    }
    const line = start + index + 1;
    const last = ranges.at(-1);
    if (last !== undefined && last.to === line - 1) {
      ranges[ranges.length - 1] = { from: last.from, to: line };
    } else {
      ranges.push({ from: line, to: line });
    }
  }
  assert(
    ranges.every((range) => range.from <= range.to),
    'A changed range runs forward',
  );
  if (ranges.length > CHANGED_LINES_LIMITS.rangesMax) {
    const first = ranges[0];
    const last = ranges.at(-1);
    assert(first !== undefined, 'Many ranges have a first');
    assert(last !== undefined, 'Many ranges have a last');
    return [{ from: first.from, to: last.to }];
  }
  return ranges;
}

// For each line of `next`, whether it is part of a longest common subsequence with `previous`.
function keptLines(previous: readonly string[], next: readonly string[]): readonly boolean[] {
  const width = next.length + 1;
  const lengths = new Uint32Array((previous.length + 1) * width);
  for (let row = previous.length - 1; row >= 0; row -= 1) {
    for (let column = next.length - 1; column >= 0; column -= 1) {
      const at = row * width + column;
      lengths[at] = previous[row] === next[column] ? (lengths[at + width + 1] ?? 0) + 1 : Math.max(lengths[at + width] ?? 0, lengths[at + 1] ?? 0);
    }
  }
  const kept = new Array<boolean>(next.length).fill(false);
  let row = 0;
  let column = 0;
  while (row < previous.length && column < next.length) {
    if (previous[row] === next[column]) {
      kept[column] = true;
      row += 1;
      column += 1;
    } else if ((lengths[(row + 1) * width + column] ?? 0) >= (lengths[row * width + column + 1] ?? 0)) {
      row += 1;
    } else {
      column += 1;
    }
  }
  return kept;
}
