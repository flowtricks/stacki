// Where a popover opened from a control sits: fixed, under the control (or above it when there is more room there),
// its start edge on the control's start edge (the end edge in a right-to-left page), kept inside the window, and
// capped in height so it scrolls inside itself rather than off the screen. Pure apart from reading the page's
// direction and the window's size.
import type { CSSProperties } from 'react';
import { assert } from '../../../shared/core/assert';
import { popupBox } from '../../ui/Dropdown';

/** The space kept between a popover and the window's edges. */
const EDGE_PX = 8;

export function anchoredBox(anchor: HTMLElement, widthPx: number, wantedHeightPx: number): CSSProperties {
  assert(widthPx > 0, 'anchoredBox: a popover has a width');
  assert(wantedHeightPx > 0, 'anchoredBox: a popover has a height');
  const rectangle = anchor.getBoundingClientRect();
  const width = Math.min(widthPx, window.innerWidth - 2 * EDGE_PX);
  const rightToLeft = anchor.ownerDocument.defaultView?.getComputedStyle(anchor).direction === 'rtl';
  const start = rightToLeft ? rectangle.right - width : rectangle.left;
  const left = Math.max(EDGE_PX, Math.min(start, window.innerWidth - width - EDGE_PX));
  const vertical = popupBox(rectangle, wantedHeightPx, window.innerHeight);
  return { position: 'fixed', left, width, ...vertical };
}
