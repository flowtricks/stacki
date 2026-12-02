// Tab-separated text as spreadsheets put it on the clipboard: cells split by
// tabs, rows by line breaks, and a cell holding a tab, a line break or a quote
// wrapped in quotes with its quotes doubled (Excel, Google Sheets, Numbers).
// Reading and writing follow the same rule, so a block copied from the table
// pastes back unchanged.
import { assert } from '../../../../shared/core/assert';
import type { Result } from '../../../../shared/core/result';
import { TABLE_LIMITS } from './tableLimits';

export type TextBlock = readonly (readonly string[])[];

/** A cell written so that a spreadsheet reads it back as one cell. */
export function tsvCell(text: string): string {
  if (/[\t\n\r"]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toTsv(block: TextBlock): string {
  assert(block.length <= TABLE_LIMITS.pasteLinesMax * 40, 'toTsv: a copied block is bounded by the table');
  const text = block.map((row) => row.map(tsvCell).join('\t')).join('\n');
  assert(text.split('\n').length >= block.length, 'toTsv: every row is a line');
  return text;
}

/**
 * The block of cells clipboard text holds. One trailing line break (every
 * spreadsheet adds one) is not an empty row. Rows may differ in length; a
 * missing cell is an empty one for the caller to decide about.
 */
export function parseTsv(text: string): Result<TextBlock, 'tooLarge'> {
  if (text.length > TABLE_LIMITS.clipboardCharsMax) {
    return { ok: false, error: 'tooLarge' };
  }
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let index = 0;
  // Each pass consumes at least one character, so the loop ends within the text's length.
  while (index < text.length) {
    const character = text[index] ?? '';
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 2;
          continue;
        }
        quoted = false;
        index += 1;
        continue;
      }
      cell += character;
      index += 1;
      continue;
    }
    if (character === '"' && cell === '') {
      quoted = true;
      index += 1;
      continue;
    }
    if (character === '\t') {
      row.push(cell);
      cell = '';
      index += 1;
      continue;
    }
    if (character === '\n' || character === '\r') {
      row.push(cell);
      rows.push(row);
      if (rows.length > TABLE_LIMITS.pasteLinesMax) {
        return { ok: false, error: 'tooLarge' };
      }
      row = [];
      cell = '';
      index += character === '\r' && text[index + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += character;
    index += 1;
  }
  const trailing = cell !== '' || row.length > 0;
  if (trailing) {
    row.push(cell);
    rows.push(row);
  }
  if (rows.length === 0) {
    rows.push(['']);
  }
  assert(
    rows.every((line) => line.length > 0),
    'parseTsv: every row holds a cell',
  );
  return { ok: true, value: rows };
}
