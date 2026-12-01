// Which rows the table draws: the ones on screen and a few either side. Rows
// share one height, so the window is arithmetic on the scroll position, read
// once per frame; a collection of any length costs the same to scroll.
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { assert } from '../../../../shared/core/assert';
import { TABLE_LIMITS } from './tableLimits';

export interface RowWindow {
  /** The first row drawn, and one past the last. */
  readonly first: number;
  readonly end: number;
}

/** The rows to draw for a scroll position, bounded however tall the screen is. */
export function rowWindow(input: { readonly scrollTopPx: number; readonly heightPx: number; readonly rowHeightPx: number; readonly count: number }): RowWindow {
  assert(input.rowHeightPx > 0, 'rowWindow: rows have a height');
  const top = Math.max(0, input.scrollTopPx);
  const first = Math.max(0, Math.floor(top / input.rowHeightPx) - TABLE_LIMITS.overscanRows);
  const seen = Math.ceil(Math.max(input.heightPx, 0) / input.rowHeightPx) + TABLE_LIMITS.overscanRows * 2;
  const end = Math.min(input.count, first + Math.min(seen, TABLE_LIMITS.drawnRowsMax));
  assert(end >= first || input.count === 0, 'rowWindow: the window is ordered');
  return { first: Math.min(first, end), end };
}

export function useVirtualRows(scroller: RefObject<HTMLElement>, count: number, rowHeightPx: number): RowWindow {
  const [view, setView] = useState({ scrollTopPx: 0, heightPx: 800 });
  useEffect(() => {
    const element = scroller.current;
    if (element === null) {
      return undefined;
    }
    let frame = 0;
    const read = () => {
      frame = 0;
      setView((previous) =>
        previous.scrollTopPx === element.scrollTop && previous.heightPx === element.clientHeight
          ? previous
          : { scrollTopPx: element.scrollTop, heightPx: element.clientHeight },
      );
    };
    const schedule = () => {
      if (frame === 0) {
        frame = requestAnimationFrame(read);
      }
    };
    read();
    element.addEventListener('scroll', schedule, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(schedule);
    observer?.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener('scroll', schedule);
      observer?.disconnect();
    };
  }, [scroller]);
  return rowWindow({ ...view, rowHeightPx, count });
}

const COARSE_QUERY = '(pointer: coarse), (hover: none)';

function coarseNow(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(COARSE_QUERY).matches;
}

function subscribeCoarse(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => undefined;
  }
  const query = window.matchMedia(COARSE_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** A finger is the pointer (a phone or tablet): targets grow to 44px and every edit opens as a sheet. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, coarseNow, () => false);
}
