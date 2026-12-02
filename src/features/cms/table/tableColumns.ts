// The columns a table shows, in order: the pinned title first, then every other
// field in the source's order. A source with no title field pins the item's
// name, which reads like a cell but is not a field: it takes no edit, and Enter
// on it opens the item.
import type { ReactNode } from 'react';
import { assert } from '../../../../shared/core/assert';
import { TABLE_LIMITS } from './tableLimits';
import type { CellState, TableAdapter, TableColumn } from './tableTypes';

/** The key of the name column a source without a title field is given; no field key starts with a NUL. */
export const NAME_COLUMN = '\u0000name';

export function nameColumn(label: string, icon: ReactNode): TableColumn {
  return { key: NAME_COLUMN, label, icon, required: false, unique: false, widthPx: 220, align: 'start', kind: 'text', options: [] };
}

export function shownColumns(adapter: Pick<TableAdapter, 'columns' | 'titleColumn'>, name: TableColumn): readonly TableColumn[] {
  const fields = adapter.columns.slice(0, TABLE_LIMITS.columnsMax);
  const title = fields.find((column) => column.key === adapter.titleColumn);
  const rest = fields.filter((column) => column !== title);
  const columns = [title ?? name, ...rest];
  assert(columns.length >= 1, 'shownColumns: a table has its title column');
  assert(new Set(columns.map((column) => column.key)).size === columns.length, 'shownColumns: every column is shown once');
  return columns;
}

/** A cell's state, answering for the name column itself and asking the source for every field. */
export function cellOf(adapter: Pick<TableAdapter, 'cell' | 'rows'>, row: number, column: TableColumn): CellState {
  if (column.key === NAME_COLUMN) {
    const title = adapter.rows[row]?.title;
    return { edit: 'locked', text: title, pasteable: false, loading: false };
  }
  return adapter.cell(row, column);
}
