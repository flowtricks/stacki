// Adding and removing a table's rows and columns in the rich text editor. An edit is made on a copy of the table, which
// then takes the original's place whole, so the editor's history of placed blocks takes it back in one step. Cells are
// read as the grid they cover, so a merged cell grows or shrinks with its rows and columns.
import { assert } from '../../shared/core/assert';
import { PASTE_LIMITS } from '../../shared/page/paste/pasteModel';

export const TABLE_ACTIONS = ['rowBelow', 'columnAfter', 'deleteRow', 'deleteColumn'] as const;
export type TableAction = (typeof TABLE_ACTIONS)[number];

/** Where a cell is among its table's rows, and the first grid column it covers. */
export interface CellPlace {
  readonly row: number;
  readonly column: number;
}

type Grid = readonly (readonly (HTMLTableCellElement | undefined)[])[];

// How many rows or columns a cell covers is set on its attribute, as the file writes it.
function span(cell: HTMLTableCellElement, name: 'rowspan' | 'colspan', covers: number): void {
  assert(covers >= 1, 'A cell covers at least its own place');
  cell.setAttribute(name, String(covers));
}

function gridOf(table: HTMLTableElement): Grid {
  const rows = Array.from(table.rows);
  const grid: (HTMLTableCellElement | undefined)[][] = rows.map(() => []);
  let covered = 0;
  rows.forEach((row, rowIndex) => {
    let column = 0;
    for (const cell of Array.from(row.cells)) {
      while (grid[rowIndex]?.[column] !== undefined) {
        column += 1;
      }
      const down = Math.min(Math.max(cell.rowSpan, 1), rows.length - rowIndex);
      const across = Math.min(Math.max(cell.colSpan, 1), PASTE_LIMITS.spanMax);
      // Every cell has its own place; what merged cells cover beyond that is bounded.
      const area = down * across - 1;
      const spread = covered + area <= PASTE_LIMITS.tableGridMax;
      covered += spread ? area : 0;
      for (let below = 0; below < (spread ? down : 1); below += 1) {
        const target = grid[rowIndex + below];
        assert(target !== undefined, 'A cell covers rows of its table');
        for (let along = 0; along < (spread ? across : 1); along += 1) {
          target[column + along] = cell;
        }
      }
      column += spread ? across : 1;
    }
  });
  return grid;
}

export function cellPlace(table: HTMLTableElement, cell: HTMLTableCellElement): CellPlace {
  const grid = gridOf(table);
  const row = Array.from(table.rows).findIndex((candidate) => candidate === cell.parentElement);
  const column = grid[row]?.indexOf(cell) ?? -1;
  assert(row >= 0, "The cell is in one of the table's rows");
  assert(column >= 0, 'The cell covers a column');
  return { row, column };
}

export function cellAt(table: HTMLTableElement, place: CellPlace): HTMLTableCellElement | undefined {
  const grid = gridOf(table);
  const row = grid[Math.min(place.row, grid.length - 1)];
  return row?.[Math.min(place.column, row.length - 1)];
}

/** The table as `action` leaves it, as a new element; undefined when nothing of it is left. `table` is not changed. */
export function editedTable(table: HTMLTableElement, action: TableAction, place: CellPlace): HTMLTableElement | undefined {
  const copy = table.cloneNode(true);
  assert(copy instanceof HTMLTableElement, 'A cloned table is a table');
  switch (action) {
    case 'rowBelow':
      insertRow(copy, place.row);
      break;
    case 'columnAfter':
      insertColumn(copy, place.column);
      break;
    case 'deleteRow':
      deleteRow(copy, place.row);
      break;
    case 'deleteColumn':
      deleteColumn(copy, place.column);
      break;
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
  Array.from(copy.querySelectorAll('thead, tbody, tfoot'))
    .filter((section) => section.children.length === 0)
    .forEach((section) => section.remove());
  return Array.from(copy.rows).some((row) => row.cells.length > 0) ? copy : undefined;
}

function emptyCell(like: Element | undefined, tag: 'td' | 'th'): HTMLTableCellElement {
  assert(like !== undefined, 'A new cell is made beside one');
  const cell = like.ownerDocument.createElement(tag);
  const align = /(?:^|\s)(align-(?:left|center|right))(?:\s|$)/.exec(like.getAttribute('class') ?? '')?.[1];
  if (align !== undefined) {
    cell.setAttribute('class', align);
  }
  cell.append(like.ownerDocument.createElement('br'));
  return cell;
}

function insertRow(table: HTMLTableElement, after: number): void {
  const grid = gridOf(table);
  const rows = Array.from(table.rows);
  const row = rows[after];
  assert(row !== undefined, 'The row is in the table');
  const made = table.ownerDocument.createElement('tr');
  const grown = new Set<Element>();
  (grid[after] ?? []).forEach((cell, column) => {
    // A cell that reaches past this row covers the new one too.
    if (cell !== undefined && grid[after + 1]?.[column] === cell) {
      if (!grown.has(cell)) {
        span(cell, 'rowspan', cell.rowSpan + 1);
        grown.add(cell);
      }
    } else {
      made.append(emptyCell(cell, 'td'));
    }
  });
  const section = row.parentElement;
  assert(section !== null, 'A row has a parent');
  if (section.tagName !== 'THEAD') {
    row.after(made);
    return;
  }
  if (row.nextElementSibling !== null) {
    row.after(made);
    return;
  }
  // The row under the header is the body's first.
  const body = table.tBodies[0] ?? table.createTBody();
  body.prepend(made);
}

function insertColumn(table: HTMLTableElement, after: number): void {
  const grid = gridOf(table);
  const done = new Set<Element>();
  Array.from(table.rows).forEach((row, index) => {
    const cell = grid[index]?.[after] ?? row.cells[row.cells.length - 1];
    if (cell === undefined || done.has(cell)) {
      return;
    }
    done.add(cell);
    if (grid[index]?.[after + 1] === cell) {
      span(cell, 'colspan', cell.colSpan + 1);
    } else if (cell.parentElement === row) {
      cell.after(emptyCell(cell, cell.tagName === 'TH' ? 'th' : 'td'));
    } else {
      // The column is covered from a row above: the new cell goes after this row's last cell before it.
      const before = (grid[index] ?? [])
        .slice(0, after)
        .reverse()
        .find((candidate) => candidate?.parentElement === row);
      const made = emptyCell(cell, 'td');
      if (before === undefined) {
        row.prepend(made);
      } else {
        before.after(made);
      }
    }
  });
}

function deleteRow(table: HTMLTableElement, index: number): void {
  const grid = gridOf(table);
  const rows = Array.from(table.rows);
  const row = rows[index];
  assert(row !== undefined, 'The row is in the table');
  const next = rows[index + 1];
  const done = new Set<Element>();
  (grid[index] ?? []).forEach((cell, column) => {
    if (cell === undefined || done.has(cell)) {
      return;
    }
    done.add(cell);
    if (cell.rowSpan <= 1) {
      return;
    }
    span(cell, 'rowspan', cell.rowSpan - 1);
    // A merged cell that began here moves down with the rows it still covers.
    if (cell.parentElement === row && next !== undefined) {
      const following = (grid[index + 1] ?? []).slice(column + 1).find((candidate) => candidate?.parentElement === next);
      next.insertBefore(cell, following ?? null); // eslint-disable-line stacki/no-null -- insertBefore appends with null
    }
  });
  const headed = row.parentElement?.tagName === 'THEAD' && table.tHead?.rows.length === 1;
  row.remove();
  // A table that had a header keeps one: the row that is now first takes its place.
  const first = table.rows[0];
  if (headed && first !== undefined) {
    for (const cell of Array.from(first.cells)) {
      const heading = emptyCell(cell, 'th');
      for (const attribute of Array.from(cell.attributes)) {
        heading.setAttribute(attribute.name, attribute.value);
      }
      heading.replaceChildren(...Array.from(cell.childNodes));
      cell.replaceWith(heading);
    }
    table.createTHead().append(first);
  }
}

function deleteColumn(table: HTMLTableElement, column: number): void {
  const grid = gridOf(table);
  const done = new Set<Element>();
  grid.forEach((cells) => {
    const cell = cells[column];
    if (cell === undefined || done.has(cell)) {
      return;
    }
    done.add(cell);
    if (cell.colSpan > 1) {
      span(cell, 'colspan', cell.colSpan - 1);
    } else {
      cell.remove();
    }
  });
}
