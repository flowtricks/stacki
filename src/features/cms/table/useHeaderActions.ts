// What a column's header menu, its drag and its edge do to the view: every one a view change only (useTableView.ts),
// never a change to a schema or an item. Moving a column by drag, by the menu or by Alt and an arrow all go through
// one function (viewModel.ts movedField), so they move it the same way.
import type { RefObject } from 'react';
import { assert } from '../../../../shared/core/assert';
import { TABLE_LIMITS } from './tableLimits';
import type { TableColumn } from './tableTypes';
import type { HeaderActions } from './HeaderMenu';
import { newCondition } from './view/FilterPanel';
import type { TableViewState } from './view/useTableView';
import type { ViewPanel } from './view/ViewBar';
import { dropTarget, movedField, withCondition, withHidden, withOnlySort, withPinned, withWidth } from './view/viewModel';

/** Room a fitted column keeps beside its widest value: the cell's padding and the header's icon and menu mark. */
const FIT_PADDING_PX = 44;

export interface TableHeaderActions extends HeaderActions {
  readonly resize: (key: string, widthPx: number) => void;
  /** A header dropped at `index` among the fields (0 is first after the title). */
  readonly drop: (key: string, index: number) => void;
}

export function useHeaderActions(input: {
  readonly tableView: TableViewState;
  /** The drawn columns, the title first. */
  readonly columns: readonly TableColumn[];
  readonly allColumns: readonly TableColumn[];
  readonly scroller: RefObject<HTMLDivElement>;
  readonly openPanel: (panel: ViewPanel) => void;
}): TableHeaderActions {
  const { tableView, columns } = input;
  const fields = columns.slice(1).map((column) => column.key);
  const pinned = new Set(tableView.view.pinned);
  const drop = (key: string, index: number) =>
    tableView.change((view) => {
      if (!fields.includes(key)) {
        return view;
      }
      const target = dropTarget(fields, pinned, { key, index });
      return target.before === key ? view : movedField(view, fields, target);
    });
  return {
    sort: (key, direction) => tableView.change((view) => withOnlySort(view, { field: key, direction })),
    filter: (key) => {
      const column = input.allColumns.find((candidate) => candidate.key === key);
      if (column !== undefined) {
        tableView.change((view) => withCondition(view, newCondition(column, view.filter.conditions)));
        input.openPanel('filter');
      }
    },
    group: (key) => tableView.change((view) => ({ ...view, group: { field: key, direction: 'ascending' } })),
    hide: (key) => tableView.change((view) => withHidden(view, key, { hidden: true })),
    pin: (key, how) => tableView.change((view) => withPinned(view, key, how)),
    move: (key, direction) => {
      const from = fields.indexOf(key);
      if (from < 0) {
        return;
      }
      drop(key, direction === 'left' ? Math.max(0, from - 1) : Math.min(fields.length - 1, from + 1));
    },
    fit: (key) => {
      const width = measureFit(input.scroller.current ?? undefined, key);
      if (width !== undefined) {
        tableView.change((view) => withWidth(view, key, width));
      }
    },
    resize: (key, widthPx) => tableView.change((view) => withWidth(view, key, widthPx)),
    drop,
  };
}

// The widest drawn value of a column, and its header's name, as the width the column needs to show them whole.
function measureFit(scroller: HTMLElement | undefined, key: string): number | undefined {
  if (scroller === undefined) {
    return undefined;
  }
  const selector = `[data-column="${CSS.escape(key)}"]`;
  const cells = [...scroller.querySelectorAll<HTMLElement>(selector)].slice(0, TABLE_LIMITS.fitCellsMax);
  let widest = 0;
  for (const cell of cells) {
    const content = cell.querySelector<HTMLElement>('.cms-table-preview > *, .cms-table-heading-label');
    if (content !== null) {
      widest = Math.max(widest, content.scrollWidth);
    }
  }
  assert(widest >= 0, 'measureFit: widths are never negative');
  return cells.length === 0 ? undefined : widest + FIT_PADDING_PX;
}
