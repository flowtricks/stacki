// The rows on screen and their cells. A row's box chooses it for a bulk set;
// its title cell carries a button that opens the item in the full editor,
// always shown, since a finger cannot hover to find it. A cell shows its
// preview, a skeleton while its item is read, or the in-cell editor.
import { useRef, type ReactNode } from 'react';
import { ChevronRightIcon } from '../../../ui/Icons';
import { Skeleton } from '../../../ui/Skeleton';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { inRange, type GridPoint, type GridRange } from './gridSelection';
import { cellOf, NAME_COLUMN } from './tableColumns';
import type { TableAdapter, TableColumn, TableRow } from './tableTypes';
import { InlineEditor, type InlineFinish } from './InlineEditor';

export interface BodyProps {
  readonly adapter: TableAdapter;
  readonly columns: readonly TableColumn[];
  readonly widthOf: (column: TableColumn) => number;
  readonly order: readonly number[];
  readonly first: number;
  readonly end: number;
  readonly rowHeightPx: number;
  readonly active: GridPoint;
  readonly range: GridRange;
  /** The cell being typed into, with the text it started from. */
  readonly inline: { readonly at: GridPoint; readonly initial: string } | undefined;
  readonly checked: ReadonlySet<string>;
  readonly cellId: (row: number, column: number) => string;
  readonly onCheck: (row: TableRow) => void;
  readonly onCellPointer: (at: GridPoint, extend: boolean) => void;
  readonly onCellOpen: (at: GridPoint) => void;
  readonly onFinishInline: (finish: InlineFinish) => void;
}

export function TableBody(props: BodyProps) {
  const rows: ReactNode[] = [];
  for (let shown = props.first; shown < props.end; shown++) {
    const index = props.order[shown];
    const row = index === undefined ? undefined : props.adapter.rows[index];
    if (row !== undefined) {
      rows.push(<BodyRow key={row.key} {...props} row={row} shown={shown} />);
    }
  }
  return (
    <>
      <div aria-hidden="true" style={{ height: props.first * props.rowHeightPx }} />
      {rows}
      <div aria-hidden="true" style={{ height: (props.order.length - props.end) * props.rowHeightPx }} />
    </>
  );
}

function BodyRow(props: BodyProps & { readonly row: TableRow; readonly shown: number }) {
  const { row, shown } = props;
  const translate = useTranslate();
  const checked = props.checked.has(row.key);
  return (
    <div
      className={`cms-table-row${shown % 2 === 1 ? ' is-odd' : ''}${checked ? ' is-checked' : ''}`}
      role="row"
      aria-rowindex={shown + 2}
      aria-selected={checked}
    >
      <span className="cms-table-lead" role="gridcell" aria-colindex={1}>
        <input
          type="checkbox"
          className="cms-table-check"
          tabIndex={-1}
          aria-label={translate('cms.table.chooseItem', { title: row.title })}
          checked={checked}
          onChange={() => props.onCheck(row)}
        />
      </span>
      {props.columns.map((column, index) => (
        <BodyCell key={column.key} {...props} column={column} at={{ row: shown, column: index }} />
      ))}
    </div>
  );
}

function BodyCell(props: BodyProps & { readonly row: TableRow; readonly column: TableColumn; readonly at: GridPoint }) {
  const { adapter, row, column, at } = props;
  const translate = useTranslate();
  const state = cellOf(adapter, row.index, column);
  const active = props.active.row === at.row && props.active.column === at.column;
  const chosen = inRange(props.range, at.row, at.column);
  const inline = props.inline !== undefined && props.inline.at.row === at.row && props.inline.at.column === at.column ? props.inline : undefined;
  const title = at.column === 0;
  // A finger taps a cell to choose it, and taps it again to edit it.
  const tapToEdit = useRef(false);
  const className = [
    'cms-table-cell',
    title ? 'cms-table-title' : '',
    active ? 'is-active' : '',
    chosen ? 'is-chosen' : '',
    `is-${state.edit}`,
    column.align === 'end' ? 'is-end' : '',
  ].join(' ');
  return (
    <span
      id={props.cellId(at.row, at.column)}
      role="gridcell"
      aria-colindex={at.column + 2}
      aria-selected={chosen}
      aria-readonly={state.edit === 'locked' || undefined}
      className={className}
      style={{ width: props.widthOf(column) }}
      onPointerDown={(event) => {
        tapToEdit.current = event.pointerType !== 'mouse' && active;
        if (event.button === 0) {
          props.onCellPointer(at, event.shiftKey);
        }
      }}
      onDoubleClick={() => props.onCellOpen(at)}
      onClick={() => {
        if (tapToEdit.current) {
          tapToEdit.current = false;
          props.onCellOpen(at);
        }
      }}
    >
      {inline !== undefined && (state.edit === 'text' || state.edit === 'number') ? (
        <InlineEditor initial={inline.initial} edit={state.edit} label={`${column.label}, ${row.title}`} onFinish={props.onFinishInline} />
      ) : state.loading ? (
        <Skeleton width="70%" height="10px" />
      ) : (
        <span className="cms-table-preview">
          <CellPreview adapter={adapter} row={row.index} column={column} />
        </span>
      )}
      {title && (
        <button
          type="button"
          tabIndex={-1}
          className="ghost cms-table-open"
          title={translate('cms.table.openItem')}
          aria-label={translate('cms.table.openItemNamed', { title: row.title })}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation();
            adapter.openItem(row.index);
          }}
        >
          <ChevronRightIcon size={11} />
        </button>
      )}
    </span>
  );
}

function CellPreview(props: { readonly adapter: TableAdapter; readonly row: number; readonly column: TableColumn }) {
  if (props.column.key === NAME_COLUMN) {
    return <span className="cms-table-name">{props.adapter.rows[props.row]?.title}</span>;
  }
  return props.adapter.renderPreview(props.row, props.column);
}
