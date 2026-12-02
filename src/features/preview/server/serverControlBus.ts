// The preview server's state for the part that draws it (the status dot), and the actions it asks for. The app's
// lifecycle owns the server and fills this in (src/app/state/appPreviewServer.ts); the dot lives in the address bar, so
// it passes through here. Nothing covers the canvas during a restart: the page last drawn stays until the new one has
// painted (PreviewFrame.tsx). Module state, because there is one preview per window.
import { useSyncExternalStore } from 'react';
import { assert } from '../../../../shared/core/assert';
import { SERVER_STATUS_INITIAL, type ServerStatus } from './serverStatus';

/** Listeners at once: the dot, its menu, the canvas's frames; more means a leak. */
export const SERVER_CONTROL_LISTENERS_MAX = 16;

export interface ServerControlActions {
  readonly start: () => void;
  readonly stop: () => void;
  readonly restart: () => void;
  readonly showOutput: () => void;
}

export interface ServerControlView {
  readonly status: ServerStatus;
  /** Undefined while no project owns the server (no dot is drawn then). */
  readonly actions: ServerControlActions | undefined;
  /** Whether there is any server output to show. */
  readonly hasOutput: boolean;
}

let view: ServerControlView = { status: SERVER_STATUS_INITIAL, actions: undefined, hasOutput: false };
const listeners = new Set<() => void>();

function publish(next: ServerControlView): void {
  view = next;
  for (const listener of [...listeners]) {
    listener();
  }
}

export function publishServerStatus(status: ServerStatus): void {
  if (status !== view.status) {
    publish({ ...view, status });
  }
}

export function publishServerOutput({ hasOutput }: { readonly hasOutput: boolean }): void {
  if (hasOutput !== view.hasOutput) {
    publish({ ...view, hasOutput });
  }
}

/** The project's actions; the returned release takes them away again when the project closes. */
export function adoptServerActions(actions: ServerControlActions): () => void {
  publish({ ...view, actions });
  return () => {
    if (view.actions === actions) {
      publish({ ...view, actions: undefined });
    }
  };
}

export function serverControlView(): ServerControlView {
  return view;
}

function subscribe(listener: () => void): () => void {
  assert(listeners.size < SERVER_CONTROL_LISTENERS_MAX, 'Server control listeners are released when their owner goes');
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useServerControl(): ServerControlView {
  return useSyncExternalStore(subscribe, serverControlView, serverControlView);
}
