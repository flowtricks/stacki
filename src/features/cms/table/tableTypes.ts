// The narrow interface between the CMS table and a CMS source. The table
// (CmsTable.tsx) owns layout, focus, keyboard, selection, copy and paste; a
// source adapter (local/, remote/) owns values, previews, parsing, saving and
// the field editors, which are the item editor's own components. Nothing else
// crosses: the table never reads a value's shape, and an adapter never sees
// the grid's state, so a change to one cannot break the other.
import type { ReactNode } from 'react';
import type { Result } from '../../../../shared/core/result';
import type { RefreshTarget } from '../sources/sourceRefresh';
import type { CellValue, ValueKind } from './view/viewValues';

/**
 * Whether the table may change the source's rows. `read` takes every editing affordance away (cell editors, paste,
 * clearing, a switch's click, New item, setting a field on chosen rows) and keeps reading ones: selection, copy,
 * search, sort, filter, group, saved views and the fields menu. Its header shows why (a tooltip) and Refresh.
 */
export type TableAccess =
  | { readonly kind: 'edit' }
  | {
      readonly kind: 'read';
      /** One sentence for the Read-only marker's tooltip. */
      readonly reason: string;
      /** The source could not be read at all (its parser throws): the marker shows the error state. */
      readonly errored: boolean;
      readonly refresh: RefreshTarget;
      /** `view`: an item opens to be read, its fields locked; absent, items stay closed. */
      readonly items?: 'view' | undefined;
    };

/**
 * How a cell is edited in place, as Airtable edits it. `text` and `number` type
 * into the cell; `longtext` grows a text box over the cell and its neighbours;
 * `choice` drops a list of the field's choices from the cell; `toggle` flips on
 * a click; `sheet` opens the field's own editor in a panel anchored to the cell
 * (a sheet from the bottom on a phone); `locked` takes no edit (a field the CMS
 * locks, or a value that is code).
 */
export type CellEdit = 'text' | 'number' | 'longtext' | 'choice' | 'toggle' | 'sheet' | 'locked';

/** One of a choice field's choices: the value saved, and the words shown. */
export interface ChoiceOption {
  readonly value: string;
  readonly label: string;
}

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
  /** How the view sorts, filters and groups the column's values (viewValues.ts). */
  readonly kind: ValueKind;
  /** The values a filter offers to pick from: a choice field's choices, a reference's documents; empty to type one. */
  readonly options: readonly ChoiceOption[];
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

/**
 * Changes to the source's columns themselves, where the source has them in a file of its own (a CSV source): its
 * header menu then offers them beside the view's own sort, filter and move. Each is one write and one undo step.
 */
export interface ColumnEdits {
  readonly insert: (beside: string, side: 'left' | 'right') => void;
  readonly rename: (key: string) => void;
  readonly remove: (key: string) => void;
  /** One place left or right in the source's own order, which the view's order sits over. */
  readonly move: (key: string, direction: 'left' | 'right') => void;
  /** Columns that cannot be removed (a CSV source's page address column). */
  readonly fixed: ReadonlySet<string>;
}

export interface TableAdapter {
  /** The project, whose `.stacki/cms-views.json` keeps the table's saved views. */
  readonly projectPath: string;
  readonly access: TableAccess;
  /** The collection's name in that file, the same on every machine: `local:<file>` or `remote:<connection>:<collection>`. */
  readonly viewKey: string;
  readonly rows: readonly TableRow[];
  readonly columns: readonly TableColumn[];
  /** The column pinned beside the row's checkbox; undefined pins the item's name, which is not a field. */
  readonly titleColumn: string | undefined;
  readonly cell: (row: number, column: TableColumn) => CellState;
  readonly renderPreview: (row: number, column: TableColumn) => ReactNode;
  /** The value as the view compares it; undefined while the row is not read yet. */
  readonly valueOf: (row: number, column: TableColumn) => CellValue | undefined;
  /** A `choice` cell's choices. */
  readonly choices: (row: number, column: TableColumn) => readonly ChoiceOption[];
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
  /** The value a `sheet` cell's editor starts from. */
  readonly editValue: (row: number, column: TableColumn) => unknown;
  /**
   * The field's own editor for one cell, holding a draft: nothing is saved until
   * the editor closes (`checkValue`, then `apply`), and Escape drops the draft.
   */
  readonly renderEditor: (row: number, column: TableColumn, value: unknown, onChange: (value: unknown) => void) => ReactNode;
  /** A finished draft checked against the field's rules before it is written; an error is said in a toast. */
  readonly checkValue: (row: number, column: TableColumn, value: unknown) => Result<unknown, string>;
  /** Saves one checked value from the field's own editor, as the item editor saves it (code included). */
  readonly commitEdit: (row: number, column: TableColumn, value: unknown) => void;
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
  /**
   * The view sorts, filters or groups by field values: a source that reads items one by one reads them all (up to
   * its list's bound), so the view is not only over the rows on screen. Absent where every value is at hand.
   */
  readonly onValuesWanted: ((wanted: boolean) => void) | undefined;
  /** How many items' values are read, for a source that reads them one by one; absent where all are. */
  readonly readCount: { readonly read: number; readonly total: number } | undefined;
  /** The source's own column changes; absent where columns are the source's schema, edited elsewhere. */
  readonly columnEdits?: ColumnEdits | undefined;
}
