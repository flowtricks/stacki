// The lines on screen: group headings and rows. A row's box chooses it for a bulk set; its title cell carries a
// button that opens the item in the full editor, always shown, since a finger cannot hover to find it. A cell shows
// its preview, a skeleton while its item is read, or the in-cell text editor; a switch flips on a click, as
// Airtable's checkbox does. Pinned cells stay at the start edge as the table scrolls sideways.
import { useRef, type CSSProperties, type ReactNode } from 'react';
import { ChevronDownIcon, ChevronRightIcon } from '../../../ui/Icons';
import { Skeleton } from '../../../ui/Skeleton';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { inRange, type GridPoint, type GridRange } from './gridSelection';
import { cellOf, NAME_COLUMN } from './tableColumns';
import type { TableAdapter, TableColumn, TableRow } from './tableTypes';
import { InlineEditor } from './InlineEditor';
import { TableCheck } from './TableCheck';
import type { CellFinish } from './useTableGrid';
import type { TableLine } from './view/viewLayout';

export interface BodyProps {
  readonly adapter: TableAdapter;
  readonly columns: readonly TableColumn[];
  readonly widthOf: (column: TableColumn) => number;
  readonly pinnedLeft: (index: number) => number | undefined;
  readonly pinnedCount: number;
  readonly lines: readonly TableLine[];
  /** Source indices of the drawn rows, in drawn order. */
  readonly order: readonly number[];
  readonly first: number;
  readonly end: number;
  /** Each line's top, and one past the last line's bottom (useVirtualRows.ts lineOffsets). */
  readonly offsets: readonly number[];
  readonly active: GridPoint;
  readonly range: GridRange;
  /** The cell being typed into, with the text it started from. */
  readonly inline: { readonly at: GridPoint; readonly initial: string; readonly edit: 'text' | 'number' } | undefined;
  /** The cell an editor panel is open over: it keeps its ring while the panel is up. */
  readonly edited: GridPoint | undefined;
  readonly checked: ReadonlySet<string>;
  readonly cellId: (row: number, column: number) => string;
  readonly onCheck: (row: TableRow) => void;
  readonly onCellPointer: (at: GridPoint, extend: boolean) => void;
  readonly onCellOpen: (at: GridPoint) => void;
  readonly onToggle: (at: GridPoint) => void;
  readonly onFinishInline: (finish: CellFinish) => void;
  readonly onFold: (label: string) => void;
  /** A group's heading words for its value ('' is the empty group). */
  readonly groupLabel: (label: string) => string;
}

export function TableBody(props: BodyProps) {
  const lines: ReactNode[] = [];
  for (let line = props.first; line < props.end; line++) {
    const entry = props.lines[line];
    if (entry === undefined) {
      continue;
    }
    if (entry.kind === 'group') {
      lines.push(
        <GroupLine
          key={`group:${entry.label}`}
          label={entry.label}
          shown={props.groupLabel(entry.label)}
          count={entry.count}
          folded={entry.folded}
          onFold={props.onFold}
        />,
      );
      continue;
    }
    const index = props.order[entry.shown];
    const row = index === undefined ? undefined : props.adapter.rows[index];
    if (row !== undefined) {
      lines.push(<BodyRow key={row.key} {...props} row={row} shown={entry.shown} />);
    }
  }
  return (
    <>
      <div aria-hidden="true" style={{ height: props.offsets[props.first] ?? 0 }} />
      {lines}
      <div aria-hidden="true" style={{ height: (props.offsets[props.lines.length] ?? 0) - (props.offsets[props.end] ?? 0) }} />
    </>
  );
}

function GroupLine(props: {
  readonly label: string;
  readonly shown: string;
  readonly count: number;
  readonly folded: boolean;
  readonly onFold: (label: string) => void;
}) {
  const translate = useTranslate();
  const label = props.shown;
  return (
    <div className="cms-table-row cms-table-group" role="row">
      <button type="button" className="ghost cms-table-group-button" aria-expanded={!props.folded} onClick={() => props.onFold(props.label)}>
        {props.folded ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
        <span className="cms-table-group-label">{label}</span>
        <span className="cms-table-group-count">{translate('cmsGrid.group.count', { count: props.count })}</span>
      </button>
    </div>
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
        <TableCheck
          label={translate('cms.table.chooseItem', { title: row.title })}
          state={checked ? 'on' : 'off'}
          focusable={false}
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
  const edited = props.edited !== undefined && props.edited.row === at.row && props.edited.column === at.column;
  const title = at.column === 0;
  const left = props.pinnedLeft(at.column);
  // A finger taps a cell to choose it, and taps it again to edit it.
  const tapToEdit = useRef(false);
  const className = [
    'cms-table-cell',
    title ? 'cms-table-title' : '',
    left !== undefined ? 'cms-table-pinned' : '',
    at.column === props.pinnedCount - 1 ? 'is-pin-edge' : '',
    active ? 'is-active' : '',
    edited ? 'is-edited' : '',
    chosen ? 'is-chosen' : '',
    `is-${state.edit}`,
    column.align === 'end' ? 'is-end' : '',
  ].join(' ');
  const style: CSSProperties = {
    width: props.widthOf(column),
    ...(left === undefined ? {} : { insetInlineStart: `calc(var(--cms-table-pin-start) + ${left}px)` }),
  };
  return (
    <span
      id={props.cellId(at.row, at.column)}
      data-column={column.key}
      role="gridcell"
      aria-colindex={at.column + 2}
      aria-selected={chosen}
      aria-readonly={state.edit === 'locked' || undefined}
      className={className}
      style={style}
      onPointerDown={(event) => {
        tapToEdit.current = event.pointerType !== 'mouse' && active;
        if (event.button === 0) {
          props.onCellPointer(at, event.shiftKey);
        }
      }}
      onDoubleClick={() => props.onCellOpen(at)}
      onClick={(event) => {
        // A switch flips where it is clicked, as Airtable's checkbox does; the rest of the cell just chooses it.
        if (state.edit === 'toggle' && event.target instanceof Element && event.target.closest('.cms-table-switch') !== null) {
          tapToEdit.current = false;
          props.onToggle(at);
          return;
        }
        // The chevron opens the same picker as the cell does, in one click.
        if (event.target instanceof Element && event.target.closest('.cms-table-choice-chevron') !== null) {
          tapToEdit.current = false;
          props.onCellOpen(at);
          return;
        }
        if (tapToEdit.current) {
          tapToEdit.current = false;
          props.onCellOpen(at);
        }
      }}
    >
      {inline !== undefined ? (
        <InlineEditor initial={inline.initial} edit={inline.edit} label={`${column.label}, ${row.title}`} onFinish={props.onFinishInline} />
      ) : state.loading ? (
        <Skeleton width="70%" height="10px" />
      ) : (
        <>
          <span className="cms-table-preview">
            <CellPreview adapter={adapter} row={row.index} column={column} />
          </span>
          {/* A choice cell shows a chevron before it is clicked, so it reads as a dropdown; a read-only table has none to open. */}
          {state.edit === 'choice' && adapter.access.kind === 'edit' && (
            <span className="cms-table-choice-chevron" aria-hidden="true">
              <ChevronDownIcon size={11} />
            </span>
          )}
        </>
      )}
      {/* A read-only source opens no item (its editor would offer edits the source refuses), unless it opens to be read. */}
      {title && (adapter.access.kind === 'edit' || adapter.access.items === 'view') && (
        <button
          type="button"
          tabIndex={-1}
          className="ghost cms-table-open"
          data-tooltip={translate('cms.table.openItem')}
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
