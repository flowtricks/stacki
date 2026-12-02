// The rows a view shows, in the order it shows them: the source's rows narrowed by the search box and the view's
// filter, sorted by each of its sorts in turn, and gathered into groups when the view groups. Pure, so 5,000 rows are
// tested without a DOM and the table can run it once per change of the view or the values (useTableGrid.ts).
//
// Showing a sorted order never moves an item in the file or the CMS: the view only reorders what is drawn.
import { assert } from '../../../../../shared/core/assert';
import type { CmsViewDirection, CmsViewFilter, CmsViewSort } from '../../../../../shared/properties/cmsViews';
import { activeConditions, passes, type FilterColumn } from './viewFilter';
import { isEmptyValue, timeOf, valueText, type CellValue } from './viewValues';

/** Rows one query reads: the most items any source lists (BOUNDARY_LIMITS.itemsMax is larger, so it is checked too). */
export const QUERY_ROWS_MAX = 100_000;

export interface QueryRow {
  readonly index: number;
  readonly title: string;
}

export interface QuerySource {
  readonly rows: readonly QueryRow[];
  /** Every column the view may name, shown or hidden: a hidden field still filters and sorts. */
  readonly columns: readonly FilterColumn[];
  /** A row's value for a column; undefined while it is not read yet. */
  readonly valueOf: (row: number, column: FilterColumn) => CellValue | undefined;
}

export interface QueryView {
  readonly search: string;
  /** The columns the search reads besides the title: the shown ones, as a person reads the table. */
  readonly searchColumns: readonly string[];
  readonly sorts: readonly CmsViewSort[];
  readonly filter: CmsViewFilter;
  readonly group: CmsViewSort | undefined;
}

export interface QueryGroup {
  /** The group's value as words; '' is the group of empty cells. */
  readonly label: string;
  /** Its rows' positions in `order`: first, and how many. */
  readonly first: number;
  readonly count: number;
}

export interface QueryResult {
  readonly order: readonly number[];
  /** Absent when the view does not group. */
  readonly groups: readonly QueryGroup[] | undefined;
  /** Shown rows whose values the view needs but are not read yet. */
  readonly unread: number;
}

export function queryRows(source: QuerySource, view: QueryView): QueryResult {
  assert(source.rows.length <= QUERY_ROWS_MAX, 'queryRows: rows are bounded');
  const columns = new Map(source.columns.map((column) => [column.key, column]));
  const conditions = activeConditions(view.filter, columns);
  const sorts = view.sorts.filter((sort) => columns.has(sort.field));
  const group = view.group !== undefined && columns.has(view.group.field) ? view.group : undefined;
  const needed = new Set([...conditions.map((condition) => condition.field), ...sorts.map((sort) => sort.field), ...(group ? [group.field] : [])]);
  const searchColumns = view.searchColumns.map((key) => columns.get(key)).filter((column): column is FilterColumn => column !== undefined);
  const words = view.search.trim().toLocaleLowerCase();
  let unread = 0;
  const kept: number[] = [];
  for (const row of source.rows) {
    const valueOf = (column: FilterColumn) => source.valueOf(row.index, column);
    if (words !== '' && !matchesSearch(row, words, searchColumns, valueOf)) {
      continue;
    }
    if (!passes(conditions, view.filter.conjunction, columns, valueOf)) {
      continue;
    }
    if ([...needed].some((key) => valueOf(columns.get(key) ?? { key, kind: 'other' }) === undefined)) {
      unread += 1;
    }
    kept.push(row.index);
  }
  const keyed = sortKeys(source, kept, [...(group ? [group] : []), ...sorts], columns);
  const order = [...kept].sort((left, right) => compareRows(keyed, left, right));
  assert(order.length === kept.length, 'queryRows: sorting keeps every row');
  const groups = group === undefined ? undefined : groupsOf(order, (row) => keyed.get(row)?.[0]);
  assert(groups === undefined || groups.reduce((sum, entry) => sum + entry.count, 0) === order.length, 'queryRows: every row is in one group');
  return { order, groups, unread };
}

function matchesSearch(row: QueryRow, words: string, columns: readonly FilterColumn[], valueOf: (column: FilterColumn) => CellValue | undefined): boolean {
  if (row.title.toLocaleLowerCase().includes(words)) {
    return true;
  }
  return columns.some((column) => {
    const value = valueOf(column);
    return value !== undefined && valueText(value).toLocaleLowerCase().includes(words);
  });
}

/** One sort key of one row, ready to compare: empty sorts last whichever the direction. */
interface SortKey {
  readonly empty: boolean;
  readonly number: number | undefined;
  readonly text: string;
  readonly direction: CmsViewDirection;
}

// Each row's keys are read once, so a sort of n rows reads n values per key, not n log n.
function sortKeys(
  source: QuerySource,
  rows: readonly number[],
  sorts: readonly CmsViewSort[],
  columns: ReadonlyMap<string, FilterColumn>,
): ReadonlyMap<number, readonly SortKey[]> {
  const keys = new Map<number, readonly SortKey[]>();
  for (const row of rows) {
    keys.set(
      row,
      sorts.map((sort) => {
        const column = columns.get(sort.field);
        assert(column !== undefined, 'sortKeys: a sort names a column');
        return keyOf(source.valueOf(row, column), column, sort.direction);
      }),
    );
  }
  return keys;
}

function keyOf(value: CellValue | undefined, column: FilterColumn, direction: CmsViewDirection): SortKey {
  if (value === undefined || isEmptyValue(value)) {
    return { empty: true, number: undefined, text: '', direction };
  }
  const text = valueText(value);
  if (value.kind === 'number') {
    return { empty: false, number: value.number, text, direction };
  }
  if (value.kind === 'boolean') {
    // False before true, as Airtable sorts a checkbox.
    return { empty: false, number: value.value ? 1 : 0, text, direction };
  }
  if (column.kind === 'date') {
    return { empty: false, number: timeOf(text), text, direction };
  }
  return { empty: false, number: undefined, text, direction };
}

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareRows(keys: ReadonlyMap<number, readonly SortKey[]>, left: number, right: number): number {
  const leftKeys = keys.get(left) ?? [];
  const rightKeys = keys.get(right) ?? [];
  for (let index = 0; index < leftKeys.length; index++) {
    const compared = compareKey(leftKeys[index], rightKeys[index]);
    if (compared !== 0) {
      return compared;
    }
  }
  // Ties keep the source's own order: the sort is stable, and the saved order shows through.
  return left - right;
}

function compareKey(left: SortKey | undefined, right: SortKey | undefined): number {
  if (left === undefined || right === undefined) {
    return 0;
  }
  if (left.empty || right.empty) {
    return left.empty === right.empty ? 0 : left.empty ? 1 : -1;
  }
  const sign = left.direction === 'ascending' ? 1 : -1;
  if (left.number !== undefined && right.number !== undefined) {
    return Math.sign(left.number - right.number) * sign;
  }
  const compared = COLLATOR.compare(left.text, right.text);
  if (compared !== 0) {
    return compared * sign;
  }
  // "Apple" and "apple" read alike but are two values: kept apart, so one group never splits around the other.
  return (left.text < right.text ? -1 : left.text > right.text ? 1 : 0) * sign;
}

// Runs of equal group keys in the sorted order; the order is grouped, so each value forms one run.
function groupsOf(order: readonly number[], keyOfRow: (row: number) => SortKey | undefined): readonly QueryGroup[] {
  const groups: QueryGroup[] = [];
  let start = 0;
  for (let position = 1; position <= order.length; position++) {
    const previous = keyOfRow(order[position - 1] ?? -1);
    const current = position < order.length ? keyOfRow(order[position] ?? -1) : undefined;
    if (position === order.length || !sameGroup(previous, current)) {
      groups.push({ label: previous === undefined || previous.empty ? '' : previous.text, first: start, count: position - start });
      start = position;
    }
  }
  return order.length === 0 ? [] : groups;
}

function sameGroup(left: SortKey | undefined, right: SortKey | undefined): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  if (left.empty || right.empty) {
    return left.empty === right.empty;
  }
  return left.text === right.text;
}
