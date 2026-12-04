// A Markdown body's tables in the rich text editor: GFM pipe tables, which have one header row, no merged cells and an
// alignment per column. Every edit reads the table as a grid of cells, changes the grid, and builds the table again
// (header row in `<thead>` as `<th>`, the rest in `<tbody>` as `<td>`, each cell carrying its column's `align-*`
// class), so a moved row that becomes the header turns into header cells and an alignment always covers a whole
// column. The editor's own HTML tables (rich text of a CMS) keep richTextTables.ts, which keeps merged cells.
//
// Pure DOM work on copies: the caller swaps the built table in as one step of the editor's history (GfmTableTools.tsx).
import { assert } from '../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../shared/core/limits';
import type { TableAlign } from './markdownTables';

export const GFM_TABLE_LIMITS = {
  /** The largest table the size picker inserts, per side. */
  pickRowsMax: 8,
  pickColumnsMax: 8,
  /** Rows or columns an edit leaves a table with: GFM has no limit, and neither has the editor (AGENTS.md rule 11). */
  rowsMax: PLATFORM_LIMITS.arrayLengthMax,
  columnsMax: PLATFORM_LIMITS.arrayLengthMax,
} as const;

export const GFM_TABLE_ACTIONS = [
  'rowAbove',
  'rowBelow',
  'deleteRow',
  'columnBefore',
  'columnAfter',
  'deleteColumn',
  'alignLeft',
  'alignCenter',
  'alignRight',
  'alignNone',
] as const;
export type GfmTableAction = (typeof GFM_TABLE_ACTIONS)[number];

/** A cell's row and column in a table with no merged cells. */
export interface GridPlace {
  readonly row: number;
  readonly column: number;
}

/** A table read as rows of cells' content, with the alignment of each column. */
interface Grid {
  readonly rows: readonly (readonly (readonly Node[])[])[];
  readonly aligns: readonly TableAlign[];
}

/** Whether a table is one GFM can write: no merged cells, every row as wide as its header. */
export function isGfmTable(table: HTMLTableElement): boolean {
  const rows = Array.from(table.rows);
  const width = rows[0]?.cells.length ?? 0;
  if (width === 0) {
    return false;
  }
  return rows.every((row) => Array.from(row.cells).every((cell) => cell.rowSpan <= 1 && cell.colSpan <= 1));
}

/** Where a cell is: its row among the table's rows and its column among its row's cells. */
export function gridPlace(cell: HTMLTableCellElement): GridPlace {
  const row = cell.parentElement;
  assert(row instanceof HTMLTableRowElement, 'gridPlace: a cell is in a row');
  assert(row.rowIndex >= 0, 'gridPlace: the row is in a table');
  return { row: row.rowIndex, column: cell.cellIndex };
}

/** A new table of `rows` × `columns` empty cells, the first row its header. */
export function newGfmTable(document: Document, rows: number, columns: number): HTMLTableElement {
  assert(Number.isSafeInteger(rows), 'newGfmTable: a whole number of rows');
  assert(rows >= 1, 'newGfmTable: at least the header row');
  assert(Number.isSafeInteger(columns), 'newGfmTable: a whole number of columns');
  assert(columns >= 1, 'newGfmTable: at least one column');
  assert(rows <= GFM_TABLE_LIMITS.pickRowsMax, 'newGfmTable: rows within the picker');
  assert(columns <= GFM_TABLE_LIMITS.pickColumnsMax, 'newGfmTable: columns within the picker');
  const grid: Grid = {
    rows: Array.from({ length: rows }, () => Array.from({ length: columns }, () => [])),
    aligns: Array.from({ length: columns }, () => undefined),
  };
  return builtTable(document, grid);
}

/** The table `action` leaves, as a new element, and the cell the caret goes to; undefined when nothing is left. */
export function gfmEditedTable(
  table: HTMLTableElement,
  action: GfmTableAction,
  place: GridPlace,
): { readonly table: HTMLTableElement; readonly caret: GridPlace } | undefined {
  assert(isGfmTable(table), 'gfmEditedTable: a GFM table');
  const grid = gridOf(table);
  assert(place.row < grid.rows.length, 'gfmEditedTable: the row is in the table');
  assert(place.column < grid.aligns.length, 'gfmEditedTable: the column is in the table');
  const blankRow = (): readonly (readonly Node[])[] => grid.aligns.map(() => []);
  const rows = [...grid.rows];
  const aligns = [...grid.aligns];
  let caret = place;
  switch (action) {
    case 'rowAbove':
      rows.splice(place.row, 0, blankRow());
      break;
    case 'rowBelow':
      rows.splice(place.row + 1, 0, blankRow());
      caret = { row: place.row + 1, column: place.column };
      break;
    case 'deleteRow':
      rows.splice(place.row, 1);
      caret = { row: Math.min(place.row, rows.length - 1), column: place.column };
      break;
    case 'columnBefore':
    case 'columnAfter': {
      const at = action === 'columnBefore' ? place.column : place.column + 1;
      aligns.splice(at, 0, undefined);
      rows.forEach((row, index) => {
        rows[index] = [...row.slice(0, at), [], ...row.slice(at)];
      });
      caret = { row: place.row, column: at };
      break;
    }
    case 'deleteColumn':
      aligns.splice(place.column, 1);
      rows.forEach((row, index) => {
        rows[index] = row.filter((_, column) => column !== place.column);
      });
      caret = { row: place.row, column: Math.min(place.column, aligns.length - 1) };
      break;
    case 'alignLeft':
    case 'alignCenter':
    case 'alignRight':
    case 'alignNone':
      aligns[place.column] = ALIGN_OF[action];
      break;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
  if (rows.length === 0 || aligns.length === 0) {
    return undefined;
  }
  assert(rows.length <= GFM_TABLE_LIMITS.rowsMax, 'gfmEditedTable: rows within the limit');
  assert(aligns.length <= GFM_TABLE_LIMITS.columnsMax, 'gfmEditedTable: columns within the limit');
  return { table: builtTable(table.ownerDocument, { rows, aligns }), caret };
}

const ALIGN_OF = { alignLeft: 'left', alignCenter: 'center', alignRight: 'right', alignNone: undefined } as const satisfies Record<
  'alignLeft' | 'alignCenter' | 'alignRight' | 'alignNone',
  TableAlign
>;

/**
 * The table with one row or column moved from `from` into the gap `gap` (0 before the first, `count` after the last),
 * as a drag drops it; undefined when that gap leaves it where it was. A row moved to the top becomes the header.
 */
export function movedGfmTable(table: HTMLTableElement, axis: 'row' | 'column', from: number, gap: number): HTMLTableElement | undefined {
  assert(isGfmTable(table), 'movedGfmTable: a GFM table');
  const grid = gridOf(table);
  const count = axis === 'row' ? grid.rows.length : grid.aligns.length;
  assert(from >= 0, 'movedGfmTable: the moved line is in the table');
  assert(from < count, 'movedGfmTable: the moved line is in the table');
  assert(gap >= 0, 'movedGfmTable: the gap is in the table');
  assert(gap <= count, 'movedGfmTable: the gap is in the table');
  if (gap === from || gap === from + 1) {
    return undefined;
  }
  const to = gap > from ? gap - 1 : gap;
  const move = <T>(items: readonly T[]): readonly T[] => {
    // An alignment may be undefined itself, so the moved entry is taken by position, not by its value.
    assert(from < items.length, 'movedGfmTable: the moved line exists');
    const moved = items.slice(from, from + 1);
    const rest = items.filter((_, index) => index !== from);
    return [...rest.slice(0, to), ...moved, ...rest.slice(to)];
  };
  const moved = axis === 'row' ? { rows: move(grid.rows), aligns: grid.aligns } : { rows: grid.rows.map(move), aligns: move(grid.aligns) };
  return builtTable(table.ownerDocument, moved);
}

/** The column's alignment, read from the header cell as the writer reads it. */
export function columnAlign(table: HTMLTableElement, column: number): TableAlign {
  return alignOf(table.rows[0]?.cells[column]);
}

function gridOf(table: HTMLTableElement): Grid {
  const rows = Array.from(table.rows);
  const header = rows[0];
  assert(header !== undefined, 'gridOf: a table has its header row');
  const width = header.cells.length;
  const read = rows.map((row) =>
    Array.from({ length: width }, (_, column) => Array.from(row.cells[column]?.childNodes ?? []).map((node) => node.cloneNode(true))),
  );
  return { rows: read, aligns: Array.from(header.cells).map((cell) => alignOf(cell)) };
}

function alignOf(cell: HTMLTableCellElement | undefined): TableAlign {
  const align = /(?:^|\s)align-(left|center|right)(?:\s|$)/.exec(cell?.getAttribute('class') ?? '')?.[1];
  return align === 'left' || align === 'center' || align === 'right' ? align : undefined;
}

function builtTable(document: Document, grid: Grid): HTMLTableElement {
  const table = document.createElement('table');
  const body = document.createElement('tbody');
  grid.rows.forEach((cells, index) => {
    const row = document.createElement('tr');
    for (const [column, nodes] of cells.entries()) {
      const cell = document.createElement(index === 0 ? 'th' : 'td');
      const align = grid.aligns[column];
      if (align !== undefined) {
        cell.className = `align-${align}`;
      }
      const content = nodes.filter((node) => !(node.nodeType === 3 && node.textContent === ''));
      cell.append(...(content.length === 0 ? [document.createElement('br')] : content.map((node) => node.cloneNode(true))));
      row.append(cell);
    }
    if (index === 0) {
      table.createTHead().append(row);
    } else {
      body.append(row);
    }
  });
  if (body.rows.length > 0) {
    table.append(body);
  }
  assert(table.rows.length === grid.rows.length, 'builtTable: every row is built');
  assert(table.rows[0]?.cells.length === grid.aligns.length, 'builtTable: every column is built');
  return table;
}
