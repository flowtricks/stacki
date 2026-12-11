// Whether any canvas frame is waiting for its page, shared between the frames (which know) and the
// address bar in the title bar (which draws the thin loading line). A frame reports through a start and an
// end keyed by its own id, so two frames loading at once keep the line up until both are ready, and a frame
// that unmounts mid-load ends its own report instead of leaving the line stuck.

import { useSyncExternalStore } from 'react';
import { assert } from '../../../shared/core/assert';

const loadingIds = new Set<string>();
const listeners = new Set<() => void>();
// Numbers each wait as it starts. Why a number and not a yes or no: the line gives up on a page that never
// answers while its frame still waits, so only a new number tells it that another page switch has begun.
let startSerial = 0;
let load = 0;

function publish(): void {
  const next = loadingIds.size > 0 ? startSerial : 0;
  if (next === load) {
    return;
  }
  load = next;
  for (const listener of listeners) {
    listener();
  }
}

/** A frame started waiting for its page. */
export function pageLoadStart(frameId: string): void {
  assert(frameId.length > 0, 'pageLoadStart: a frame id is never empty');
  loadingIds.add(frameId);
  startSerial += 1;
  publish();
}

/** A frame is ready, or gone. Ending a frame that never started is a no-op. */
export function pageLoadEnd(frameId: string): void {
  assert(frameId.length > 0, 'pageLoadEnd: a frame id is never empty');
  loadingIds.delete(frameId);
  publish();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 0 while every frame has its page; else the number of the newest wait, which changes on each new one. */
export function usePageLoad(): number {
  return useSyncExternalStore(
    subscribe,
    () => load,
    () => 0,
  );
}
