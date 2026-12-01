// The order rows are shown in: the source's own order, narrowed by the
// panel's search and sorted by a column when a header asks. Showing a sorted
// order never moves an item in the file or the CMS; it is a view.
import { assert } from '../../../../shared/core/assert';
import type { CellState, TableColumn, TableRow } from './tableTypes';

export interface GridSort {
  readonly column: string;
  readonly direction: 'ascending' | 'descending';
}

/** A header's next sort: smallest first, then largest first, then the saved order again. */
export function nextGridSort(current: GridSort | undefined, column: string): GridSort | undefined {
  if (current?.column !== column) {
    return { column, direction: 'ascending' };
  }
  return current.direction === 'ascending' ? { column, direction: 'descending' } : undefined;
}

export interface OrderSource {
  readonly rows: readonly TableRow[];
  readonly columns: readonly TableColumn[];
  readonly cell: (row: number, column: TableColumn) => CellState;
}

/** The source indices to show, in the order to show them. */
export function shownOrder(source: OrderSource, query: string, sort: GridSort | undefined): readonly number[] {
  const words = query.trim().toLocaleLowerCase();
  const matching = words === '' ? source.rows : source.rows.filter((row) => row.title.toLocaleLowerCase().includes(words));
  const indices = matching.map((row) => row.index);
  if (sort === undefined) {
    return indices;
  }
  const column = source.columns.find((candidate) => candidate.key === sort.column);
  const texts = new Map(matching.map((row) => [row.index, column === undefined ? row.title : (source.cell(row.index, column).text ?? '')]));
  const sign = sort.direction === 'ascending' ? 1 : -1;
  const sorted = [...indices].sort((left, right) => {
    const leftText = texts.get(left) ?? '';
    const rightText = texts.get(right) ?? '';
    // Empty values sit last whichever way the column sorts.
    if (leftText === '' || rightText === '') {
      return leftText === rightText ? left - right : leftText === '' ? 1 : -1;
    }
    const compared = compareText(leftText, rightText);
    return compared === 0 ? left - right : compared * sign;
  });
  assert(sorted.length === indices.length, 'shownOrder: sorting keeps every row');
  return sorted;
}

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

// Numbers compare as numbers, text as a person reads it ("Item 2" before "Item 10").
function compareText(left: string, right: string): number {
  const leftNumber = Number(left);
  const rightNumber = Number(right);
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber;
  }
  return COLLATOR.compare(left, right);
}
