// Reordering a Markdown table's rows and columns by drag. The table the caret is in shows a grip at the start of the
// caret's row and above the caret's column; dragging one draws the app's insertion line (DropLine.tsx, the Navigator's
// blue line) in the gap the row or column would land in, between rows or between columns, never on a cell's border
// or fill. Letting go moves it there as one step of the editor's history. The owner's rule: a list is reordered by
// dragging, never by arrows.
import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { assert } from '../../shared/core/assert';
import { richHistoryOf } from '../../shared/page/richBlockDom';
import { useTranslate } from '../lib/i18n/useTranslate';
import { DropLine } from './DropLine';
import { gridPlace, movedGfmTable } from './gfmTables';
import { DragIcon } from './Icons';

type Axis = 'row' | 'column';

/** How far a press must travel before it is a drag, so a click on a grip never moves anything. */
const DRAG_START_PX = 4;
const GRIP_PX = 16;

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

interface Drag {
  readonly axis: Axis;
  readonly from: number;
  /** The gap the line is in: 0 before the first row or column, the count after the last. */
  readonly gap: number;
  readonly line: Box;
}

export function GfmTableGrips(props: { readonly host: HTMLElement; readonly cell: HTMLTableCellElement; readonly onMoved: () => void }) {
  const translate = useTranslate();
  const [drag, setDrag] = useState<Drag>();
  const { host, cell } = props;
  const table = cell.closest('table');
  const field = host.closest('.html-field');
  if (table === null || field === null) {
    return undefined;
  }
  const box = field.getBoundingClientRect();
  const place = gridPlace(cell);
  const row = table.rows[place.row];
  const rowRect = row?.getBoundingClientRect();
  const cellRect = cell.getBoundingClientRect();
  const tableRect = table.getBoundingClientRect();
  if (rowRect === undefined) {
    return undefined;
  }
  const start = (axis: Axis, event: ReactPointerEvent<HTMLButtonElement>): void => {
    event.preventDefault();
    const origin = { x: event.clientX, y: event.clientY };
    const from = axis === 'row' ? place.row : place.column;
    let current: Drag | undefined;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent): void => {
      const travelled = Math.abs(moveEvent.clientX - origin.x) + Math.abs(moveEvent.clientY - origin.y);
      if (current === undefined && travelled < DRAG_START_PX) {
        return;
      }
      current = dragAt(table, field, axis, from, axis === 'row' ? moveEvent.clientY : moveEvent.clientX);
      setDrag(current);
    };
    const end = (): void => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', cancel);
      setDrag(undefined);
      if (current !== undefined) {
        moveLine(host, table, current);
        props.onMoved();
      }
    };
    const cancel = (): void => {
      current = undefined;
      end();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', cancel);
  };
  const grip = (axis: Axis, style: Box) => (
    <button
      type="button"
      className={`gfm-table-grip is-${axis}`}
      style={style}
      data-tooltip={translate(axis === 'row' ? 'ui.gfmTable.dragRow' : 'ui.gfmTable.dragColumn')}
      aria-label={translate(axis === 'row' ? 'ui.gfmTable.dragRow' : 'ui.gfmTable.dragColumn')}
      // The caret stays in its cell: the grips are drawn for it.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => start(axis, event)}
    >
      <DragIcon size={12} />
    </button>
  );
  return (
    <>
      {grip('row', { top: rowRect.top - box.top, left: tableRect.left - box.left - GRIP_PX - 2, width: GRIP_PX, height: rowRect.height })}
      {grip('column', { top: tableRect.top - box.top - GRIP_PX - 2, left: cellRect.left - box.left, width: cellRect.width, height: GRIP_PX })}
      {drag !== undefined && (
        <div className={`gfm-table-drop is-${drag.axis}`} style={drag.line}>
          <DropLine />
        </div>
      )}
    </>
  );
}

// The gap nearest the pointer, and where its line is drawn in the field.
function dragAt(table: HTMLTableElement, field: Element, axis: Axis, from: number, pointer: number): Drag {
  const box = field.getBoundingClientRect();
  const tableRect = table.getBoundingClientRect();
  const header = table.rows[0];
  assert(header !== undefined, 'dragAt: a table has its header row');
  const rects =
    axis === 'row' ? Array.from(table.rows, (row) => row.getBoundingClientRect()) : Array.from(header.cells, (cell) => cell.getBoundingClientRect());
  const edges = [axis === 'row' ? (rects[0]?.top ?? 0) : (rects[0]?.left ?? 0), ...rects.map((rect) => (axis === 'row' ? rect.bottom : rect.right))];
  let gap = 0;
  for (const [index, edge] of edges.entries()) {
    if (Math.abs(edge - pointer) < Math.abs((edges[gap] ?? 0) - pointer)) {
      gap = index;
    }
  }
  const at = edges[gap] ?? 0;
  const line =
    axis === 'row'
      ? { top: at - box.top - 1, left: tableRect.left - box.left, width: tableRect.width, height: 2 }
      : { top: tableRect.top - box.top, left: at - box.left - 1, width: 2, height: tableRect.height };
  assert(gap >= 0, 'dragAt: the gap is in the table');
  assert(gap <= rects.length, 'dragAt: the gap is in the table');
  return { axis, from, gap, line };
}

function moveLine(host: HTMLElement, table: HTMLTableElement, drag: Drag): void {
  const moved = movedGfmTable(table, drag.axis, drag.from, drag.gap);
  if (moved === undefined || !host.contains(table)) {
    return;
  }
  host.focus();
  richHistoryOf(host).record(() => {
    table.replaceWith(moved);
    const to = drag.gap > drag.from ? drag.gap - 1 : drag.gap;
    const target = drag.axis === 'row' ? moved.rows[to]?.cells[0] : moved.rows[0]?.cells[to];
    if (target !== undefined) {
      host.ownerDocument.getSelection()?.collapse(target, 0);
    }
  });
}
