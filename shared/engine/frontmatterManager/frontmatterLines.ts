// The lines a frontmatter statement takes in the floating code editor's Frontmatter window, which shows the code
// between the fences and nothing else: its line 1 is the page's line after the opening `---`. A Variables row's
// "Edit in code" opens that window on the variable's declaration (its comment included), centred and banded.
import { lineSpan, type DeclarationLines } from '../declarationLines';
import { assert } from '../../core/assert';
import type { Span } from './managerTypes';

/**
 * The window's lines for `statement`, both offsets in `source`; `frontmatter` runs from just past the opening fence
 * to the closing one (readInventory.ts). Undefined when the statement is not inside the frontmatter.
 */
export function frontmatterLines(source: string, frontmatter: Span | undefined, statement: Span): DeclarationLines | undefined {
  if (frontmatter === undefined) {
    return undefined;
  }
  if (statement.from < frontmatter.from || statement.to > frontmatter.to || statement.to > source.length) {
    return undefined;
  }
  assert(frontmatter.from <= frontmatter.to, 'frontmatterLines: the frontmatter ends on or after its start');
  const code = source.slice(frontmatter.from, frontmatter.to);
  const lines = lineSpan(code, statement.from - frontmatter.from, statement.to - frontmatter.from);
  // The code starts with the rest of the opening fence's line, which the window does not show.
  const line = lines.line - 1;
  if (line < 1) {
    return undefined;
  }
  assert(lines.lineLast - 1 >= line, 'frontmatterLines: a statement ends on or after its first line');
  return { line, lineLast: lines.lineLast - 1 };
}
