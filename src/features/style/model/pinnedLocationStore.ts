// The pinned style location of this window's project (pinnedLocation.ts), held for the session.
//
// It lives in memory only, so a reload lets it go. A pin is a way of working for the next few
// minutes, and the cost of a stale one is a write that lands in a file the person did not choose
// today; one click pins again. Each project window is its own renderer, so the pin is per window,
// and it is held with its project's path, so a window that switches project starts unpinned.

import { assert } from '../../../../shared/core/assert';
import { samePinnedLocation, type PinnedLocation } from './pinnedLocation';

interface Held {
  readonly projectPath: string;
  readonly pin: PinnedLocation;
}

let held: Held | undefined;
const listeners = new Set<() => void>();

/** The pin of `projectPath`, or undefined when nothing is pinned for it. */
export function pinnedLocationFor(projectPath: string | undefined): PinnedLocation | undefined {
  if (projectPath === undefined || held === undefined) {
    return undefined;
  }
  return held.projectPath === projectPath ? held.pin : undefined;
}

/** Pin `pin` for `projectPath`, in place of whatever was pinned. */
export function pinLocation(projectPath: string, pin: PinnedLocation): void {
  assert(projectPath.length > 0, 'pinLocation: a pin belongs to a project');
  if (held !== undefined && held.projectPath === projectPath && samePinnedLocation(held.pin, pin)) {
    return;
  }
  held = { projectPath, pin };
  notify();
}

/** Let go of the pin, if there is one. */
export function unpinLocation(): void {
  if (held === undefined) {
    return;
  }
  held = undefined;
  notify();
}

/** Subscribe to pin changes (useSyncExternalStore). */
export function onPinnedLocation(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The held value itself, the same object until it changes (useSyncExternalStore's snapshot). */
export function pinnedLocationSnapshot(): Held | undefined {
  return held;
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}
