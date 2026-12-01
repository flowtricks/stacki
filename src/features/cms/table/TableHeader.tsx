// The header row: a box that chooses every shown item, then each column's
// name. A name sorts the shown order where the source allows it, and its edge
// drags to resize the column with a mouse; a required field carries an
// asterisk, as its label does in the item editor.
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ChevronDownIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { GridSort } from './gridOrder';
import { NAME_COLUMN } from './tableColumns';
import type { TableColumn } from './tableTypes';

export function TableHeader(props: {
  readonly columns: readonly TableColumn[];
  readonly widthOf: (column: TableColumn) => number;
  readonly sort: GridSort | undefined;
  /** Field columns sort; the title column always does. */
  readonly sortable: boolean;
  readonly allChecked: boolean;
  readonly someChecked: boolean;
  readonly onCheckAll: () => void;
  readonly onSort: (column: string) => void;
  readonly onResize: (column: string, widthPx: number) => void;
}) {
  const translate = useTranslate();
  return (
    <div className="cms-table-row cms-table-head" role="row" aria-rowindex={1}>
      <span className="cms-table-lead" role="columnheader" aria-colindex={1}>
        <input
          type="checkbox"
          className="cms-table-check"
          aria-label={translate('cms.table.chooseAll')}
          checked={props.allChecked}
          ref={(element) => {
            if (element !== null) {
              element.indeterminate = props.someChecked && !props.allChecked;
            }
          }}
          onChange={props.onCheckAll}
        />
      </span>
      {props.columns.map((column, index) => {
        const sorted = props.sort?.column === column.key ? props.sort.direction : undefined;
        const sortable = index === 0 || props.sortable;
        return (
          <span
            key={column.key}
            role="columnheader"
            aria-colindex={index + 2}
            aria-sort={sorted ?? 'none'}
            className={`cms-table-cell cms-table-heading${index === 0 ? ' cms-table-title' : ''}`}
            style={{ width: props.widthOf(column) }}
          >
            <button
              type="button"
              className={`ghost cms-table-heading-button${sorted ? ` is-${sorted}` : ''}`}
              disabled={!sortable}
              title={sortable ? translate(sorted === 'ascending' ? 'cmsRemote.view.sortLargest' : 'cmsRemote.view.sortSmallest') : undefined}
              onClick={() => props.onSort(column.key)}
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
              {sorted && <ChevronDownIcon size={11} />}
            </button>
            {column.key !== NAME_COLUMN && <ResizeHandle column={column} widthPx={props.widthOf(column)} onResize={props.onResize} />}
          </span>
        );
      })}
    </div>
  );
}

// The column's edge, dragged with a mouse or pen. A finger scrolls the table
// instead, so the handle only shows where a pointer can hover (cmsTable.css).
function ResizeHandle(props: { readonly column: TableColumn; readonly widthPx: number; readonly onResize: (column: string, widthPx: number) => void }) {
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
    element.setPointerCapture(event.pointerId);
    const follow = (moveEvent: PointerEvent) => props.onResize(props.column.key, originWidth + moveEvent.clientX - originX);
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
      onPointerDown={start}
      onClick={(event) => event.stopPropagation()}
    />
  );
}
