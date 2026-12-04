// A long package list, drawn a window at a time (AGENTS.md rule 11: every package is listed, never "and N more").
// Every item, a group heading or a package row, is one fixed-height line, so the window is plain arithmetic: the
// items under the box's scroll position, plus a few either side, sit at their own offset in a spacer as tall as the
// whole list. The box scrolls inside itself with a stable gutter. The keyboard still walks the whole list: an arrow,
// Home or End moves to an item by its index, scrolls it into the box and focuses it once it is drawn, so a person can
// reach the last of 3,000 packages without the mouse.
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { stopIndex } from './packageSections';

export const VIRTUAL_LIMITS = {
  /** Lists with more items than this are drawn a window at a time; shorter ones are drawn whole. */
  fromItemsMin: 150,
  /** One item's height: a package row's, and a heading's in this mode. */
  itemPx: 30,
  /** Items drawn past each edge of the box, so a quick scroll never shows a gap. */
  overscanItems: 8,
  /** The box's height when it has none yet (before layout, or in a test page without one). */
  fallbackViewPx: 600,
  /** The box never grows past this: the rest of the panel stays in view. */
  boxPxMax: 640,
} as const satisfies Record<string, number>;

/** The items drawn for a box scrolled to `scrollTop` and `viewPx` tall, as a first and last index (inclusive). */
export function windowOf(scrollTop: number, viewPx: number, count: number): { readonly first: number; readonly last: number } {
  assert(count > 0, 'windowOf: a window is of a list with items');
  assert(viewPx > 0, 'windowOf: the box has a height');
  const top = Math.max(0, Math.floor(scrollTop / VIRTUAL_LIMITS.itemPx));
  const first = Math.max(0, Math.min(count - 1, top - VIRTUAL_LIMITS.overscanItems));
  const last = Math.min(count - 1, top + Math.ceil(viewPx / VIRTUAL_LIMITS.itemPx) + VIRTUAL_LIMITS.overscanItems);
  assert(first <= last, 'windowOf: the window holds at least one item');
  return { first, last };
}

/** Where the box scrolls to so item `index` is in view; `scrollTop` itself when it already is. */
export function scrollFor(index: number, scrollTop: number, viewPx: number): number {
  const top = index * VIRTUAL_LIMITS.itemPx;
  if (top < scrollTop) {
    return top;
  }
  const bottom = top + VIRTUAL_LIMITS.itemPx;
  return bottom > scrollTop + viewPx ? bottom - viewPx : scrollTop;
}

export function VirtualRows({ count, item }: { readonly count: number; readonly item: (index: number) => ReactNode }) {
  assert(count > 0, 'VirtualRows: only a list with items is drawn a window at a time');
  const box = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [pending, setPending] = useState<number | undefined>(undefined);
  const viewPx = (): number => {
    const height = box.current?.clientHeight ?? 0;
    return height > 0 ? height : VIRTUAL_LIMITS.fallbackViewPx;
  };
  const { first, last } = windowOf(scrollTop, viewPx(), Math.max(count, 1));

  // Focuses the item a key moved to, once the window has drawn it.
  useLayoutEffect(() => {
    if (pending === undefined) {
      return;
    }
    const target = box.current?.querySelector<HTMLElement>(`[data-index="${pending}"] [data-nav]`);
    if (target !== null && target !== undefined) {
      target.focus();
      setPending(undefined);
    }
  }, [pending, first, last]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.hasAttribute('data-nav')) {
      return;
    }
    const index = Number(target.closest<HTMLElement>('[data-index]')?.dataset['index'] ?? '-1');
    if (index < 0 || index >= count) {
      return;
    }
    const next = stopIndex(event.key, index, count);
    if (next < 0 || next === index) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const element = box.current;
    if (element !== null) {
      element.scrollTop = scrollFor(next, element.scrollTop, viewPx());
      setScrollTop(element.scrollTop);
    }
    setPending(next);
  };

  const items: ReactNode[] = [];
  for (let index = first; index <= last; index++) {
    const style: CSSProperties = { position: 'absolute', insetInline: 0, top: index * VIRTUAL_LIMITS.itemPx, height: VIRTUAL_LIMITS.itemPx };
    items.push(
      <div key={index} className="packages-virtual-item" data-index={index} style={style}>
        {item(index)}
      </div>,
    );
  }
  return (
    <div
      ref={box}
      className="packages-virtual"
      data-virtual=""
      style={{ maxHeight: VIRTUAL_LIMITS.boxPxMax }}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      onKeyDown={onKeyDown}
    >
      <div className="packages-virtual-space" style={{ height: count * VIRTUAL_LIMITS.itemPx }}>
        {items}
      </div>
    </div>
  );
}
