// Which words changed inside an edited line, for the diffs that draw a line's old and new versions together:
// the AI panel's edit cards and the Files editor's change panel. Pure, so every rule is testable without a DOM.
//
// The comparison is a nicety on top of rows that are always complete, so it is capped in pairs per view, tokens per
// line and characters per line (AGENTS.md section 10): past a cap a line is drawn without word marks, never cut short.
import { assert } from '../../shared/core/assert';
import type { DiffRow } from '../lib/lineDiff';
import type { CodeLine, CodeTokenStyle } from './codeHighlight';

export const DIFF_WORD_LIMITS = {
  /** Changed-line pairs given a word comparison per view. */
  wordPairsMax: 300,
  /** A line with more tokens or characters than this is not compared word by word. */
  wordTokensMax: 160,
  wordLineCharsMax: 400,
  /** Below this share of shared text two lines are different lines, not an edit of one. */
  wordSimilarityMin: 0.4,
} as const satisfies Record<string, number>;

/** A half-open character range [start, end) inside one line. */
export type CharRange = readonly [start: number, end: number];

/** The characters that changed inside a deleted line and the added line it was edited into. */
export interface WordChange {
  readonly oldRanges: readonly CharRange[];
  readonly newRanges: readonly CharRange[];
}

/** One stretch of a coloured line: its colour, and whether the word comparison marked it. */
export interface MarkedToken {
  readonly text: string;
  readonly style: CodeTokenStyle | undefined;
  readonly marked: 'changed' | 'same';
}

const WORD_PATTERN = /[A-Za-z0-9_$]+|\s+|[^\sA-Za-z0-9_$]/g;

/**
 * Which characters differ between two versions of one line, by token (a word, a run of spaces or a
 * single symbol). Undefined when the lines are too long to compare cheaply or too different to be
 * one edit: marking every character of an unrelated pair would be noise, not a highlight.
 */
export function wordChange(oldLine: string, newLine: string): WordChange | undefined {
  if (oldLine.length > DIFF_WORD_LIMITS.wordLineCharsMax || newLine.length > DIFF_WORD_LIMITS.wordLineCharsMax) {
    return undefined;
  }
  const oldTokens = oldLine.match(WORD_PATTERN) ?? [];
  const newTokens = newLine.match(WORD_PATTERN) ?? [];
  if (oldTokens.length > DIFF_WORD_LIMITS.wordTokensMax || newTokens.length > DIFF_WORD_LIMITS.wordTokensMax) {
    return undefined;
  }
  const width = newTokens.length + 1;
  const table = new Uint16Array((oldTokens.length + 1) * width);
  for (let i = oldTokens.length - 1; i >= 0; i--) {
    for (let j = newTokens.length - 1; j >= 0; j--) {
      table[i * width + j] =
        oldTokens[i] === newTokens[j] ? (table[(i + 1) * width + j + 1] ?? 0) + 1 : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  const oldKeep = new Uint8Array(oldTokens.length);
  const newKeep = new Uint8Array(newTokens.length);
  let i = 0;
  let j = 0;
  let sharedChars = 0;
  while (i < oldTokens.length && j < newTokens.length) {
    if (oldTokens[i] === newTokens[j]) {
      oldKeep[i] = 1;
      newKeep[j] = 1;
      sharedChars += oldTokens[i]?.length ?? 0;
      i += 1;
      j += 1;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      i += 1;
    } else {
      j += 1;
    }
  }
  const longest = Math.max(oldLine.length, newLine.length);
  if (longest === 0 || sharedChars / longest < DIFF_WORD_LIMITS.wordSimilarityMin) {
    return undefined;
  }
  return { oldRanges: rangesOf(oldTokens, oldKeep), newRanges: rangesOf(newTokens, newKeep) };
}

/**
 * Word highlights for the rows of `rows`, keyed by row index. A run of deletions followed by a run
 * of additions pairs its k-th deletion with its k-th addition. Pairs are taken in file order up to
 * `wordPairsMax`, so a huge rewrite spends a bounded effort.
 */
export function wordRangesByRow(rows: readonly DiffRow[]): ReadonlyMap<number, readonly CharRange[]> {
  const byRow = new Map<number, readonly CharRange[]>();
  let pairs = 0;
  let index = 0;
  while (index < rows.length && pairs < DIFF_WORD_LIMITS.wordPairsMax) {
    if (rows[index]?.kind !== 'deleted') {
      index += 1;
      continue;
    }
    const deletedStart = index;
    while (rows[index]?.kind === 'deleted') {
      index += 1;
    }
    const addedStart = index;
    while (rows[index]?.kind === 'added') {
      index += 1;
    }
    const pairCount = Math.min(addedStart - deletedStart, index - addedStart);
    for (let offset = 0; offset < pairCount && pairs < DIFF_WORD_LIMITS.wordPairsMax; offset++) {
      const deleted = rows[deletedStart + offset];
      const added = rows[addedStart + offset];
      if (deleted !== undefined && added !== undefined) {
        pairs += 1;
        const change = wordChange(deleted.text, added.text);
        if (change !== undefined) {
          byRow.set(deletedStart + offset, change.oldRanges);
          byRow.set(addedStart + offset, change.newRanges);
        }
      }
    }
  }
  return byRow;
}

/** A coloured line cut at the edges of `ranges`, so a marked word keeps the colour of its token. */
export function markTokens(line: CodeLine, ranges: readonly CharRange[]): readonly MarkedToken[] {
  const out: MarkedToken[] = [];
  let offset = 0;
  for (const token of line) {
    let position = 0;
    while (position < token.text.length) {
      const start = offset + position;
      const range = ranges.find((candidate) => start < candidate[1]);
      const inside = range !== undefined && range[0] <= start;
      const edge = range === undefined ? Infinity : inside ? range[1] : range[0];
      const length = Math.min(token.text.length - position, edge - start);
      assert(length > 0, 'markTokens: every cut advances');
      out.push({ text: token.text.slice(position, position + length), style: token.style, marked: inside ? 'changed' : 'same' });
      position += length;
    }
    offset += token.text.length;
  }
  return out;
}

/** The merged character ranges of the tokens not kept. */
function rangesOf(tokens: readonly string[], keep: Uint8Array): readonly CharRange[] {
  const ranges: [number, number][] = [];
  let offset = 0;
  tokens.forEach((token, index) => {
    const end = offset + token.length;
    if (keep[index] === 0) {
      const last = ranges[ranges.length - 1];
      if (last !== undefined && last[1] === offset) {
        last[1] = end;
      } else {
        ranges.push([offset, end]);
      }
    }
    offset = end;
  });
  return ranges;
}
