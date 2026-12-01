// The table's state and what keys, clicks, copy and paste do to it. The
// selection lives in shown positions (gridSelection.ts); edits leave here as
// source rows and column keys, through the adapter, so sorting or searching
// can never send a value to the wrong item.
import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { assert } from '../../../../shared/core/assert';
import { reportErrorToast } from '../../../ui/errorNotices';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { gridKeyAction } from './gridKeys';
import { nextGridSort, shownOrder, type GridSort } from './gridOrder';
import { clampPoint, collapsed, moved, pasteTargets, rangeCells, rangeOf, type GridMove, type GridPoint, type GridSelection } from './gridSelection';
import { cellOf, NAME_COLUMN } from './tableColumns';
import { TABLE_LIMITS } from './tableLimits';
import { planPaste } from './tablePaste';
import type { TableAdapter, TableColumn } from './tableTypes';
import { parseTsv, toTsv } from './tsv';
import type { InlineFinish } from './InlineEditor';

export type GridEditing =
  | { readonly kind: 'none' }
  | { readonly kind: 'inline'; readonly at: GridPoint; readonly initial: string }
  | { readonly kind: 'sheet'; readonly row: number; readonly column: string }
  | { readonly kind: 'bulk' };

export interface GridInput {
  readonly adapter: TableAdapter;
  readonly columns: readonly TableColumn[];
  readonly query: string;
  /** A finger is the pointer: every edit but a switch opens the field's sheet. */
  readonly coarse: boolean;
}

export function useTableGrid(input: GridInput) {
  const { adapter, columns } = input;
  const translate = useTranslate();
  const [sort, setSort] = useState<GridSort | undefined>(undefined);
  const [selection, setSelection] = useState<GridSelection>(collapsed({ row: 0, column: 0 }));
  const [editing, setEditing] = useState<GridEditing>({ kind: 'none' });
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const order = useShownOrder(input, sort);
  const size = { rows: order.length, columns: columns.length };
  useNewRowActive(adapter.rows.length, order, setSelection);
  const active = clampPoint(selection.active, size);
  const range = rangeOf({ active, anchor: clampPoint(selection.anchor, size) });
  const sourceRow = (shown: number) => order[shown];
  const columnAt = (shown: number) => columns[shown];
  const select = (point: GridPoint, how: { readonly extend: boolean }) =>
    setSelection((previous) => (how.extend ? { active: point, anchor: previous.anchor } : collapsed(point)));
  // A cell the keyboard moves to is scrolled into view; one chosen by pointer is already in view, and
  // scrolling under the pointer between two clicks would make a double click land on another cell.
  const reveal = useRef(false);
  const move = (direction: GridMove, how: { readonly extend: boolean }) => {
    reveal.current = true;
    select(moved(active, direction, size), how);
  };

  const pasteSource = () => ({
    rows: adapter.rows,
    shownRows: order,
    shownColumns: columns,
    cell: (row: number, column: TableColumn) => cellOf(adapter, row, column),
    parse: adapter.parse,
    reasons: { notPasteable: translate('cms.table.notPasteable'), duplicate: translate('cms.table.duplicate') },
  });

  const beginEdit = (at: GridPoint, typed: string | undefined) => {
    const row = sourceRow(at.row);
    const column = columnAt(at.column);
    if (row === undefined || column === undefined) {
      return;
    }
    const state = cellOf(adapter, row, column);
    if (state.loading) {
      return;
    }
    if (column.key === NAME_COLUMN) {
      adapter.openItem(row);
      return;
    }
    switch (state.edit) {
      case 'locked':
        return;
      case 'toggle':
        adapter.apply([{ row, column: column.key, value: adapter.toggled(row, column) }]);
        return;
      case 'sheet':
        setEditing({ kind: 'sheet', row, column: column.key });
        return;
      case 'text':
      case 'number':
        if (input.coarse) {
          setEditing({ kind: 'sheet', row, column: column.key });
        } else {
          setEditing({ kind: 'inline', at, initial: typed ?? adapter.inlineText(row, column) });
        }
        return;
      default: {
        const exhaustive: never = state.edit;
        return exhaustive;
      }
    }
  };

  const finishInline = (finish: InlineFinish) => {
    if (editing.kind !== 'inline') {
      return;
    }
    const at = editing.at;
    setEditing({ kind: 'none' });
    if (finish.kind === 'cancel') {
      return;
    }
    const row = sourceRow(at.row);
    const column = columnAt(at.column);
    assert(row !== undefined, 'finishInline: the edited row is shown');
    assert(column !== undefined, 'finishInline: the edited column is shown');
    if (finish.text !== adapter.inlineText(row, column)) {
      // Typed text goes through the same checks as pasted text: the parser and a unique column's values.
      const plan = planPaste([{ row: at.row, column: at.column, text: finish.text }], pasteSource());
      if (plan.changes.length > 0) {
        adapter.apply(plan.changes);
      } else {
        // The cell keeps what it held; the toast says why the typed text was not saved.
        reportErrorToast(translate('cms.table.notSaved', { field: column.label, reason: plan.reason ?? '' }));
      }
    }
    if (finish.then === 'down') {
      reveal.current = true;
      select(moved(at, 'down', size), { extend: false });
    } else if (finish.then === 'next' || finish.then === 'previous') {
      reveal.current = true;
      select(moved(at, finish.then, size), { extend: false });
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (editing.kind !== 'none' || event.target !== event.currentTarget) {
      return;
    }
    const action = gridKeyAction(event);
    switch (action.kind) {
      case 'none':
        return;
      case 'move':
        // Tab past the last cell leaves the table, as it would leave any other control.
        if (action.move === 'next' && active.row === size.rows - 1 && active.column === size.columns - 1) {
          return;
        }
        if (action.move === 'previous' && active.row === 0 && active.column === 0) {
          return;
        }
        move(action.move, { extend: action.extend });
        break;
      case 'edit':
        beginEdit(active, undefined);
        break;
      case 'type':
        beginEdit(active, action.text);
        break;
      case 'toggle': {
        const row = sourceRow(active.row);
        const column = columnAt(active.column);
        if (row !== undefined && column !== undefined && cellOf(adapter, row, column).edit === 'toggle') {
          beginEdit(active, undefined);
        } else {
          return;
        }
        break;
      }
      case 'collapse':
        setSelection(collapsed(active));
        break;
      default: {
        const exhaustive: never = action;
        return exhaustive;
      }
    }
    event.preventDefault();
  };

  const onCopy = (event: ClipboardEvent<HTMLElement>) => {
    if (editing.kind !== 'none') {
      return;
    }
    if (rangeCells(range) > TABLE_LIMITS.copyCellsMax) {
      reportErrorToast(translate('cms.table.tooLarge'));
      event.preventDefault();
      return;
    }
    const block: string[][] = [];
    for (let shown = range.rowFirst; shown <= range.rowLast; shown++) {
      const row = sourceRow(shown);
      const line: string[] = [];
      for (let index = range.columnFirst; index <= range.columnLast; index++) {
        const column = columnAt(index);
        line.push(row === undefined || column === undefined ? '' : (cellOf(adapter, row, column).text ?? ''));
      }
      block.push(line);
    }
    event.clipboardData.setData('text/plain', toTsv(block));
    event.preventDefault();
  };

  const onPaste = (event: ClipboardEvent<HTMLElement>) => {
    if (editing.kind !== 'none' || size.rows === 0) {
      return;
    }
    event.preventDefault();
    const block = parseTsv(event.clipboardData.getData('text/plain'));
    const targets = block.ok ? pasteTargets(block.value, range, size) : undefined;
    if (targets === undefined || targets.length > TABLE_LIMITS.pasteCellsMax) {
      reportErrorToast(translate('cms.table.tooLarge'));
      return;
    }
    const plan = planPaste(targets, pasteSource());
    if (plan.changes.length > 0) {
      adapter.apply(plan.changes);
    }
    if (plan.refused > 0) {
      reportErrorToast(translate('cms.table.pasteRefused', { count: plan.refused, reason: plan.reason ?? '' }));
    }
  };

  return {
    /** Whether the last move came from the keyboard, so its cell should scroll into view; asking resets it. */
    takeReveal: () => {
      const wanted = reveal.current;
      reveal.current = false;
      return wanted;
    },
    order,
    size,
    active,
    range,
    sort,
    onSort: (column: string) => setSort((current) => nextGridSort(current, column)),
    select,
    editing,
    setEditing,
    beginEdit,
    finishInline,
    checked,
    setChecked,
    onKeyDown,
    onCopy,
    onPaste,
  };
}

// An item added from the table (New item) becomes the active row, so typing goes into it at once.
function useNewRowActive(count: number, order: readonly number[], setSelection: (selection: GridSelection) => void): void {
  const previous = useRef(count);
  useEffect(() => {
    const added = count === previous.current + 1;
    previous.current = count;
    if (added) {
      const shown = order.indexOf(count - 1);
      if (shown >= 0) {
        setSelection(collapsed({ row: shown, column: 0 }));
      }
    }
  }, [count, order, setSelection]);
}

// The shown order, kept while values change: a row being edited never jumps
// away under the cursor. It is taken again when the search, the sort or the
// number of items changes.
function useShownOrder(input: GridInput, sort: GridSort | undefined): readonly number[] {
  const { adapter, columns, query } = input;
  const latest = useRef({ adapter, columns });
  latest.current = { adapter, columns };
  const count = adapter.rows.length;
  const columnKeys = columns.map((column) => column.key).join('\n');
  const order = useMemo(
    () =>
      shownOrder(
        { rows: latest.current.adapter.rows, columns: latest.current.columns, cell: (row, column) => cellOf(latest.current.adapter, row, column) },
        query,
        sort,
      ),
    // Titles and values change as cells are edited; the order is taken again only when these change.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `count` and `columnKeys` name the rows and columns read through `latest`
    [query, sort, count, columnKeys],
  );
  assert(order.length <= count, 'useShownOrder: never more rows than items');
  return order;
}
