// The highlight of an open menu whose list changes under it. A menu keeps its highlight as a position, so a row added
// above it (a new stylesheet) or removed would leave another row highlighted, and Enter would pick that one. This
// moves the position with the row; when the row itself is gone, nothing is highlighted.
import { useLayoutEffect, useRef } from 'react';

interface HeldRow<T> {
  readonly open: boolean;
  /** The search text: a new search places the highlight itself. */
  readonly query: string;
  readonly rows: readonly { readonly value: T }[];
  readonly index: number;
  readonly setIndex: (index: number) => void;
}

export function useHeldRow<T>({ open, query, rows, index, setIndex }: HeldRow<T>): void {
  const held = useRef<{ readonly query: string; readonly index: number; readonly row: { readonly value: T } | undefined } | undefined>(undefined);
  useLayoutEffect(() => {
    const previous = held.current;
    if (!open) {
      held.current = undefined;
      return;
    }
    if (previous?.row !== undefined && previous.query === query && previous.index === index) {
      const { value } = previous.row;
      if (rows[index]?.value !== value) {
        const moved = rows.findIndex((row) => row.value === value);
        held.current = { query, index: moved, row: rows[moved] };
        setIndex(moved);
        return;
      }
    }
    held.current = { query, index, row: rows[index] };
  }, [open, query, rows, index, setIndex]);
}
