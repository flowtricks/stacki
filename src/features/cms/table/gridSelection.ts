// Where the keyboard is in the table, in shown positions: a row of the shown
// order and a column of the shown columns. The active cell is where typing
// goes; the anchor is the other corner of a block chosen with Shift, so a
// block is always the rectangle between the two. Everything here is a pure
// function of positions and the table's size, so it is tested without a DOM.
import { assert } from '../../../../shared/core/assert';

export interface GridPoint {
  readonly row: number;
  readonly column: number;
}

export interface GridSelection {
  readonly active: GridPoint;
  readonly anchor: GridPoint;
}

export interface GridSize {
  readonly rows: number;
  readonly columns: number;
}

/** The rectangle a selection covers, first to last inclusive on each axis. */
export interface GridRange {
  readonly rowFirst: number;
  readonly rowLast: number;
  readonly columnFirst: number;
  readonly columnLast: number;
}

export type GridMove = 'up' | 'down' | 'left' | 'right' | 'rowStart' | 'rowEnd' | 'next' | 'previous';

export function collapsed(point: GridPoint): GridSelection {
  return { active: point, anchor: point };
}

/** A point kept inside the table; an empty table keeps the origin. */
export function clampPoint(point: GridPoint, size: GridSize): GridPoint {
  const row = Math.min(Math.max(point.row, 0), Math.max(size.rows - 1, 0));
  const column = Math.min(Math.max(point.column, 0), Math.max(size.columns - 1, 0));
  assert(row >= 0, 'clampPoint: rows start at zero');
  assert(column >= 0, 'clampPoint: columns start at zero');
  return { row, column };
}

/** Where a key moves the active cell. Tab runs along a row and on to the next one, as a spreadsheet's does. */
export function moved(point: GridPoint, move: GridMove, size: GridSize): GridPoint {
  assert(size.columns > 0, 'moved: a table has a column');
  switch (move) {
    case 'up':
      return clampPoint({ row: point.row - 1, column: point.column }, size);
    case 'down':
      return clampPoint({ row: point.row + 1, column: point.column }, size);
    case 'left':
      return clampPoint({ row: point.row, column: point.column - 1 }, size);
    case 'right':
      return clampPoint({ row: point.row, column: point.column + 1 }, size);
    case 'rowStart':
      return clampPoint({ row: point.row, column: 0 }, size);
    case 'rowEnd':
      return clampPoint({ row: point.row, column: size.columns - 1 }, size);
    case 'next':
      if (point.column < size.columns - 1) {
        return { row: point.row, column: point.column + 1 };
      }
      return point.row < size.rows - 1 ? { row: point.row + 1, column: 0 } : point;
    case 'previous':
      if (point.column > 0) {
        return { row: point.row, column: point.column - 1 };
      }
      return point.row > 0 ? { row: point.row - 1, column: size.columns - 1 } : point;
    default: {
      const exhaustive: never = move;
      return exhaustive;
    }
  }
}

export function rangeOf(selection: GridSelection): GridRange {
  const range = {
    rowFirst: Math.min(selection.active.row, selection.anchor.row),
    rowLast: Math.max(selection.active.row, selection.anchor.row),
    columnFirst: Math.min(selection.active.column, selection.anchor.column),
    columnLast: Math.max(selection.active.column, selection.anchor.column),
  };
  assert(range.rowFirst <= range.rowLast, 'rangeOf: rows are ordered');
  assert(range.columnFirst <= range.columnLast, 'rangeOf: columns are ordered');
  return range;
}

export function inRange(range: GridRange, row: number, column: number): boolean {
  if (row < range.rowFirst || row > range.rowLast) {
    return false;
  }
  return column >= range.columnFirst && column <= range.columnLast;
}

export function rangeCells(range: GridRange): number {
  return (range.rowLast - range.rowFirst + 1) * (range.columnLast - range.columnFirst + 1);
}

/** One pasted cell's place: its shown position and the text going there. */
export interface PasteTarget {
  readonly row: number;
  readonly column: number;
  readonly text: string;
}

/**
 * Where a pasted block lands. One value pasted over a chosen block fills it,
 * as a spreadsheet does; any other block starts at the block's top-left cell
 * and keeps its own shape, cut at the table's edges, never wrapped.
 */
export function pasteTargets(block: readonly (readonly string[])[], range: GridRange, size: GridSize): readonly PasteTarget[] {
  assert(block.length > 0, 'pasteTargets: a block holds a row');
  const single = block.length === 1 && block[0]?.length === 1;
  const targets: PasteTarget[] = [];
  if (single) {
    const text = block[0]?.[0] ?? '';
    for (let row = range.rowFirst; row <= range.rowLast; row++) {
      for (let column = range.columnFirst; column <= range.columnLast; column++) {
        targets.push({ row, column, text });
      }
    }
    return targets;
  }
  for (let offsetRow = 0; offsetRow < block.length; offsetRow++) {
    const row = range.rowFirst + offsetRow;
    if (row >= size.rows) {
      break;
    }
    const line = block[offsetRow] ?? [];
    for (let offsetColumn = 0; offsetColumn < line.length; offsetColumn++) {
      const column = range.columnFirst + offsetColumn;
      if (column >= size.columns) {
        break;
      }
      targets.push({ row, column, text: line[offsetColumn] ?? '' });
    }
  }
  assert(
    targets.every((target) => target.row < size.rows),
    'pasteTargets: targets stay inside the table',
  );
  return targets;
}
