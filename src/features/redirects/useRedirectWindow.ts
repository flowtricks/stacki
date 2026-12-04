// The rows of a long redirects list that are worth drawing: those in view in the panel that scrolls it, and a margin
// either side. A list is never cut short (AGENTS.md: never cap user content), so a 40,000-line `_redirects` must still
// open at once; drawing every row would not. Rows are one fixed height (28px), so where each sits is arithmetic: the
// list keeps its full height with a spacer above and below what is drawn, and the scroll bar is the whole list's.
// A short list (up to `VIRTUAL_FROM`) draws every row, so the keyboard, find-in-page and screen readers reach each.
import { useLayoutEffect, useState, type RefObject } from 'react';
import { assert } from '../../../shared/core/assert';

export const ROW_HEIGHT_PX = 28;
/** Lists longer than this draw only the rows in view. */
export const VIRTUAL_FROM = 300;
const MARGIN_ROWS = 20;

export interface RowWindow {
  /** First index drawn. */
  readonly start: number;
  /** One past the last index drawn. */
  readonly end: number;
}

function scrollParent(element: HTMLElement): HTMLElement | undefined {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const overflow = getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay') {
      return parent;
    }
  }
  return undefined;
}

/** The pure part: which rows a viewport over the list shows, with a margin; every row when the list is short. */
export function rowWindow(count: number, viewTopPx: number, viewHeightPx: number): RowWindow {
  assert(Number.isSafeInteger(count), 'A row count is whole');
  assert(count >= 0, 'A row count is not negative');
  if (count <= VIRTUAL_FROM) {
    return { start: 0, end: count };
  }
  const first = Math.floor(Math.max(0, viewTopPx) / ROW_HEIGHT_PX);
  const shown = Math.ceil(Math.max(0, viewHeightPx) / ROW_HEIGHT_PX) + 1;
  const start = Math.min(count, Math.max(0, first - MARGIN_ROWS));
  const end = Math.min(count, first + shown + MARGIN_ROWS);
  assert(start <= end, 'A window starts before it ends');
  return { start, end };
}

export function useRedirectWindow(count: number, list: RefObject<HTMLElement>): RowWindow {
  const [view, setView] = useState({ top: 0, height: 1200 });
  useLayoutEffect(() => {
    const element = list.current;
    if (element === null || count <= VIRTUAL_FROM) {
      return undefined;
    }
    const scroller = scrollParent(element);
    const measure = (): void => {
      const box = element.getBoundingClientRect();
      const frame = scroller?.getBoundingClientRect() ?? { top: 0, height: window.innerHeight };
      setView((previous) => {
        const top = Math.round(frame.top - box.top);
        const height = Math.round(frame.height);
        return previous.top === top && previous.height === height ? previous : { top, height };
      });
    };
    measure();
    const target: HTMLElement | Window = scroller ?? window;
    target.addEventListener('scroll', measure, { passive: true });
    const resize = new ResizeObserver(measure);
    resize.observe(scroller ?? document.documentElement);
    return () => {
      target.removeEventListener('scroll', measure);
      resize.disconnect();
    };
  }, [count, list]);
  return rowWindow(count, view.top, view.height);
}
