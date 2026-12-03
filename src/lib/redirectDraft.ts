// A redirect someone was offered after renaming or deleting a page ("Add a redirect" on the toast), handed to the
// Redirects screen, which opens its add window with the old (and new, when known) address filled in. One draft is
// held at a time: a newer offer replaces an older one, and the screen takes it once.
import { assert } from '../../shared/core/assert';

export interface RedirectDraft {
  readonly from: string;
  /** Undefined for a deleted page: the person chooses where it should go. */
  readonly to: string | undefined;
}

let pending: RedirectDraft | undefined;
const listeners = new Set<() => void>();
/** The Redirects screen is the one listener in the app; a test page draws one screen per width and state, up to 16. */
const LISTENERS_MAX = 16;

export function offerRedirectDraft(draft: RedirectDraft): void {
  assert(draft.from.startsWith('/'), 'A redirect draft starts at a page address');
  pending = draft;
  for (const listener of listeners) {
    listener();
  }
}

/** The draft waiting to be shown, taken so it is shown once. */
export function takeRedirectDraft(): RedirectDraft | undefined {
  const taken = pending;
  pending = undefined;
  return taken;
}

export function subscribeRedirectDrafts(listener: () => void): () => void {
  assert(listeners.size < LISTENERS_MAX, 'Redirect draft listeners are bounded');
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
