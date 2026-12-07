// Where a finding's code is, for the code window: the offset inside a `<style>` or `<script>` block's text (the editor
// shows that text, so its line and column are counted there, not in the .astro file), through `end` when the finding
// names a range; a line (through `lineLast`, at `column`) of the frontmatter's own code; or a file's own line. A lint
// finding's place is worked out in src/features/audits/lint/lintGo.ts; markup findings go to their element on the canvas
// instead, so they carry none.
import { assert } from '../../../shared/core/assert';

export type AuditCodeTarget =
  | { readonly tag: 'style-block'; readonly path: readonly number[]; readonly offset: number; readonly end?: number }
  | ({ readonly tag: 'frontmatter' } & AuditCodeLines)
  | ({ readonly tag: 'file' } & AuditCodeLines);

/** A place in code by lines: 1-based, `lineLast` on or after `line`, the column on `line`. */
export interface AuditCodeLines {
  readonly line: number;
  readonly lineLast?: number;
  readonly column?: number;
}

/** The 1-based line of `offset` in `text`: the line the code window reveals for a place in a `<style>` block. */
export function lineAtOffset(text: string, offset: number): number {
  assert(Number.isSafeInteger(offset), 'lineAtOffset: an integer offset');
  assert(offset >= 0, 'lineAtOffset: a non-negative offset');
  const end = Math.min(offset, text.length);
  let line = 1;
  for (let index = 0; index < end; index++) {
    if (text.charCodeAt(index) === 10) {
      line += 1;
    }
  }
  return line;
}

/** The 1-based line and column of `offset` in `text`, clamped to the text: where the code window puts the cursor. */
export function placeAtOffset(text: string, offset: number): { readonly line: number; readonly column: number } {
  const line = lineAtOffset(text, offset);
  const end = Math.min(offset, text.length);
  const lineStart = text.lastIndexOf('\n', end - 1) + 1;
  assert(lineStart <= end, 'placeAtOffset: the line starts on or before the offset');
  return { line, column: end - lineStart + 1 };
}
