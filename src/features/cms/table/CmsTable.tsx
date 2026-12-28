// A collection as an Airtable-like grid: one row per item, one column per field, with the header pinned to the top
// and the title (and any pinned field) pinned to the start edge as both axes scroll. Only the lines on screen are
// drawn. A view bar above it shows, hides, moves, pins, sorts, filters and groups fields and sets the row height, in
// saved views the team shares (view/). Cells are edited where they are (gridEditing.ts); copy and paste carry blocks
// of cells; chosen rows take one value for a field at once. Everything a cell holds and saves is the source's
// (tableTypes.ts): this file only lays it out.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { assert } from '../../../../shared/core/assert';
import { BOUNDARY_LIMITS } from '../../../../shared/core/boundary';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { EmptyState } from '../../../ui/EmptyState';
import { CmsIcon, PlusIcon, SearchIcon } from '../../../ui/Icons';
import { BulkSetSheet } from './BulkSetSheet';
import { CellEditors } from './edit/CellEditors';
import { editedPoint } from './gridEditing';
import { nameColumn, shownColumns } from './tableColumns';
import { TABLE_LIMITS } from './tableLimits';
import type { TableAdapter, TableColumn } from './tableTypes';
import { EmptyCollection } from '../EmptyCollection';
import { ReadOnlyTools } from '../sources/SourceStatus';
import { TableBody } from './TableBody';
import { TableHeader } from './TableHeader';
import { useHeaderActions } from './useHeaderActions';
import { useHeaderDrag } from './useHeaderDrag';
import { useTableGrid } from './useTableGrid';
import { useTableTips } from './TableTips';
import { revealLeft, useColumnSnap } from './useColumnSnap';
import { useCoarsePointer } from '../../../ui/coarsePointer';
import { lineOffsets, useVirtualRows } from './useVirtualRows';
import { useTableView } from './view/useTableView';
import { ViewBar, type ViewPanel } from './view/ViewBar';
import { arrangeColumns } from './view/viewModel';
import { layoutOf } from './view/viewLayout';
import { useViewQuery } from './view/useViewQuery';
import './cmsTable.css';
import './view/viewBar.css';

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
  const [panel, setPanel] = useState<ViewPanel | undefined>(undefined);
  const name = useMemo(() => nameColumn(translate('cms.table.name'), <CmsIcon size={12} />), [translate]);
  const allColumns = shownColumns(adapter, name);
  const tableView = useTableView(adapter.projectPath, adapter.viewKey, allColumns);
  const { view } = tableView;
  const arranged = arrangeColumns(allColumns, view);
  const { columns, pinnedCount } = arranged;
  const result = useViewQuery(adapter, allColumns, columns, { query, view });
  const layout = useMemo(() => layoutOf(result, tableView.folded), [result, tableView.folded]);
  const grid = useTableGrid({ adapter, columns, order: layout.order, coarse });
  const widthOf = (column: TableColumn) => view.widths[column.key] ?? column.widthPx;
  const pinnedLeft = pinnedOffsets(columns, pinnedCount, widthOf);
  const rowHeightPx = rowHeightOf(view.rowHeight, { coarse });
  const scroller = useRef<HTMLDivElement>(null);
  const groupHeightPx = rowHeightOf('short', { coarse });
  const offsets = useMemo(
    () => lineOffsets(layout.lines.map((line) => (line.kind === 'group' ? groupHeightPx : rowHeightPx))),
    [layout.lines, groupHeightPx, rowHeightPx],
  );
  const drawn = useVirtualRows(scroller, offsets);
  useVisibleRows(adapter, layout, drawn);
  const gridId = useRef(`cms-table-${Math.random().toString(36).slice(2, 10)}`).current;
  const cellId = (row: number, column: number) => `${gridId}-${row}-${column}`;
  const activeLine = layout.lineOf[grid.active.row] ?? 0;
  useKeepActiveInView(
    scroller,
    cellId(grid.active.row, grid.active.column),
    { top: offsets[activeLine] ?? 0, bottom: offsets[activeLine + 1] ?? 0, column: grid.active.column, headPx: groupHeightPx, pinnedCount },
    grid.takeReveal,
  );
  const fields = columns.slice(1).map((column) => column.key);
  const actions = useHeaderActions({ tableView, columns, allColumns, scroller, openPanel: setPanel });
  const drag = useHeaderDrag(scroller, fields, actions.drop);
  const checkedRows = adapter.rows.filter((row) => grid.checked.has(row.key)).map((row) => row.index);
  const shownKeys = layout.order.map((index) => adapter.rows[index]?.key ?? '');
  const allChecked = shownKeys.length > 0 && shownKeys.every((key) => grid.checked.has(key));
  const focusGrid = () => scroller.current?.focus({ preventScroll: true });
  const tips = useTableTips();
  const pinnedPx = columns.slice(0, pinnedCount).reduce((sum, column) => sum + widthOf(column), 0);
  useColumnSnap(scroller, { pinnedPx, layoutKey: columns.map((column) => `${column.key}:${widthOf(column)}`).join(',') });
  // A search in an empty collection says it matched nothing, as the list view's does.
  const collectionEmpty = adapter.rows.length === 0 && query.trim() === '';
  const addItem = adapter.access.kind === 'edit' ? adapter.addItem : undefined;
  return (
    <div
      className={`cms-table-view is-rows-${view.rowHeight}${grid.readOnly ? ' is-read-only' : ''}`}
      style={tableStyle(rowHeightPx, groupHeightPx)}
      onPointerOver={tips.onPointerOver}
      onPointerOut={tips.onPointerOut}
      onPointerDown={tips.hide}
      onFocus={tips.onFocus}
      onBlur={tips.hide}
    >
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
        {adapter.access.kind === 'read' && <ReadOnlyTools access={adapter.access} />}
        {addItem !== undefined && (
          <button type="button" className="primary cms-table-new" onClick={addItem} data-tip={translate('cms.view.newItem')}>
            <PlusIcon size={12} />
            <span className="cms-table-new-label">{translate('cms.view.newItem')}</span>
          </button>
        )}
      </div>
      {/* All that lies under the toolbar: the space the list view centres its empty card in (cmsTable.css). */}
      <div className={`cms-table-below${collectionEmpty ? ' is-none' : ''}`}>
        <ViewBar state={tableView} columns={allColumns} panel={panel} onPanel={setPanel} readCount={adapter.readCount} />
        {/* The frame holds the scroller and the shade at its end edge that says more columns lie past it. */}
        <div className="cms-table-frame">
          <div
            ref={scroller}
            className="cms-table-scroller"
            role="grid"
            tabIndex={0}
            aria-label={props.title}
            aria-rowcount={layout.order.length + 1}
            aria-colcount={columns.length + 1}
            aria-multiselectable={true}
            aria-activedescendant={grid.editing.kind === 'none' && layout.order.length > 0 ? cellId(grid.active.row, grid.active.column) : undefined}
            onKeyDown={grid.onKeyDown}
            onScroll={tips.hide}
            onCopy={grid.onCopy}
            onPaste={grid.onPaste}
          >
            <TableHeader
              columns={columns}
              widthOf={widthOf}
              pinnedLeft={pinnedLeft}
              pinnedCount={pinnedCount}
              sorts={view.sorts}
              allChecked={allChecked}
              someChecked={grid.checked.size > 0}
              onCheckAll={() => grid.setChecked(allChecked ? new Set() : new Set(shownKeys))}
              onResize={actions.resize}
              onFit={actions.fit}
              drag={drag}
              actions={actions}
              fields={adapter.access.kind === 'edit' ? adapter.columnEdits : undefined}
            />
            <TableBody
              adapter={adapter}
              columns={columns}
              widthOf={widthOf}
              pinnedLeft={pinnedLeft}
              pinnedCount={pinnedCount}
              lines={layout.lines}
              order={layout.order}
              first={drawn.first}
              end={drawn.end}
              offsets={offsets}
              active={grid.active}
              range={grid.range}
              inline={grid.editing.kind === 'inline' ? grid.editing : undefined}
              edited={editedPoint(grid.editing)}
              checked={grid.checked}
              cellId={cellId}
              onCheck={(row) => grid.setChecked(toggled(grid.checked, row.key))}
              onCellPointer={(at, extend) => {
                grid.select(at, { extend });
                focusGrid();
              }}
              onCellOpen={(at) => grid.beginEdit(at, undefined)}
              onToggle={(at) => grid.beginEdit(at, undefined)}
              onFinishInline={(finish) => {
                grid.finishCell(finish);
                focusGrid();
              }}
              onFold={tableView.toggleFold}
              groupLabel={(label) => groupLabel(label, allColumns.find((column) => column.key === view.group?.field)?.kind, translate)}
            />
            {collectionEmpty && (
              <div className="cms-table-none">
                <div className="cms-table-none-card">
                  <EmptyCollection title={props.title} onCreate={addItem} />
                </div>
              </div>
            )}
            {!collectionEmpty && layout.lines.length === 0 && (
              <div className="cms-table-empty">
                <EmptyState icon={<SearchIcon size={16} />} title={noMatchText(query, translate)} />
              </div>
            )}
          </div>
        </div>
      </div>
      {drag.dragging !== undefined && (
        <span className="cms-table-drag-label" aria-hidden="true" style={{ left: drag.dragging.x, top: drag.dragging.y }}>
          {drag.dragging.label}
        </span>
      )}
      {grid.checked.size > 0 && (
        <div className="cms-table-bulk" role="toolbar" aria-label={translate('cms.table.chosen', { count: checkedRows.length })}>
          <span className="cms-table-bulk-count">{translate('cms.table.chosen', { count: checkedRows.length })}</span>
          <button type="button" onClick={() => grid.setChecked(new Set())}>
            {translate('ui.cancel')}
          </button>
          {!grid.readOnly && (
            <button type="button" className="primary" disabled={adapter.bulkColumns.length === 0} onClick={() => grid.setEditing({ kind: 'bulk' })}>
              {translate('cms.table.setField')}
            </button>
          )}
        </div>
      )}
      {tips.tip}
      <CellEditors
        adapter={adapter}
        columns={columns}
        editing={grid.editing}
        coarse={coarse}
        cellId={cellId}
        grid={{ order: layout.order, finishCell: grid.finishCell, finishDraft: grid.finishDraft }}
        onDone={focusGrid}
      />
      {grid.editing.kind === 'bulk' && checkedRows.length > 0 && (
        <BulkSetSheet
          adapter={adapter}
          rows={checkedRows}
          onClose={() => {
            grid.setEditing({ kind: 'none' });
            focusGrid();
          }}
        />
      )}
    </div>
  );
}

/** A row's height for a view's row height; a finger keeps at least its 44px target. */
export function rowHeightOf(height: 'short' | 'medium' | 'tall', pointer: { readonly coarse: boolean }): number {
  const short = pointer.coarse ? TABLE_LIMITS.rowHeightTouchPx : TABLE_LIMITS.rowHeightPx;
  switch (height) {
    case 'short':
      return short;
    case 'medium':
      return Math.max(short, TABLE_LIMITS.rowHeightMediumPx);
    case 'tall':
      return Math.max(short, TABLE_LIMITS.rowHeightTallPx);
    default: {
      const exhaustive: never = height;
      return exhaustive;
    }
  }
}

/** Each pinned column's offset from the end of the box column: the widths of the pinned columns before it. */
export function pinnedOffsets(
  columns: readonly TableColumn[],
  pinnedCount: number,
  widthOf: (column: TableColumn) => number,
): (index: number) => number | undefined {
  const offsets: number[] = [];
  let left = 0;
  for (let index = 0; index < Math.min(pinnedCount, columns.length); index++) {
    offsets.push(left);
    const column = columns[index];
    assert(column !== undefined, 'pinnedOffsets: a pinned column is drawn');
    left += widthOf(column);
  }
  return (index) => offsets[index];
}

// The row height as a variable every row and pinned cell reads, so CSS and the window agree.
function tableStyle(rowHeightPx: number, shortPx: number): CSSProperties & { readonly '--cms-table-row': string; readonly '--cms-table-short': string } {
  return { '--cms-table-row': `${rowHeightPx}px`, '--cms-table-short': `${shortPx}px` };
}

// A group's heading: a switch's value as on or off, an empty value as "Empty", anything else as written.
function groupLabel(label: string, kind: TableColumn['kind'] | undefined, translate: Translator): string {
  if (label === '') {
    return translate('cmsGrid.group.empty');
  }
  if (kind === 'boolean') {
    return translate(label === 'true' ? 'cmsRemote.common.yes' : 'cmsRemote.common.no');
  }
  return label;
}

function noMatchText(query: string, translate: Translator): string {
  return query.trim() === '' ? translate('cmsGrid.filter.noMatch') : translate('cms.view.noMatch', { query });
}

function toggled(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(key)) {
    next.add(key);
  }
  return next;
}

// The source hears which items are on screen, so one that reads items one by one reads only those.
function useVisibleRows(
  adapter: TableAdapter,
  layout: { readonly lines: readonly { readonly kind: string }[]; readonly order: readonly number[] },
  drawn: { readonly first: number; readonly end: number },
): void {
  const notify = adapter.onVisibleRows;
  const visible: number[] = [];
  for (let line = drawn.first; line < drawn.end; line++) {
    const entry = layout.lines[line];
    if (entry !== undefined && 'shown' in entry && typeof entry.shown === 'number') {
      const row = layout.order[entry.shown];
      if (row !== undefined) {
        visible.push(row);
      }
    }
  }
  const key = visible.join(',');
  useEffect(() => {
    notify?.(visible);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names the visible rows
  }, [notify, key]);
}

// The active cell scrolled into view as the keyboard moves it, past the pinned header and pinned columns.
function useKeepActiveInView(
  scroller: RefObject<HTMLDivElement>,
  id: string,
  at: { readonly top: number; readonly bottom: number; readonly column: number; readonly headPx: number; readonly pinnedCount: number },
  takeReveal: () => boolean,
): void {
  useEffect(() => {
    const element = scroller.current;
    if (element === null || !takeReveal()) {
      return;
    }
    // Lines sit under the header row, which is as tall as a short row.
    const top = at.top + at.headPx;
    const bottom = at.bottom + at.headPx;
    if (top < element.scrollTop + at.headPx) {
      element.scrollTop = top - at.headPx;
    } else if (bottom > element.scrollTop + element.clientHeight) {
      element.scrollTop = bottom - element.clientHeight;
    }
    const cell = document.getElementById(id);
    if (cell !== null && at.column >= at.pinnedCount) {
      const left = revealLeft(element, { start: cell.offsetLeft, end: cell.offsetLeft + cell.offsetWidth });
      if (left !== undefined) {
        element.scrollLeft = left;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `takeReveal` is asked only when the active cell moves
  }, [scroller, id, at.top, at.bottom, at.column, at.headPx]);
}
