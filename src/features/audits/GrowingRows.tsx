// A long list inside one of the audit's scroll boxes: the first batch of rows draws at once and the next ones as
// the end comes near (src/ui/growingSlice.ts). Every finding, match and fix can be scrolled to; whatever counts,
// searches or applies reads the whole list, never the drawn rows. The scroll box is found from the list's own end,
// so a list nested several groups deep needs nothing passed down to it.
import { useCallback, type ReactNode } from 'react';
import { useGrowingSlice } from '../../ui/growingSlice';

export function GrowingRows<T>(props: {
  /** Names this list: a new key starts at the first batch again. */
  readonly listKey: string;
  readonly items: readonly T[];
  readonly batch: number;
  /** The selector of the element that scrolls the list; the audit panel's own list unless another is named. */
  readonly scroller?: string;
  readonly children: (item: T, index: number) => ReactNode;
}) {
  const { shown, more, rootRef, sentinelRef } = useGrowingSlice(props.listKey, props.items.length, props.batch);
  const scroller = props.scroller ?? '.audits-list';
  const watch = useCallback(
    (element: Parameters<typeof sentinelRef>[0]) => {
      if (element instanceof HTMLElement) {
        rootRef(element.closest<HTMLElement>(scroller));
      }
      sentinelRef(element);
    },
    [rootRef, sentinelRef, scroller],
  );
  return (
    <>
      {props.items.slice(0, shown).map(props.children)}
      {more && <div ref={watch} aria-hidden="true" />}
    </>
  );
}
