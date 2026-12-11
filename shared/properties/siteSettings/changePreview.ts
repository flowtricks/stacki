// What a change does to one file, shown before it is made ("Review changes"): the lines it takes out and the
// lines it puts in, with where they start. Every line around them is the same before and after, so this is the
// whole change. Shared by the site settings and redirects screens; parsed on the way in like any reply.
import { assert } from '../../core/assert';
import { count, list, record, text } from '../../core/boundary';

export interface ChangePreview {
  readonly file: string;
  /** 1-based: the first line that differs. */
  readonly line: number;
  readonly removed: readonly string[];
  readonly added: readonly string[];
  /** The file does not exist yet and the change makes it. */
  readonly created: boolean;
}

/** The lines that differ between two texts, found by trimming what both start and end with. */
export function previewOf(file: string, before: string | undefined, after: string): ChangePreview {
  const old = before === undefined ? [] : before.split(/\r?\n/);
  const next = after.split(/\r?\n/);
  let start = 0;
  for (; start < old.length && start < next.length && old[start] === next[start]; start += 1) {
    // Lines both texts start with.
  }
  let end = 0;
  for (; end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]; end += 1) {
    // Lines both texts end with.
  }
  const removed = old.slice(start, old.length - end);
  const added = next.slice(start, next.length - end);
  assert(start + removed.length + end === old.length, 'The removed lines are the middle of the old text');
  assert(start + added.length + end === next.length, 'The added lines are the middle of the new text');
  return { file, line: start + 1, removed, added, created: before === undefined };
}

export function parseChangePreview(input: unknown, parseFile: (value: unknown) => string): ChangePreview {
  const value = record(input);
  const line = count(value['line']);
  if (line < 1) {
    throw new Error('A preview line is 1-based');
  }
  const created = value['created'];
  if (typeof created !== 'boolean') {
    throw new Error('A preview says whether it makes the file');
  }
  return { file: parseFile(value['file']), line, removed: list(text)(value['removed']), added: list(text)(value['added']), created };
}
