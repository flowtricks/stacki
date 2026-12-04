// A value that keeps its identity while it stays the same by a given measure.
//
// Why: panels compare their props by identity (memoPanel.tsx), and some values are rebuilt with the same content: a
// page's tree parsed again from the written file (src/editor/shownTree.ts). Held here, the panel sees the value it
// already has and does not render for it.

import { useRef } from 'react';

/** `value`, or the value held from an earlier render when `same(held, value)`. */
export function useSameValue<T>(value: T, same: (held: T, next: T) => boolean): T {
  const held = useRef(value);
  // Read and written during render, as useStableList does (src/features/style/StylePanel.tsx): the value is derived
  // from this render's props, and holding it is not a side effect anything else observes.
  if (held.current !== value) {
    if (!same(held.current, value)) {
      held.current = value;
    }
  }
  return held.current;
}
