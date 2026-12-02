// Byte edits as the manager states them: ranges of the file and the text that replaces each. Every operation is a
// list of these, so the guard (writeGuard.ts) can say exactly which bytes moved before anything is sent.
import { assert } from '../../core/assert';
import type { Span, TextChange } from './managerTypes';

/** `text` with `changes` applied. The changes ascend and never overlap. */
export function appliedChanges(text: string, changes: readonly TextChange[]): string {
  const pieces: string[] = [];
  let at = 0;
  for (const change of changes) {
    assert(change.from >= at, 'Changes ascend and never overlap');
    assert(change.from <= change.to, 'A change starts before it ends');
    assert(change.to <= text.length, 'A change ends inside its text');
    pieces.push(text.slice(at, change.from), change.text);
    at = change.to;
  }
  pieces.push(text.slice(at));
  return pieces.join('');
}

/** Changes sorted, with any change inside another one dropped: removing a node removes what is inside it. */
export function disjointChanges(changes: readonly TextChange[]): readonly TextChange[] {
  const sorted = [...changes].sort((first, second) => first.from - second.from || second.to - first.to);
  const kept: TextChange[] = [];
  for (const change of sorted) {
    const last = kept[kept.length - 1];
    if (last !== undefined && change.from < last.to) {
      assert(change.to <= last.to, 'Changes that overlap are nested, never crossing');
      continue;
    }
    kept.push(change);
  }
  return kept;
}

/**
 * `span` grown to whole lines when nothing else stands on them: the indent before it, the spaces after it and its
 * line break. Removing a statement or a tag then leaves no blank line where it was; one that shares its line with
 * something else is cut alone.
 */
export function wholeLines(source: string, span: Span): Span {
  assert(span.from <= span.to, 'A span starts before it ends');
  assert(span.to <= source.length, 'A span ends inside its source');
  const lineStart = source.lastIndexOf('\n', span.from - 1) + 1;
  const breakAt = source.indexOf('\n', span.to);
  const lineEnd = breakAt === -1 ? source.length : breakAt;
  const before = source.slice(lineStart, span.from);
  const after = source.slice(span.to, lineEnd);
  if (before.trim() !== '' || after.trim() !== '') {
    // Something else shares the line: take the spaces before it only, so `a <B/> c` leaves `a c`.
    const spaces = /[ \t]*$/.exec(before)?.[0].length ?? 0;
    return { from: span.from - spaces, to: span.to };
  }
  return { from: lineStart, to: breakAt === -1 ? lineEnd : breakAt + 1 };
}

/** The indent of the line `offset` is on. */
export function indentAt(source: string, offset: number): string {
  const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
  return /^[ \t]*/.exec(source.slice(lineStart))?.[0] ?? '';
}

/** The line break a file writes: CRLF when its first line break is one. */
export function lineBreakOf(source: string): '\n' | '\r\n' {
  const first = source.indexOf('\n');
  return first > 0 && source.charAt(first - 1) === '\r' ? '\r\n' : '\n';
}
