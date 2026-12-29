// The entries of a list or an object as written, each with the comments that are its own, so an entry can be added,
// removed or put elsewhere and no comment of another entry goes with it.
//
// Whose a comment is, as people write them: one directly above an entry (or before it on its line) is that entry's; one
// after an entry on the same line is the entry it follows. One after the opening bracket on its line, and one on a line
// of its own after the last entry, belong to the literal and always stay.
//
// `edges` cut the literal's inside at those places: entry `i` with its comments and its comma is what stands between
// edge `i` and edge `i + 1`. Before the first edge is the literal's own, and so is what is after the last.
import { assert } from '../../core/assert';
import { indentAt, lineBreakOf } from './textChanges';
import type { Span, StaticValue } from './managerTypes';

type Literal = Extract<StaticValue, { readonly kind: 'array' | 'object' }>;

interface LiteralEntries {
  readonly spans: readonly Span[];
  /** One more than there are entries. */
  readonly edges: readonly number[];
  /** Where the comma after each entry is; undefined after a last entry written without one. */
  readonly commas: readonly (number | undefined)[];
}

/** An entry of the literal to write: one of the old entries, its value perhaps changed, or a new one. */
export type NextEntry =
  { readonly kind: 'kept'; readonly index: number; readonly value: Span; readonly text: string } | { readonly kind: 'added'; readonly text: string };

function entrySpans(literal: Literal): readonly Span[] {
  return literal.kind === 'array' ? literal.items.map((item) => item.span) : literal.fields.map((field) => field.span);
}

/** Whether a comment stands between the literal's entries: one inside an entry is written with it anyway. */
export function hasCommentsBetween(literal: Literal, source: string): boolean {
  let at = literal.span.from + 1;
  for (const span of [...entrySpans(literal), { from: literal.span.to - 1, to: literal.span.to }]) {
    if (/[^\s,]/.test(source.slice(at, span.from))) {
      return true;
    }
    at = span.to;
  }
  return false;
}

/** `literal`, an object or a list of `source`, holding `entries` instead of its own, each old one with its comments. */
export function writtenWithEntries(literal: Literal, source: string, entries: readonly NextEntry[]): string {
  const old = readEntries(literal, source);
  const breakText = lineBreakOf(source);
  const lastSpan = old.spans.at(-1);
  const indent = lastSpan === undefined ? `${indentAt(source, literal.span.from)}  ` : indentAt(source, lastSpan.from);
  const lead = literal.multiline ? breakText + indent : ' ';
  const firstEdge = old.edges[0];
  const lastEdge = old.edges.at(-1);
  assert(firstEdge !== undefined, 'A literal has an edge after its bracket');
  assert(lastEdge !== undefined, 'A literal has an edge after its last entry');
  const pieces = [source.slice(literal.span.from, firstEdge)];
  // What follows a `//` comment starts on a line of its own, or it would be part of the comment.
  let inLineComment = endsInLineComment(source.slice(literal.span.from + 1, firstEdge));
  const append = (piece: string): void => {
    pieces.push(inLineComment && !/^[ \t]*\r?\n/.test(piece) ? breakText + indent + piece.trimStart() : piece);
    inLineComment = false;
  };
  for (const [position, entry] of entries.entries()) {
    const comma = position < entries.length - 1 || literal.trailingComma ? ',' : '';
    if (entry.kind === 'added') {
      append(`${position === 0 && !literal.multiline ? '' : lead}${entry.text}${comma}`);
      continue;
    }
    const parts = entryParts(old, entry.index, source);
    const span = old.spans[entry.index];
    assert(span !== undefined, 'A kept entry is one of the old ones');
    const text = source.slice(span.from, entry.value.from) + entry.text + source.slice(entry.value.to, span.to);
    append(spacedBefore(parts.before, position) + text + parts.between + comma);
    if (parts.after !== '') {
      pieces.push(parts.after);
      inLineComment = endsInLineComment(parts.after);
    }
  }
  append(source.slice(lastEdge, literal.span.to));
  return pieces.join('');
}

// An entry that is first now, or no longer is, has a space before it only where one is needed.
function spacedBefore(before: string, position: number): string {
  if (position === 0) {
    return before.replace(/^[ \t]+/, '');
  }
  return /^\s/.test(before) ? before : ` ${before}`;
}

interface EntryParts {
  /** The space and the comments before the entry. */
  readonly before: string;
  /** What stands between the entry and its comma. */
  readonly between: string;
  /** The comments after the comma, on the entry's line. */
  readonly after: string;
}

function entryParts(old: LiteralEntries, index: number, source: string): EntryParts {
  const span = old.spans[index];
  const from = old.edges[index];
  const to = old.edges[index + 1];
  assert(span !== undefined, 'An entry has a span');
  assert(from !== undefined, 'An entry has an edge before it');
  assert(to !== undefined, 'An entry has an edge after it');
  const comma = old.commas[index];
  const before = source.slice(from, span.from);
  if (comma === undefined) {
    return { before, between: '', after: source.slice(span.to, to) };
  }
  return { before, between: source.slice(span.to, comma), after: source.slice(comma + 1, to) };
}

function readEntries(literal: Literal, source: string): LiteralEntries {
  const spans = entrySpans(literal);
  const close = literal.span.to - 1;
  const edges = [afterLineComments(source, literal.span.from + 1, { to: spans[0]?.from ?? close, close })];
  const commas: (number | undefined)[] = [];
  for (const [index, span] of spans.entries()) {
    const gapEnd = spans[index + 1]?.from ?? close;
    const comma = commaAfter(source, span.to, gapEnd);
    assert(comma !== undefined || index === spans.length - 1, 'A comma stands between two entries');
    commas.push(comma);
    edges.push(afterLineComments(source, comma === undefined ? span.to : comma + 1, { to: gapEnd, close }));
  }
  return { spans, edges, commas };
}

const COMMENT = /^(?:\/\/[^\n\r]*|\/\*[\s\S]*?\*\/)/;

// The first comma of a gap between two entries, which holds spaces and comments and at most that one comma.
function commaAfter(source: string, from: number, to: number): number | undefined {
  let at = from;
  while (at < to) {
    if (source.charAt(at) === ',') {
      return at;
    }
    at += COMMENT.exec(source.slice(at, to))?.[0].length ?? 1;
  }
  return undefined;
}

// Past the comments that end the line `from` is on; `from` itself when an entry follows them on that line.
function afterLineComments(source: string, from: number, end: { readonly to: number; readonly close: number }): number {
  let at = from;
  while (at < end.to) {
    const comment = COMMENT.exec(source.slice(at, end.to))?.[0];
    if (comment !== undefined) {
      at += comment.length;
    } else if (source.charAt(at) === ' ' || source.charAt(at) === '\t') {
      at += 1;
    } else {
      break;
    }
  }
  return at === end.close || /^\r?\n/.test(source.slice(at, at + 2)) ? at : from;
}

// Whether text of nothing but spaces and comments ends inside a `//` comment.
function endsInLineComment(text: string): boolean {
  let at = 0;
  let inLineComment = false;
  while (at < text.length) {
    const comment = COMMENT.exec(text.slice(at))?.[0];
    inLineComment = comment?.startsWith('//') ?? false;
    at += comment?.length ?? 1;
  }
  return inLineComment;
}
