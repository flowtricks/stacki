// The preview server's state for the parts that draw it (the status dot, the restart cover), and the actions they
// ask for. The app's lifecycle owns the server and fills this in (src/app/state/appPreviewServer.ts); the dot lives
// in the address bar and the cover in the canvas, so both pass through here. Module state, because there is one
// preview per window.
import { useSyncExternalStore } from 'react';
import { assert } from '../../../../shared/core/assert';
import { SERVER_STATUS_INITIAL, type ServerStatus } from './serverStatus';

/** Listeners at once: the dot, the cover, the canvas's frames; more means a leak. */
export const SERVER_CONTROL_LISTENERS_MAX = 16;

/** A restart the app asked for, as the canvas shows it: placeholder shapes until the page is back. */
export type ServerRestartCover = { readonly kind: 'none' } | { readonly kind: 'restarting' } | { readonly kind: 'returning' };

export interface ServerControlActions {
  readonly start: () => void;
  readonly stop: () => void;
  readonly restart: () => void;
  readonly showOutput: () => void;
}

export interface ServerControlView {
  readonly status: ServerStatus;
  readonly cover: ServerRestartCover;
  /** Undefined while no project owns the server (no dot is drawn then). */
  readonly actions: ServerControlActions | undefined;
  /** Whether there is any server output to show. */
  readonly hasOutput: boolean;
}

let view: ServerControlView = { status: SERVER_STATUS_INITIAL, cover: { kind: 'none' }, actions: undefined, hasOutput: false };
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

export function publishServerCover(cover: ServerRestartCover): void {
  if (cover.kind !== view.cover.kind) {
    publish({ ...view, cover });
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
      publish({ ...view, actions: undefined, cover: { kind: 'none' } });
    }
  };
}

/** The restart cover saw the page come back. */
export function serverCoverReturned(): void {
  if (view.cover.kind === 'returning') {
    publish({ ...view, cover: { kind: 'none' } });
  }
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
