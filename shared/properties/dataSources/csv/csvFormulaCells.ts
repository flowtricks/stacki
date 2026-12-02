// Cells a spreadsheet app might run as a formula ("CSV injection").
//
// Stacki never changes these values: the file is the site's data, and `=SUM(A1)` may be exactly
// what a person typed. Rewriting it on save (the usual `'` prefix) would corrupt the data and
// still not protect anyone who opens the file elsewhere. Instead the interface marks such cells
// with a tip ("Spreadsheet apps may treat this as a formula."), and a later export can warn.
//
// A value is flagged when it starts with = + - or @ (OWASP's list; tab and carriage return too,
// which some apps strip before the check), unless it is a plain number like -5 or +3.5, which a
// spreadsheet reads as that number and nothing else.

import { assert } from '../../../core/assert';
import type { ParsedTable } from './csvTypes';

const FORMULA_START = /^[=+\-@\t\r]/;
const SIGNED_NUMBER = /^[+-]\d+(?:\.\d+)?$/;

export function looksLikeCsvFormula(value: string): boolean {
  if (!FORMULA_START.test(value)) {
    return false;
  }
  return !SIGNED_NUMBER.test(value);
}

/** Every flagged cell, by 0-based row and column, in reading order. */
export function csvFormulaCells(table: Pick<ParsedTable, 'rows'>): readonly { readonly row: number; readonly column: number }[] {
  const cells: { readonly row: number; readonly column: number }[] = [];
  table.rows.forEach((row, rowIndex) => {
    row.cells.forEach((value, column) => {
      if (looksLikeCsvFormula(value)) {
        cells.push({ row: rowIndex, column });
      }
    });
  });
  assert(cells.length <= table.rows.reduce((total, row) => total + row.cells.length, 0), 'csvFormulaCells: at most one flag per cell');
  return cells;
}
