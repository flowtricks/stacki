// Where in a source file an offset falls, as the code window counts it: a 1-based line and a 1-based column. The uses
// scan reads each file once; the line starts are found once per file and every place is looked up by binary search,
// so a file with hundreds of imports costs one pass and a logarithm each. Pure and bounded by the file's length.
import { assert } from '../../../shared/core/assert';
import type { UseSpot } from '../../../shared/properties/packages/packagesContract';

/** The offsets at which each line of `text` begins; the first is always 0. A `\r\n` ends a line at its `\n`. */
export function lineStarts(text: string): readonly number[] {
  const starts = [0];
  for (let index = text.indexOf('\n'); index >= 0; index = text.indexOf('\n', index + 1)) {
    starts.push(index + 1);
  }
  assert(starts.length <= text.length + 1, 'lineStarts: never more lines than characters and one');
  return starts;
}

/** The line and column of `offset` in the text `starts` was read from. */
export function spotAt(starts: readonly number[], offset: number): UseSpot {
  assert(starts[0] === 0, 'spotAt: the first line starts at 0');
  assert(Number.isSafeInteger(offset), 'spotAt: an offset is a whole number');
  assert(offset >= 0, 'spotAt: an offset is not negative');
  // The last line whose start is at or before the offset.
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const start = starts[middle];
    assert(start !== undefined, 'spotAt: the middle index is inside the list');
    if (start <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const start = starts[low];
  assert(start !== undefined, 'spotAt: the line found is in the list');
  assert(start <= offset, 'spotAt: the offset is on the line found');
  return { line: low + 1, column: offset - start + 1 };
}
