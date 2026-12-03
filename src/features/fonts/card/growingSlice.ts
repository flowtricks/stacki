// A long list that grows as it is scrolled: the first batch of rows draws at once, and when a sentinel after the
// last row comes within reach of the list's scroll box (an IntersectionObserver with a root margin), the next batch
// is appended. Nothing is fetched: the whole list is already in memory, so a batch is the next slice, drawn in the
// same frame; no button, no spinner. The slice starts over when what it lists changes (another font, new uses).
// The pure rule (nextSliceCount) is what the tests pin; the hook only wires it to the observer.
import { useEffect, useRef, useState, type RefObject } from 'react';
import { assert } from '../../../../shared/core/assert';

export interface SliceBounds {
  /** Rows drawn first, and how many each step appends. */
  readonly batch: number;
  /** The most rows ever drawn, however long the list. */
  readonly rowsMax: number;
}

/** How far below the scroll box's bottom the sentinel starts the next batch, so rows are there before they are reached. */
export const SLICE_ROOT_MARGIN_PX = 96;

/** The rows drawn first: one batch, or fewer when the list is shorter or the cap lower. */
export function firstSliceCount(total: number, bounds: SliceBounds): number {
  assert(bounds.batch >= 1, 'firstSliceCount: a batch draws at least one row');
  assert(bounds.rowsMax >= bounds.batch, 'firstSliceCount: the cap holds at least one batch');
  return Math.min(total, bounds.batch, bounds.rowsMax);
}

/** The rows drawn after the sentinel is reached: one more batch, never past the list's end or the cap. */
export function nextSliceCount(shown: number, total: number, bounds: SliceBounds): number {
  assert(Number.isSafeInteger(shown), 'nextSliceCount: a count of rows');
  assert(shown >= 0, 'nextSliceCount: a count of rows');
  assert(shown <= Math.min(total, bounds.rowsMax), 'nextSliceCount: never more rows than the list or the cap');
  const next = Math.min(shown + bounds.batch, total, bounds.rowsMax);
  assert(next >= shown, 'nextSliceCount: a list only grows');
  return next;
}

/**
 * The count of rows to draw for a list of `total` rows named by `listKey`, and the sentinel and scroll box to watch.
 * Both refs are the caller's elements; the sentinel is drawn only while there are rows left to append.
 */
export function useGrowingSlice(
  listKey: string,
  total: number,
  bounds: SliceBounds,
): { readonly shown: number; readonly rootRef: RefObject<HTMLDivElement>; readonly sentinelRef: RefObject<HTMLDivElement> } {
  const [slice, setSlice] = useState({ key: listKey, total, shown: firstSliceCount(total, bounds) });
  // Adjusted during render, React's pattern for state that follows a prop: a new list never draws the old slice.
  if (slice.key !== listKey || slice.total !== total) {
    setSlice({ key: listKey, total, shown: firstSliceCount(total, bounds) });
  }
  const rootRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const more = slice.shown < Math.min(total, bounds.rowsMax);
  useEffect(() => {
    const root = rootRef.current;
    const sentinel = sentinelRef.current;
    if (!more || root === null || sentinel === null) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSlice((current) => ({ ...current, shown: nextSliceCount(current.shown, current.total, bounds) }));
        }
      },
      { root, rootMargin: `0px 0px ${String(SLICE_ROOT_MARGIN_PX)}px 0px`, threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
    // A new observer per step: one already in reach after a batch fires again at once, so a tall box fills itself.
  }, [more, slice.shown, slice.key, bounds]);
  return { shown: Math.min(slice.shown, total), rootRef, sentinelRef };
}
