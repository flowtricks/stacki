// Import attributes (`import data from "./d.json" with { type: "json" }`) are standard, and Astro projects write them
// for JSON, but the Lezer grammar the scope reader uses does not know them: it reads the clause as a `with`
// statement and the whole frontmatter as broken. So each clause is masked with spaces before reading, exactly as
// long as what it hides (newlines kept), so every offset stays the file's. The clause itself is never rewritten:
// an edit around an import leaves its bytes as they were.
import { assert } from '../../core/assert';
import type { Span } from './managerTypes';

// `from "x"` or a bare `import "x"`, then `with {…}` or the older `assert {…}`, braces holding no braces.
const ATTRIBUTE_CLAUSE = /(\bimport\b[^;'"]*?(["'])[^"'\n]*\2)(\s*\b(?:with|assert)\s*\{[^{}]*\})/g;

export interface MaskedAttributes {
  readonly text: string;
  /** Each masked clause, in the text's offsets, leading space included. */
  readonly clauses: readonly Span[];
}

/** `text` with every import attribute clause blanked out; the same length, line for line. */
export function maskImportAttributes(text: string): MaskedAttributes {
  const clauses: Span[] = [];
  const masked = text.replace(ATTRIBUTE_CLAUSE, (whole: string, head: string, _quote: string, clause: string, offset: number) => {
    const from = offset + head.length;
    clauses.push({ from, to: from + clause.length });
    return head + clause.replace(/[^\n]/g, ' ');
  });
  assert(masked.length === text.length, 'A masked frontmatter keeps every offset');
  return { text: masked, clauses };
}

/** The clause that follows an import's source string ending at `end`, or undefined. */
export function clauseAfter(clauses: readonly Span[], text: string, end: number): Span | undefined {
  const clause = clauses.find((candidate) => candidate.from >= end && text.slice(end, candidate.from).trim() === '');
  return clause;
}
