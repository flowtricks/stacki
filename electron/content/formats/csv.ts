// CSV as a content-entry format: every value is a string and the column order is the file.
//
// The reading and writing are the shared codec's (shared/properties/dataSources/csv/), the same
// one the Studio server and the generated site loader use; this module only adapts it to the
// entry-format contract contentEntries.ts expects (`parseData`, `applyEdits`, `DELETE`, throwing
// on a file it cannot read, as the other formats do).
//
// Only the cells that changed are rewritten: a cell nobody edited keeps the exact text it had,
// quotes included, and every untouched line comes back byte for byte. A quoted cell and a bare
// one holding the same characters are the same value, so re-quoting the whole file on save would
// be a diff of pure noise.
//
// What changed from the line-based reader this replaced: a quoted cell may hold line breaks;
// CRLF files no longer leave a stray \r in the last cell; a BOM no longer sticks to the first
// column's name; a line starting with # is a row, not a comment; the delimiter is detected
// (comma, semicolon, tab, pipe); and a file over the codec's limits is refused with the reason.

import { assert } from '../../../shared/core/assert';
import { editCsv, type CsvEdit } from '../../../shared/properties/dataSources/csv/csvEdit';
import { parseCsv } from '../../../shared/properties/dataSources/csv/csvParse';
import type { CsvDelimiterChoice, ParsedTable } from '../../../shared/properties/dataSources/csv/csvTypes';
import { writeCsv } from '../../../shared/properties/dataSources/csv/csvWrite';

const DELETE = Symbol('delete');

export interface Edit {
  readonly path: readonly (string | number)[];
  readonly value?: unknown;
}

/** The entry-format module for one delimiter choice: `.csv` detects, `.tsv` is always tab. */
export function tableFormat(delimiter: CsvDelimiterChoice): {
  readonly parseData: (text: string) => Record<string, string>[];
  readonly applyEdits: (text: string, edits: readonly Edit[]) => string;
  readonly DELETE: symbol;
} {
  return {
    parseData: (text) => rowRecords(readTable(text, delimiter)),
    applyEdits: (text, edits) => applyTableEdits(text, edits, delimiter),
    DELETE,
  };
}

const csv = tableFormat('detect');
const parseData = csv.parseData;
const applyEdits = csv.applyEdits;

// A file the codec cannot read throws, as every entry format does; the caller shows the reason.
function readTable(text: string, delimiter: CsvDelimiterChoice): ParsedTable {
  const parsed = parseCsv(text, { delimiter, header: 'first-row' });
  if (!parsed.ok) {
    throw new Error(parsed.error.message);
  }
  return parsed.value;
}

// Each row as { column name: value }; a short row's missing cells read as "", a long row's
// extra cells have no column to be read by.
function rowRecords(table: ParsedTable): Record<string, string>[] {
  const records = table.rows.map((row) => Object.fromEntries(table.columns.map((column, index) => [column.name, row.cells[index] ?? ''])));
  assert(records.length === table.rows.length, 'rowRecords: one record per row');
  return records;
}

/**
 * Edits are { path: [rowIndex, column], value }, { path: [rowIndex], value: DELETE } and, for a new
 * row after the last, { path: [rowCount], value: { column: value } }. A column the file does not
 * have cannot be written — CSV has no room for one without rewriting every row's header, which is
 * a schema change, not a content edit; a new row's values for such keys are left out.
 */
function applyTableEdits(text: string, edits: readonly Edit[], delimiter: CsvDelimiterChoice): string {
  if (edits.length === 0) {
    return text;
  }
  const table = readTable(text, delimiter);
  const changes = edits.flatMap((edit) => tableEditOf(table, edit));
  if (changes.length === 0) {
    return text;
  }
  const edited = editCsv(table, ordered(changes));
  if (!edited.ok) {
    throw new Error(edited.error.message);
  }
  return writeCsv(edited.value);
}

// The codec edit an entry edit stands for, or none when it names nothing the file has.
function tableEditOf(table: ParsedTable, edit: Edit): readonly CsvEdit[] {
  const [row, column] = edit.path;
  if (edit.path.length === 1 && row === table.rows.length) {
    return insertedRow(table, edit.value);
  }
  if (typeof row !== 'number' || row < 0 || row >= table.rows.length) {
    return [];
  }
  if (edit.path.length === 1) {
    return edit.value === DELETE ? [{ kind: 'remove-row', row }] : [];
  }
  const columnIndex = table.columns.findIndex((each) => each.name === String(column));
  if (columnIndex === -1) {
    return [];
  }
  const value = edit.value === DELETE ? '' : String(edit.value ?? '');
  return [{ kind: 'set-cell', row, column: columnIndex, value }];
}

// A new last row from a record keyed by column name; every value is written as its text.
function insertedRow(table: ParsedTable, value: unknown): readonly CsvEdit[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || table.columns.length === 0) {
    return [];
  }
  const record: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(value));
  const values = table.columns.map((each) => {
    const cell = record[each.name];
    return cell === undefined || cell === null ? '' : String(cell);
  });
  assert(values.length === table.columns.length, 'insertedRow: one value per column');
  return [{ kind: 'insert-row', at: table.rows.length, values }];
}

// Cell edits first, then row removals from the last row up: every edit's row index is the one
// the caller read, so removing a row must not shift a later edit's row.
function ordered(changes: readonly CsvEdit[]): readonly CsvEdit[] {
  const cells = changes.filter((change) => change.kind === 'set-cell');
  const inserts = changes.filter((change) => change.kind === 'insert-row');
  const removals = changes.flatMap((change) => (change.kind === 'remove-row' ? [change.row] : []));
  const unique = [...new Set(removals)].sort((left, right) => right - left);
  // A new row goes after the last before any removal, at the place its edit named.
  return [...cells, ...inserts, ...unique.map((row): CsvEdit => ({ kind: 'remove-row', row }))];
}

export { parseData, applyEdits, DELETE };
