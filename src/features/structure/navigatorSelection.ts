// The Navigator's selection as a store each row reads for itself.
//
// Why: rows are memoised on their data (StructureTree.tsx sameRow), so a selection handed down as a prop reached every
// row: selecting, deleting or duplicating (which moves the selection) redrew all of a large page's rows. Each row now
// asks this store whether it is the selected one, and only the rows whose answer changed redraw. The panel publishes
// the selection in a layout effect, so the rows catch up before the frame is painted.

import { createContext } from 'react';

export interface NavigatorSelection {
  readonly selectedId: string | undefined;
  readonly selectedPseudo: 'before' | 'after' | undefined;
}

export interface NavigatorSelectionStore {
  readonly get: () => NavigatorSelection;
  readonly set: (next: NavigatorSelection) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

/** A store holding `initial`; `set` tells the rows only when the selection changed. */
export function createNavigatorSelectionStore(initial: NavigatorSelection): NavigatorSelectionStore {
  let current = initial;
  // One listener per drawn row: bounded by the page's rows.
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (next) => {
      if (next.selectedId === current.selectedId) {
        if (next.selectedPseudo === current.selectedPseudo) {
          return;
        }
      }
      current = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The store of the Navigator a row is drawn in; undefined outside one, where a row reads its props instead. */
export const NavigatorSelectionContext = createContext<NavigatorSelectionStore | undefined>(undefined);
