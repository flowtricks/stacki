// The header row: a box that chooses every shown item, then each column's name with its field type's icon. A name
// opens the column's menu (a click, a right click, or Enter), as Airtable's header does: sort, filter, group, hide,
// pin, move and fit. A field's header drags sideways to move the column (useHeaderDrag.ts); Alt with Left or Right
// moves it from the keyboard. Its edge drags to resize, and a double click on the edge fits the column to its
// values. The title column stays first: it is never moved, hidden or unpinned. A required field has an asterisk.
import { useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon } from '../../../ui/Icons';
import type { CmsViewSort } from '../../../../shared/properties/cmsViews';
import { HeaderMenu, type HeaderActions } from './HeaderMenu';
import type { ColumnEdits, TableColumn } from './tableTypes';
import { TableCheck } from './TableCheck';
import type { HeaderDrag } from './useHeaderDrag';

export interface HeaderProps {
  readonly columns: readonly TableColumn[];
  readonly widthOf: (column: TableColumn) => number;
  /** The sticky offset of each pinned column, by index; undefined for a column that scrolls. */
  readonly pinnedLeft: (index: number) => number | undefined;
  readonly pinnedCount: number;
  readonly sorts: readonly CmsViewSort[];
  readonly allChecked: boolean;
  readonly someChecked: boolean;
  readonly onCheckAll: () => void;
  readonly onResize: (column: string, widthPx: number) => void;
  readonly onFit: (column: string) => void;
  readonly drag: HeaderDrag;
  readonly actions: HeaderActions;
  /** The source's own column changes, offered in each column's menu; absent where the source has none. */
  readonly fields?: ColumnEdits | undefined;
}

export function TableHeader(props: HeaderProps) {
  const translate = useTranslate();
  const [menu, setMenu] = useState<{ readonly key: string; readonly anchor: HTMLElement } | undefined>(undefined);
  const menuColumn = menu === undefined ? undefined : props.columns.find((column) => column.key === menu.key);
  return (
    <div className="cms-table-row cms-table-head" role="row" aria-rowindex={1}>
      <span className="cms-table-lead" role="columnheader" aria-colindex={1}>
        <TableCheck
          label={translate('cms.table.chooseAll')}
          state={props.allChecked ? 'on' : props.someChecked ? 'mixed' : 'off'}
          focusable={true}
          onChange={props.onCheckAll}
        />
      </span>
      {props.columns.map((column, index) => {
        const sort = props.sorts.find((entry) => entry.field === column.key);
        const left = props.pinnedLeft(index);
        const pinned = left !== undefined;
        const style: CSSProperties = {
          width: props.widthOf(column),
          ...(left === undefined ? {} : { insetInlineStart: `calc(var(--cms-table-pin-start) + ${left}px)` }),
        };
        const className = [
          'cms-table-cell cms-table-heading',
          pinned ? 'cms-table-pinned' : '',
          index === props.pinnedCount - 1 ? 'is-pin-edge' : '',
          index === 0 ? 'cms-table-title' : '',
          column.align === 'end' ? 'is-end' : '',
          props.drag.dragging?.key === column.key ? 'is-dragging' : '',
        ].join(' ');
        return (
          <span
            key={column.key}
            role="columnheader"
            data-column={column.key}
            aria-colindex={index + 2}
            aria-sort={sort === undefined ? 'none' : sort.direction}
            className={className}
            style={style}
          >
            <button
              type="button"
              className={`ghost cms-table-heading-button${sort ? ` is-${sort.direction}` : ''}`}
              data-tooltip={translate('cmsGrid.header.menu', { field: column.label })}
              aria-haspopup="menu"
              onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => {
                if (index > 0) {
                  props.drag.start(event, column);
                }
              }}
              onClick={(event) => {
                if (!props.drag.justDragged()) {
                  setMenu({ key: column.key, anchor: event.currentTarget });
                }
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ key: column.key, anchor: event.currentTarget });
              }}
              onKeyDown={(event) => {
                if (event.altKey && index > 0 && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
                  event.preventDefault();
                  const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
                  const back = (event.key === 'ArrowLeft') !== rtl;
                  props.actions.move(column.key, back ? 'left' : 'right');
                }
              }}
            >
              <span className="cms-table-heading-icon" aria-hidden="true">
                {column.icon}
              </span>
              <span className="cms-table-heading-label">{column.label}</span>
              {column.required && (
                <span className="cms-table-required" aria-label={translate('cms.table.required')}>
                  *
                </span>
              )}
              {sort && <ChevronDownIcon size={11} />}
            </button>
            <ResizeHandle column={column} widthPx={props.widthOf(column)} onResize={props.onResize} onFit={props.onFit} />
          </span>
        );
      })}
      {props.drag.barX !== undefined && <span className="cms-table-drop-bar" aria-hidden="true" style={{ left: props.drag.barX }} />}
      {menu !== undefined && menuColumn !== undefined && (
        <HeaderMenu
          anchor={menu.anchor}
          column={menuColumn}
          index={props.columns.indexOf(menuColumn)}
          count={props.columns.length}
          pinned={props.pinnedLeft(props.columns.indexOf(menuColumn)) !== undefined}
          actions={props.actions}
          fields={props.fields}
          onClose={() => setMenu(undefined)}
        />
      )}
    </div>
  );
}

// The column's edge, dragged with a mouse or pen to resize, double-clicked to fit the values. A finger scrolls the
// table instead, so the handle only shows where a pointer can hover (cmsTable.css).
function ResizeHandle(props: {
  readonly column: TableColumn;
  readonly widthPx: number;
  readonly onResize: (column: string, widthPx: number) => void;
  readonly onFit: (column: string) => void;
}) {
  const translate = useTranslate();
  const start = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (event.pointerType === 'touch') {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const element = event.currentTarget;
    const originX = event.clientX;
    const originWidth = props.widthPx;
    const rtl = getComputedStyle(element).direction === 'rtl';
    element.setPointerCapture(event.pointerId);
    const follow = (moveEvent: PointerEvent) => props.onResize(props.column.key, originWidth + (moveEvent.clientX - originX) * (rtl ? -1 : 1));
    const end = () => {
      element.removeEventListener('pointermove', follow);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
    };
    element.addEventListener('pointermove', follow);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
  };
  return (
    <span
      className="cms-table-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={translate('cms.table.resize', { field: props.column.label })}
      data-tooltip={translate('cmsGrid.header.resizeHint')}
      onPointerDown={start}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => {
        event.stopPropagation();
        props.onFit(props.column.key);
      }}
    />
  );
}
