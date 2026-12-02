// Whether a finger is the pointer: a phone or a tablet. A page cannot ask whether a keyboard is attached, so a touch
// pointer stands in for "no keyboard" (studio.css says the same for Studio's title bar Undo and Redo). The CMS table
// grows its targets on it, and the rich text toolbar offers Undo and Redo only there, where no ⌘Z can.
import { useSyncExternalStore } from 'react';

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

/** A finger is the pointer (a phone or tablet): targets grow to 44px, edits open as sheets, and history gets buttons. */
export function useCoarsePointer(): boolean {
  return useSyncExternalStore(subscribeCoarse, coarseNow, () => false);
}
