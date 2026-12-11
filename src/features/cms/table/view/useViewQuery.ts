// The view's rows for the table, worked out again only when something that decides them changes: the search, the
// view's sorts, filter or grouping, the number of items, the columns, or more items read from a CMS. Values changing
// as cells are edited do not re-run it, so a row being edited never jumps away or vanishes under the cursor, as in
// Airtable; the next change of the view puts it where it now belongs.
import { useEffect, useMemo, useRef } from 'react';
import type { CmsView } from '../../../../../shared/properties/cmsViews';
import type { TableAdapter, TableColumn } from '../tableTypes';
import { queryRows, type QueryResult } from './viewQuery';
import { NAME_COLUMN } from '../tableColumns';

export function useViewQuery(
  adapter: TableAdapter,
  /** Every column, shown or hidden: a hidden field still sorts and filters. */
  allColumns: readonly TableColumn[],
  /** The drawn columns: the search reads them. */
  shown: readonly TableColumn[],
  input: { readonly query: string; readonly view: CmsView },
): QueryResult {
  const latest = useRef({ adapter, allColumns, shown });
  latest.current = { adapter, allColumns, shown };
  const { view, query } = input;
  const wanted = view.sorts.length > 0 || view.filter.conditions.length > 0 || view.group !== undefined;
  const onWanted = adapter.onValuesWanted;
  useEffect(() => {
    onWanted?.(wanted);
  }, [onWanted, wanted]);
  const count = adapter.rows.length;
  const columnKeys = allColumns.map((column) => column.key).join('\n');
  const shownKeys = shown.map((column) => column.key).join('\n');
  const read = readStep(adapter.readCount);
  const sorts = JSON.stringify(view.sorts);
  const filter = JSON.stringify(view.filter);
  const group = JSON.stringify(view.group ?? {});
  return useMemo(
    () => {
      const current = latest.current;
      const columnByKey = new Map(current.allColumns.map((column) => [column.key, column]));
      return queryRows(
        {
          rows: current.adapter.rows,
          columns: current.allColumns.map((column) => ({ key: column.key, kind: column.kind })),
          valueOf: (row, column) => {
            if (column.key === NAME_COLUMN) {
              // The name column (a source without a title field) is not a field: it holds the item's title.
              return { kind: 'text', text: current.adapter.rows[row]?.title ?? '' };
            }
            const tableColumn = columnByKey.get(column.key);
            return tableColumn === undefined ? undefined : current.adapter.valueOf(row, tableColumn);
          },
        },
        {
          search: query,
          searchColumns: current.shown.map((column) => column.key).filter((key) => key !== NAME_COLUMN),
          sorts: view.sorts,
          filter: view.filter,
          group: view.group,
        },
      );
    },
    // Values change as cells are edited; the rows are worked out again only when these change.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the strings name the view's parts and the rows and columns read through `latest`
    [query, sorts, filter, group, count, columnKeys, shownKeys, read],
  );
}

// The rows are worked out again as items are read from a CMS, at most about a hundred times over a whole collection:
// once per item would sort thousands of rows thousands of times.
export function readStep(readCount: TableAdapter['readCount']): number {
  if (readCount === undefined) {
    return 0;
  }
  const step = Math.max(1, Math.floor(readCount.total / 100));
  return readCount.read >= readCount.total ? readCount.total : Math.floor(readCount.read / step) * step;
}
