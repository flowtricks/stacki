// A column moved by dragging its header, as in Airtable: press a field's header and move sideways (a finger holds
// it a moment first, so a swipe still scrolls), a filled bar shows where it will land, the table scrolls by itself
// near either edge, and releasing moves it. Dropping among the pinned columns pins it, past them unpins it
// (viewModel.ts dropTarget). The title column stays first and is not dragged. Only the view changes.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { assert } from '../../../../shared/core/assert';

/** How far a mouse moves before a press becomes a drag, so a click still opens the header menu. */
const DRAG_SLOP_PX = 4;
/** How long a finger holds a header before it lifts, and how far it may wander meanwhile. */
const HOLD_MS = 380;
const HOLD_SLOP_PX = 8;
/** Within this distance of the scroller's side the table scrolls, faster nearer the edge. */
const EDGE_PX = 48;
const EDGE_SPEED_PX_MAX = 18;

export interface HeaderDrag {
  /** The field being dragged, its label and where the pointer is, for the floating label. */
  readonly dragging: { readonly key: string; readonly label: string; readonly x: number; readonly y: number } | undefined;
  /** Where the bar is drawn: the x of the drop edge, relative to the header row. */
  readonly barX: number | undefined;
  readonly start: (event: ReactPointerEvent<HTMLElement>, column: { readonly key: string; readonly label: string }) => void;
  /** True right after a drag ends, so the click that follows the release does not open the menu. */
  readonly justDragged: () => boolean;
}

export function useHeaderDrag(
  scroller: RefObject<HTMLDivElement>,
  /** The field keys in drawn order, without the title. */
  fields: readonly string[],
  onDrop: (key: string, index: number) => void,
): HeaderDrag {
  const [dragging, setDragging] = useState<HeaderDrag['dragging']>(undefined);
  const [barX, setBarX] = useState<number | undefined>(undefined);
  const dragged = useRef(false);
  const cleanup = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => cleanup.current?.(), []);
  const start = (event: ReactPointerEvent<HTMLElement>, column: { readonly key: string; readonly label: string }) => {
    if (event.button !== 0 || !fields.includes(column.key)) {
      return;
    }
    const element = event.currentTarget;
    const touch = event.pointerType === 'touch';
    const origin = { x: event.clientX, y: event.clientY };
    let lifted = false;
    let place: number | undefined;
    let pointerX = origin.x;
    let frame = 0;
    let hold: ReturnType<typeof setTimeout> | undefined;
    const lift = () => {
      lifted = true;
      dragged.current = true;
      element.setPointerCapture(event.pointerId);
      setDragging({ key: column.key, label: column.label, x: pointerX, y: origin.y });
    };
    if (touch) {
      hold = setTimeout(lift, HOLD_MS);
    }
    const track = () => {
      const box = scroller.current;
      if (box === null) {
        return;
      }
      const measured = dropPlace(box, fields, pointerX);
      place = measured.place;
      setBarX(measured.barX);
    };
    // The table scrolls while the pointer rests near an edge, one step per frame, so a long table is crossed in one drag.
    const scroll = () => {
      frame = 0;
      const box = scroller.current;
      if (box === null || !lifted) {
        return;
      }
      const rect = box.getBoundingClientRect();
      const speed = edgeSpeed(pointerX, rect.left, rect.right);
      if (speed !== 0) {
        box.scrollLeft += speed;
        track();
        frame = requestAnimationFrame(scroll);
      }
    };
    const follow = (moveEvent: PointerEvent) => {
      pointerX = moveEvent.clientX;
      const distance = Math.hypot(moveEvent.clientX - origin.x, moveEvent.clientY - origin.y);
      if (!lifted) {
        if (touch) {
          if (distance > HOLD_SLOP_PX) {
            // A swipe, not a hold: the table scrolls as usual.
            end();
          }
          return;
        }
        if (distance < DRAG_SLOP_PX) {
          return;
        }
        lift();
      }
      moveEvent.preventDefault();
      setDragging({ key: column.key, label: column.label, x: moveEvent.clientX, y: moveEvent.clientY });
      track();
      if (frame === 0) {
        frame = requestAnimationFrame(scroll);
      }
    };
    const release = () => {
      const was = lifted;
      end();
      if (was && place !== undefined) {
        const from = fields.indexOf(column.key);
        assert(from >= 0, 'useHeaderDrag: the dragged column is a field');
        onDrop(column.key, place > from ? place - 1 : place);
      }
    };
    const end = () => {
      clearTimeout(hold);
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', follow);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', end);
      cleanup.current = undefined;
      setDragging(undefined);
      setBarX(undefined);
      // The click that follows a drag's release belongs to the drag.
      setTimeout(() => {
        dragged.current = false;
      }, 0);
    };
    window.addEventListener('pointermove', follow, { passive: false });
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', end);
    cleanup.current = end;
  };
  return { dragging, barX, start, justDragged: () => dragged.current };
}

/** How fast the table scrolls for a pointer at `x` in a scroller from `left` to `right`: 0 away from the edges. */
export function edgeSpeed(x: number, left: number, right: number): number {
  if (x < left + EDGE_PX) {
    return -Math.ceil(((left + EDGE_PX - x) / EDGE_PX) * EDGE_SPEED_PX_MAX);
  }
  if (x > right - EDGE_PX) {
    return Math.ceil(((x - (right - EDGE_PX)) / EDGE_PX) * EDGE_SPEED_PX_MAX);
  }
  return 0;
}

// The place among the fields (0 before the first, fields.length after the last) the pointer is over, and the x of
// the edge the bar marks, read from the header cells as drawn (pinned ones where they sit on screen).
function dropPlace(scroller: HTMLElement, fields: readonly string[], clientX: number): { readonly place: number; readonly barX: number } {
  const row = scroller.querySelector<HTMLElement>('.cms-table-head');
  const rowLeft = row?.getBoundingClientRect().left ?? 0;
  let last: DOMRect | undefined;
  for (let index = 0; index < fields.length; index++) {
    const cell = row?.querySelector<HTMLElement>(`[data-column="${CSS.escape(fields[index] ?? '')}"]`);
    if (cell === null || cell === undefined) {
      continue;
    }
    const box = cell.getBoundingClientRect();
    last = box;
    if (clientX < box.left + box.width / 2) {
      return { place: index, barX: box.left - rowLeft };
    }
  }
  return { place: fields.length, barX: (last?.right ?? rowLeft) - rowLeft };
}
