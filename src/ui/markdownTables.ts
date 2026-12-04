// A GFM pipe table printed lined up: every column as wide as its widest cell, the delimiter row's dashes and colons
// matching, so the table reads as one in the file too. markdownWrite.ts prints a new table this way, and a table the
// document already lines up; a table written ragged keeps its unchanged rows as they were.
import { assert } from '../../shared/core/assert';

export type TableAlign = 'left' | 'center' | 'right' | undefined;

/** The narrowest a column is printed: three dashes, as GFM's delimiter row needs at least one and reads best at three. */
const COLUMN_CHARS_MIN = 3;

/** Whether a table's lines are lined up: every row as long as the first, each with a pipe at both ends. */
export function isAlignedTable(source: string): boolean {
  const lines = source.split('\n').map((line) => line.replace(/\r$/, ''));
  const first = lines[0];
  if (first === undefined || lines.length < 2) {
    return false;
  }
  return lines.every((line) => width(line) === width(first) && line.trimStart().startsWith('|') && line.trimEnd().endsWith('|'));
}

/** The rows (the header first) as lined-up pipe table lines, with the delimiter row second. */
export function alignedTable(rows: readonly (readonly string[])[], aligns: readonly TableAlign[]): string {
  const columns = aligns.length;
  assert(columns > 0, 'alignedTable: a table has a column');
  assert(
    rows.every((row) => row.length === columns),
    'alignedTable: every row has a cell per column',
  );
  const widths = aligns.map((align, column) =>
    Math.max(COLUMN_CHARS_MIN + (align === undefined ? 0 : align === 'center' ? 2 : 1), ...rows.map((row) => width(row[column] ?? ''))),
  );
  const line = (cells: readonly string[]): string => `| ${cells.map((cell, column) => pad(cell, widths[column] ?? 0, aligns[column])).join(' | ')} |`;
  const delimiter = `| ${aligns.map((align, column) => delimiterCell(align, widths[column] ?? COLUMN_CHARS_MIN)).join(' | ')} |`;
  const [header, ...body] = rows;
  assert(header !== undefined, 'alignedTable: a table has its header row');
  const lines = [line(header), delimiter, ...body.map(line)];
  assert(lines.length === rows.length + 1, 'alignedTable: every row and the delimiter are written');
  return lines.join('\n');
}

function delimiterCell(align: TableAlign, columnWidth: number): string {
  switch (align) {
    case 'left':
      return `:${'-'.repeat(columnWidth - 1)}`;
    case 'center':
      return `:${'-'.repeat(columnWidth - 2)}:`;
    case 'right':
      return `${'-'.repeat(columnWidth - 1)}:`;
    case undefined:
      return '-'.repeat(columnWidth);
    default: {
      const exhaustive: never = align;
      return exhaustive;
    }
  }
}

function pad(cell: string, columnWidth: number, align: TableAlign): string {
  const room = Math.max(columnWidth - width(cell), 0);
  if (align === 'right') {
    return ' '.repeat(room) + cell;
  }
  if (align === 'center') {
    const before = Math.floor(room / 2);
    return ' '.repeat(before) + cell + ' '.repeat(room - before);
  }
  return cell + ' '.repeat(room);
}

// How many columns a monospaced editor gives the text: a wide (East Asian) character takes two.
function width(text: string): number {
  let columns = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    columns += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/u.test(character) || code >= 0x1f300 ? 2 : 1;
  }
  return columns;
}
