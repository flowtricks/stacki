// The edit a format makes to an editor (docs/formatting.md, "The shared service"): one change per run of lines that
// differ, so a line the formatter left alone is not touched, and the caret, the selection and the scroll map through
// unchanged lines exactly. All the changes go into one transaction, so one Undo takes the whole format back.
import { assert } from '../../../shared/core/assert';
import { diffRows } from '../../lib/lineDiff';

export interface TextChange {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

/** The changes, in document order and not overlapping, that turn `before` into `after`; empty when they are equal. */
export function formatEditChanges(before: string, after: string): readonly TextChange[] {
  if (before === after) {
    return [];
  }
  const left = linesWithBreaks(before);
  const right = linesWithBreaks(after);
  const { rows } = diffRows(before, after);
  const changes: TextChange[] = [];
  let leftIndex = 0;
  let rightIndex = 0;
  let runLeft: number | undefined;
  let runRight = 0;
  let offset = 0;
  let runOffset = 0;
  const flush = (): void => {
    if (runLeft === undefined) {
      return;
    }
    const removed = left.slice(runLeft, leftIndex).join('');
    changes.push({ from: runOffset, to: runOffset + removed.length, insert: right.slice(runRight, rightIndex).join('') });
    runLeft = undefined;
  };
  for (const row of rows) {
    if (row.kind === 'context') {
      flush();
      offset += (left[leftIndex] ?? '').length;
      leftIndex += 1;
      rightIndex += 1;
    } else {
      if (runLeft === undefined) {
        runLeft = leftIndex;
        runRight = rightIndex;
        runOffset = offset;
      }
      if (row.kind === 'deleted') {
        offset += (left[leftIndex] ?? '').length;
        leftIndex += 1;
      } else {
        rightIndex += 1;
      }
    }
  }
  flush();
  // A line matched to a line in another position can differ in its break alone (the last line has none). The line runs
  // are then not exact, and the whole differing middle is one change instead: still correct, still one Undo.
  if (applied(before, changes) !== after) {
    return [middleChange(before, after)];
  }
  assert(
    changes.every((change, index) => index === 0 || (changes[index - 1]?.to ?? 0) <= change.from),
    'formatEditChanges: in order, never overlapping',
  );
  return changes.filter((change) => change.from !== change.to || change.insert.length > 0);
}

/** `text` with `changes` (in order, not overlapping) applied. */
export function applied(text: string, changes: readonly TextChange[]): string {
  let output = '';
  let position = 0;
  for (const change of changes) {
    assert(change.from >= position, 'applied: changes are in order');
    assert(change.to >= change.from, 'applied: a change keeps its order');
    output += text.slice(position, change.from) + change.insert;
    position = change.to;
  }
  return output + text.slice(position);
}

// Each line with the break that ends it; the last line has none. diffRows splits the same way ('' has no lines).
function linesWithBreaks(text: string): readonly string[] {
  if (text === '') {
    return [];
  }
  const lines = text.split('\n');
  return lines.map((line, index) => (index < lines.length - 1 ? `${line}\n` : line));
}

function middleChange(before: string, after: string): TextChange {
  const shorter = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shorter && before.charCodeAt(prefix) === after.charCodeAt(prefix)) {
    prefix += 1;
  }
  let suffix = 0;
  while (suffix < shorter - prefix && before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)) {
    suffix += 1;
  }
  const change = { from: prefix, to: before.length - suffix, insert: after.slice(prefix, after.length - suffix) };
  assert(applied(before, [change]) === after, 'middleChange: the change turns one text into the other');
  return change;
}
