// The narrow interface between the CMS table and a CMS source. The table
// (CmsTable.tsx) owns layout, focus, keyboard, selection, copy and paste; a
// source adapter (local/, remote/) owns values, previews, parsing, saving and
// the field editors, which are the item editor's own components. Nothing else
// crosses: the table never reads a value's shape, and an adapter never sees
// the grid's state, so a change to one cannot break the other.
import type { ReactNode } from 'react';
import type { Result } from '../../../../shared/core/result';

/**
 * How a cell is edited in place. `text` and `number` type into the cell;
 * `toggle` flips; `sheet` opens the field's own editor over the table;
 * `locked` takes no edit (a field the CMS locks, or a value that is code).
 */
export type CellEdit = 'text' | 'number' | 'toggle' | 'sheet' | 'locked';

export interface TableColumn {
  /** The field's key; stable across renders and unique within a table. */
  readonly key: string;
  readonly label: string;
  readonly icon: ReactNode;
  /** The CMS refuses to publish or save the item without it: the header carries an asterisk. */
  readonly required: boolean;
  /** Two items may not share a value (a slug): a paste or a bulk set that would is refused. */
  readonly unique: boolean;
  /** The width the column opens at, before a person resizes it. */
  readonly widthPx: number;
  /** Numbers sit at the end of the cell, as a spreadsheet aligns them. */
  readonly align: 'start' | 'end';
}

/** One item, in the source's own order; `index` is that order, never the shown one. */
export interface TableRow {
  readonly key: string;
  readonly index: number;
  readonly title: string;
}

/** What the table needs to know about one cell to move, copy and paste through it. */
export interface CellState {
  readonly edit: CellEdit;
  /** The value as unambiguous text for copying; undefined while it loads or when it has no text form. */
  readonly text: string | undefined;
  /** Whether text pasted here can become a value: only where text converts without guessing. */
  readonly pasteable: boolean;
  /** The row's values are still being read: the cell shows a skeleton and takes no edit. */
  readonly loading: boolean;
}

/** One value written to one cell, addressed by the row's source index and the column's key. */
export interface CellChange {
  readonly row: number;
  readonly column: string;
  readonly value: unknown;
}

/** Text read as a value, or why it cannot be one, in words for a toast. */
export type ParsedCell = Result<unknown, string>;

export interface TableAdapter {
  /** A stable name for remembering column widths in this browser. */
  readonly storageKey: string;
  readonly rows: readonly TableRow[];
  readonly columns: readonly TableColumn[];
  /** The column pinned beside the row's checkbox; undefined pins the item's name, which is not a field. */
  readonly titleColumn: string | undefined;
  /** Whether column headers sort the shown order; sorting never changes the saved order. */
  readonly sortable: boolean;
  readonly cell: (row: number, column: TableColumn) => CellState;
  readonly renderPreview: (row: number, column: TableColumn) => ReactNode;
  /** The text an in-cell editor starts from. */
  readonly inlineText: (row: number, column: TableColumn) => string;
  /** The value a toggle cell takes when flipped. */
  readonly toggled: (row: number, column: TableColumn) => unknown;
  /** Text read as this cell's value: every paste and every in-cell edit goes through it. */
  readonly parse: (row: number, column: TableColumn, text: string) => ParsedCell;
  /**
   * Saves changes made together (one paste, one bulk set) as one step: one
   * write and one undo step where the source has undo, a confirmed run of
   * writes where it does not. The adapter says what failed in one toast.
   */
  readonly apply: (changes: readonly CellChange[]) => void;
  /** The field's own editor for one cell, saving as the item editor saves. */
  readonly renderEditor: (row: number, column: TableColumn) => ReactNode;
  /** Columns a bulk set can write; a locked or code field is never one. */
  readonly bulkColumns: readonly TableColumn[];
  /** The field's own editor for a value not yet saved anywhere, for a bulk set. */
  readonly renderBulkEditor: (column: TableColumn, value: unknown, onChange: (value: unknown) => void) => ReactNode;
  /** A bulk set's value checked before anything is written; an error is said in a toast. */
  readonly checkBulk: (column: TableColumn, value: unknown) => Result<unknown, string>;
  readonly openItem: (row: number) => void;
  /** Absent where the source cannot add one here. */
  readonly addItem: (() => void) | undefined;
  /** The rows on screen, so a source that reads values per item reads only those. */
  readonly onVisibleRows: ((rows: readonly number[]) => void) | undefined;
}
