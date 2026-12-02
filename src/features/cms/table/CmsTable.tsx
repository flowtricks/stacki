// A collection as a table: one row per item, one column per field, with the
// header pinned to the top and the title pinned to the left as both axes
// scroll. Only the rows on screen are drawn. The keyboard moves through cells
// as in a spreadsheet; copy and paste carry blocks of cells to and from one;
// chosen rows take one value for a field at once. Everything a cell holds and
// saves is the source's (tableTypes.ts): this file only lays it out.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CmsIcon, PlusIcon, SearchIcon } from '../../../ui/Icons';
import { BOUNDARY_LIMITS } from '../../../../shared/core/boundary';
import { BulkSetSheet } from './BulkSetSheet';
import { useColumnWidths } from './columnWidths';
import { FieldSheet } from './FieldSheet';
import { nameColumn, NAME_COLUMN, shownColumns } from './tableColumns';
import { TABLE_LIMITS } from './tableLimits';
import type { TableAdapter, TableColumn } from './tableTypes';
import { TableBody } from './TableBody';
import { TableHeader } from './TableHeader';
import { useTableGrid } from './useTableGrid';
import { useCoarsePointer } from '../../../ui/coarsePointer';
import { useVirtualRows } from './useVirtualRows';
import './cmsTable.css';

export function CmsTable(props: {
  readonly adapter: TableAdapter;
  readonly title: string;
  /** The header's leading control (back or close), and the list/table switch, as the host draws them. */
  readonly lead: ReactNode;
  readonly toggle: ReactNode;
}) {
  const { adapter } = props;
  const translate = useTranslate();
  const coarse = useCoarsePointer();
  const [query, setQuery] = useState('');
  const name = useMemo(() => nameColumn(translate('cms.table.name'), <CmsIcon size={12} />), [translate]);
  const columns = shownColumns(adapter, name);
  const grid = useTableGrid({ adapter, columns, query, coarse });
  const [widths, resize] = useColumnWidths(adapter.storageKey);
  const widthOf = (column: TableColumn) => widths[column.key] ?? column.widthPx;
  const rowHeightPx = coarse ? TABLE_LIMITS.rowHeightTouchPx : TABLE_LIMITS.rowHeightPx;
  const scroller = useRef<HTMLDivElement>(null);
  const drawn = useVirtualRows(scroller, grid.order.length, rowHeightPx);
  useVisibleRows(adapter, grid.order, drawn);
  const gridId = useRef(`cms-table-${Math.random().toString(36).slice(2, 10)}`).current;
  const cellId = (row: number, column: number) => `${gridId}-${row}-${column}`;
  useKeepActiveInView(scroller, cellId(grid.active.row, grid.active.column), { ...grid.active, rowHeightPx }, grid.takeReveal);
  const checkedRows = adapter.rows.filter((row) => grid.checked.has(row.key)).map((row) => row.index);
  const shownKeys = grid.order.map((index) => adapter.rows[index]?.key ?? '');
  const allChecked = shownKeys.length > 0 && shownKeys.every((key) => grid.checked.has(key));
  const sheetColumn =
    grid.editing.kind === 'sheet' ? columns.find((column) => column.key === (grid.editing.kind === 'sheet' ? grid.editing.column : '')) : undefined;
  return (
    <div className="cms-table-view" style={rowStyle(rowHeightPx)}>
      <div className="cms-detail-head cms-table-toolbar">
        {props.lead}
        <span className="cms-detail-title">{props.title}</span>
        <label className="cms-table-search">
          <SearchIcon size={12} />
          <input
            value={query}
            maxLength={BOUNDARY_LIMITS.textLengthMax}
            placeholder={translate('cms.view.search')}
            aria-label={translate('cms.view.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {props.toggle}
        {adapter.addItem !== undefined && (
          <button type="button" className="primary cms-table-new" onClick={adapter.addItem} title={translate('cms.view.newItem')}>
            <PlusIcon size={12} />
            <span className="cms-table-new-label">{translate('cms.view.newItem')}</span>
          </button>
        )}
      </div>
      <div
        ref={scroller}
        className="cms-table-scroller"
        role="grid"
        tabIndex={0}
        aria-label={props.title}
        aria-rowcount={grid.order.length + 1}
        aria-colcount={columns.length + 1}
        aria-multiselectable={true}
        aria-activedescendant={grid.editing.kind === 'none' && grid.order.length > 0 ? cellId(grid.active.row, grid.active.column) : undefined}
        onKeyDown={grid.onKeyDown}
        onCopy={grid.onCopy}
        onPaste={grid.onPaste}
      >
        <TableHeader
          columns={columns}
          widthOf={widthOf}
          sort={grid.sort}
          sortable={adapter.sortable}
          allChecked={allChecked}
          someChecked={grid.checked.size > 0}
          onCheckAll={() => grid.setChecked(allChecked ? new Set() : new Set(shownKeys))}
          onSort={grid.onSort}
          onResize={resize}
        />
        <TableBody
          adapter={adapter}
          columns={columns}
          widthOf={widthOf}
          order={grid.order}
          first={drawn.first}
          end={drawn.end}
          rowHeightPx={rowHeightPx}
          active={grid.active}
          range={grid.range}
          inline={grid.editing.kind === 'inline' ? grid.editing : undefined}
          checked={grid.checked}
          cellId={cellId}
          onCheck={(row) => grid.setChecked(toggled(grid.checked, row.key))}
          onCellPointer={(at, extend) => {
            grid.select(at, { extend });
            scroller.current?.focus({ preventScroll: true });
          }}
          onCellOpen={(at) => grid.beginEdit(at, undefined)}
          onFinishInline={(finish) => {
            grid.finishInline(finish);
            scroller.current?.focus({ preventScroll: true });
          }}
        />
        {grid.order.length === 0 && <div className="props-empty cms-table-empty">{emptyText(adapter, query, translate)}</div>}
      </div>
      {grid.checked.size > 0 && (
        <div className="cms-table-bulk" role="toolbar" aria-label={translate('cms.table.chosen', { count: checkedRows.length })}>
          <span className="cms-table-bulk-count">{translate('cms.table.chosen', { count: checkedRows.length })}</span>
          <button type="button" onClick={() => grid.setChecked(new Set())}>
            {translate('ui.cancel')}
          </button>
          <button type="button" className="primary" disabled={adapter.bulkColumns.length === 0} onClick={() => grid.setEditing({ kind: 'bulk' })}>
            {translate('cms.table.setField')}
          </button>
        </div>
      )}
      {grid.editing.kind === 'sheet' && sheetColumn !== undefined && sheetColumn.key !== NAME_COLUMN && (
        <FieldSheet
          title={sheetColumn.label}
          subtitle={adapter.rows[grid.editing.row]?.title}
          onClose={() => {
            grid.setEditing({ kind: 'none' });
            scroller.current?.focus({ preventScroll: true });
          }}
        >
          {adapter.renderEditor(grid.editing.row, sheetColumn)}
        </FieldSheet>
      )}
      {grid.editing.kind === 'bulk' && checkedRows.length > 0 && (
        <BulkSetSheet
          adapter={adapter}
          rows={checkedRows}
          onClose={() => {
            grid.setEditing({ kind: 'none' });
            scroller.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}

// The row height as a variable every row and pinned cell reads, so CSS and the window agree.
function rowStyle(rowHeightPx: number): CSSProperties & { readonly '--cms-table-row': string } {
  return { '--cms-table-row': `${rowHeightPx}px` };
}

function emptyText(adapter: TableAdapter, query: string, translate: Translator): string {
  if (adapter.rows.length === 0) {
    return translate('cms.view.nothingYet');
  }
  return translate('cms.view.noMatch', { query });
}

function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
}

// The source hears which items are on screen, so one that reads items one by one reads only those.
function useVisibleRows(adapter: TableAdapter, order: readonly number[], drawn: { readonly first: number; readonly end: number }): void {
  const notify = adapter.onVisibleRows;
  const visible = order.slice(drawn.first, drawn.end);
  const key = visible.join(',');
  useEffect(() => {
    notify?.(visible);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the visible rows
  }, [notify, key]);
}

// The active cell scrolled into view as the keyboard moves it, past the pinned header and title.
function useKeepActiveInView(
  scroller: RefObject<HTMLDivElement>,
  id: string,
  at: { readonly row: number; readonly column: number; readonly rowHeightPx: number },
  takeReveal: () => boolean,
): void {
  useEffect(() => {
    const element = scroller.current;
    if (element === null || !takeReveal()) {
      return;
    }
    const top = (at.row + 1) * at.rowHeightPx;
    if (top < element.scrollTop + at.rowHeightPx) {
      element.scrollTop = top - at.rowHeightPx;
    } else if (top + at.rowHeightPx > element.scrollTop + element.clientHeight) {
      element.scrollTop = top + at.rowHeightPx - element.clientHeight;
    }
    const cell = document.getElementById(id);
    const pinned = element.querySelector<HTMLElement>('.cms-table-head .cms-table-title');
    if (cell !== null && pinned !== null && at.column > 0) {
      const left = cell.offsetLeft - pinned.offsetLeft - pinned.offsetWidth;
      const right = cell.offsetLeft + cell.offsetWidth - element.clientWidth;
      if (cell.offsetLeft < element.scrollLeft + pinned.offsetLeft + pinned.offsetWidth) {
        element.scrollLeft = Math.max(0, left);
      } else if (right > element.scrollLeft) {
        element.scrollLeft = right;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `takeReveal` is asked only when the active cell moves
  }, [scroller, id, at.row, at.column, at.rowHeightPx]);
}
