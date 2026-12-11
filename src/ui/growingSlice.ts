/* eslint-disable stacki/no-null -- React hands a ref callback null when its element unmounts, and the DOM answers null for no parent. */
// A long list that grows as it is scrolled: the first batch of rows draws at once, and when a sentinel after the
// last row comes within reach of the list's scroll box (an IntersectionObserver with a root margin), the next batch
// is appended. Nothing is fetched: the whole list is already in memory, so a batch is the next slice, drawn in the
// same frame; no button, no spinner. There is no most: every row of any list can be scrolled to (AGENTS.md rule 11),
// and a list's search runs over the whole list, never only the drawn slice. The slice starts over when the list is
// another one (a new query, another font); rows added to or removed from the same list keep what was drawn, so the
// scroll position holds. The pure rule (nextSliceCount) is what the tests pin; the hook only wires it to the observer.
import { useCallback, useEffect, useState } from 'react';
import { assert } from '../../shared/core/assert';

/** How far below the scroll box's bottom the sentinel starts the next batch, so rows are there before they are reached. */
export const SLICE_ROOT_MARGIN_PX = 600;

/** The rows drawn first: one batch, or fewer when the list is shorter. */
export function firstSliceCount(total: number, batch: number): number {
  assert(batch >= 1, 'firstSliceCount: a batch draws at least one row');
  return Math.min(total, batch);
}

/** The rows drawn after the sentinel is reached: one more batch, never past the list's end. */
export function nextSliceCount(shown: number, total: number, batch: number): number {
  assert(Number.isSafeInteger(shown), 'nextSliceCount: a count of rows');
  assert(shown >= 0, 'nextSliceCount: a count of rows');
  assert(batch >= 1, 'nextSliceCount: a batch draws at least one row');
  const next = Math.min(shown + batch, total);
  assert(next <= total, 'nextSliceCount: never more rows than the list');
  return next;
}

export interface GrowingSlice {
  /** How many rows to draw, from the start of the list. */
  readonly shown: number;
  /** Whether rows are left, so the sentinel must be drawn after the last one. */
  readonly more: boolean;
  /** The ref of the element that scrolls. */
  readonly rootRef: (element: HTMLElement | null) => void;
  /** The ref of an empty element after the last drawn row. */
  readonly sentinelRef: (element: HTMLElement | null) => void;
  /** Draws at least `count` rows now, for a keyboard highlight or a row to scroll to that is past the slice. */
  readonly reveal: (count: number) => void;
}

/** The rows to draw for a list of `total` rows named by `listKey`, `batch` at a time. */
export function useGrowingSlice(listKey: string, total: number, batch: number): GrowingSlice {
  const [slice, setSlice] = useState({ key: listKey, shown: batch });
  // Adjusted during render, React's pattern for state that follows a prop: a new list never draws the old slice.
  if (slice.key !== listKey) {
    setSlice({ key: listKey, shown: batch });
  }
  const wanted = slice.key === listKey ? slice.shown : batch;
  const shown = Math.min(total, Math.max(wanted, batch));
  const more = shown < total;
  // Elements held as state, so a list that mounts later (a section opened) is watched as soon as it exists.
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [sentinel, setSentinel] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!more || root === null || sentinel === null) {
      return undefined;
    }
    if (typeof IntersectionObserver === 'undefined') {
      // A host with no observer (a test renderer) cannot watch the sentinel, so it draws the whole list at once.
      setSlice({ key: listKey, shown: total });
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSlice({ key: listKey, shown: nextSliceCount(shown, total, batch) });
        }
      },
      { root, rootMargin: `0px 0px ${String(SLICE_ROOT_MARGIN_PX)}px 0px`, threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // A new observer per step: one already in reach after a batch fires again at once, so a tall box fills itself.
  }, [more, shown, total, batch, listKey, root, sentinel]);
  const reveal = useCallback(
    (count: number) => {
      setSlice((current) => (current.key === listKey && current.shown >= count ? current : { key: listKey, shown: Math.ceil(count / batch) * batch }));
    },
    [listKey, batch],
  );
  return { shown, more, rootRef: setRoot, sentinelRef: setSentinel, reveal };
}

/** The nearest ancestor that scrolls, or the document body when none does. */
function scrollBoxOf(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
    const overflow = parent.ownerDocument.defaultView?.getComputedStyle(parent).overflowY;
    if (overflow === 'auto' || overflow === 'scroll') {
      return parent;
    }
  }
  return element.ownerDocument.body;
}

/** useGrowingSlice for rows that scroll inside a box some ancestor owns: the sentinel finds that box itself. */
export function useScrolledSlice(listKey: string, total: number, batch: number): Pick<GrowingSlice, 'shown' | 'more' | 'sentinelRef' | 'reveal'> {
  const { shown, more, rootRef, sentinelRef, reveal } = useGrowingSlice(listKey, total, batch);
  const sentinel = useCallback(
    (element: HTMLElement | null) => {
      sentinelRef(element);
      if (element !== null) {
        rootRef(scrollBoxOf(element));
      }
    },
    [rootRef, sentinelRef],
  );
  return { shown, more, sentinelRef: sentinel, reveal };
}
