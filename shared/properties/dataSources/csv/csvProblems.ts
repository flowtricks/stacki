// The one place a CSV problem's sentence is written, so every reader of the codec (Desktop,
// Studio, tests) says the same thing and a test can pin it. The sentences are for a designer or
// a client, not a developer: they say what is wrong with the file and where, never a code.
// The interface shows them through its own translated catalogue keyed by `code`; these English
// sentences are what logs and the generated loader's build errors carry.

import { CSV_LIMITS } from './csvLimits';
import type { CsvPosition, CsvProblem, CsvProblemCode } from './csvTypes';

const count = (value: number): string => value.toLocaleString('en-US');
const megabytes = (bytes: number): string => `${Math.floor(bytes / (1024 * 1024))} MB`;

// i18n-ignore: Log and build-error text; the interface translates by problem code.
const MESSAGES = {
  'bytes-over-limit': () => `This file is larger than ${megabytes(CSV_LIMITS.bytesMax)}.`,
  'rows-over-limit': () => `This file has more than ${count(CSV_LIMITS.rowsMax)} rows.`,
  'columns-over-limit': (line) => `Line ${line} has more than ${count(CSV_LIMITS.columnsMax)} columns.`,
  'cell-over-limit': (line) => `A cell on line ${line} is longer than ${count(CSV_LIMITS.cellCharsMax)} characters.`,
  'header-over-limit': (line) => `A column name on line ${line} is longer than ${count(CSV_LIMITS.headerCharsMax)} characters.`,
  'blank-lines-over-limit': () => `This file has more than ${count(CSV_LIMITS.blankLinesMax)} empty lines.`,
  'quote-unclosed': (line) => `A quote opened on line ${line} is never closed.`,
  'encoding-invalid': () => 'Save this file as UTF-8 to edit it here.',
  'encoding-utf16': () => 'Save this file as UTF-8 to edit it here.',
  'edit-row-missing': () => 'That row is no longer in the file. Reload it and try again.',
  'edit-column-missing': () => 'That column is no longer in the file. Reload it and try again.',
  'edit-cells-count': () => 'A new row needs one value for each column.',
  'edit-column-name-empty': () => 'Give the column a name.',
  'edit-column-name-taken': () => 'Another column already has that name.',
  'edit-last-column': () => 'A table needs at least one column.',
  'edit-no-header': () => 'This file has no row of column names to change.',
  'edits-over-limit': () => `Change at most ${count(CSV_LIMITS.editsMax)} cells at once.`,
  'id-column-missing': () => 'The column used for page addresses is not in this file.',
  'id-empty': (line) => `The row on line ${line} has no page address.`,
  'id-duplicate': (line) => `The row on line ${line} has the same page address as an earlier row.`,
} as const satisfies Record<CsvProblemCode, (line: number) => string>;

/** A problem with its sentence; `at` is where in the file, when the problem has a place. */
export function csvProblem(code: CsvProblemCode, at: CsvPosition | undefined): CsvProblem {
  const line = at === undefined ? 0 : at.line;
  return { code, message: MESSAGES[code](line), at };
}
