// A table as the entries a content collection holds: what the generated loader hands Astro, built
// the same way in Stacki so the CMS shows exactly the entries the site will build.
//
//   - the id is the address column's value as a slug; an empty or repeated one is a problem,
//     because Astro would silently keep only one of two entries with the same id;
//   - fields are keyed by csvFieldKeys of the column names;
//   - an empty cell is left out, so an optional field in the schema reads it as absent rather
//     than as "" (which `z.string().url()` would refuse).

import { assert } from '../../../core/assert';
import { err, ok, type Result } from '../../../core/result';
import { csvFieldKeys, csvSlugOf } from './csvFieldKeys';
import { csvProblem } from './csvProblems';
import type { CsvProblem, ParsedTable } from './csvTypes';

export interface CsvEntry {
  readonly id: string;
  readonly data: Readonly<Record<string, string>>;
  readonly line: number;
}

export function csvEntries(table: Pick<ParsedTable, 'columns' | 'rows'>, idColumn: string): Result<readonly CsvEntry[], CsvProblem> {
  const idIndex = table.columns.findIndex((column) => column.name === idColumn);
  if (idIndex === -1) {
    return err(csvProblem('id-column-missing', undefined));
  }
  const keys = csvFieldKeys(table.columns.map((column) => column.name));
  const seen = new Set<string>();
  const entries: CsvEntry[] = [];
  for (const row of table.rows) {
    const id = csvSlugOf(row.cells[idIndex] ?? '');
    if (id === '') {
      return err(csvProblem('id-empty', { line: row.line, field: idIndex + 1 }));
    }
    if (seen.has(id)) {
      return err(csvProblem('id-duplicate', { line: row.line, field: idIndex + 1 }));
    }
    seen.add(id);
    const data: Record<string, string> = {};
    keys.forEach((key, index) => {
      const value = row.cells[index] ?? '';
      if (value !== '') {
        data[key] = value;
      }
    });
    entries.push({ id, data, line: row.line });
  }
  assert(entries.length === table.rows.length, 'csvEntries: one entry per row');
  return ok(entries);
}

/**
 * Rows Astro's file() loader would skip: it takes an entry's id from the row's `id` field, else
 * its `slug` field, and drops a row with neither (logging, not failing). For a file read by some
 * other parser than Stacki's, this says which rows would silently be missing from the site.
 * Returns 0-based row indexes, in order.
 */
export function csvRowsWithoutId(table: Pick<ParsedTable, 'columns' | 'rows'>): readonly number[] {
  // A parser that keys rows by their header (the common hand-written one) has `id` and `slug`
  // exactly where a column is named so.
  const idIndex = table.columns.findIndex((column) => column.name === 'id');
  const slugIndex = table.columns.findIndex((column) => column.name === 'slug');
  const missing: number[] = [];
  table.rows.forEach((row, index) => {
    const id = idIndex === -1 ? '' : (row.cells[idIndex] ?? '');
    const slug = slugIndex === -1 ? '' : (row.cells[slugIndex] ?? '');
    if (id === '' && slug === '') {
      missing.push(index);
    }
  });
  assert(missing.length <= table.rows.length, 'csvRowsWithoutId: at most every row');
  return missing;
}
