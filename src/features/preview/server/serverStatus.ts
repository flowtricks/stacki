// The preview's dev server as the status dot shows it (ServerStatusDot.tsx): one state at a time, changed only by
// the events below, so the dot, its menu and its tooltip can never disagree.
//
// Where the events come from (src/app/state/appPreviewServer.ts): the app's own start (`devStatus`), main's restart
// notices (`dev:restart`), the preview supervisor (previewSupervisor.ts) and the person's Stop. The machine is pure:
// it takes a state and an event and returns the next state, with the time handed in. A server that dies is shown
// (`stopped`, `crashed`), and stays shown while it is brought back (`restarting`, `recovering`) until it runs again.
//
// The dot is quiet. Hidden unless the person turned on "Show server status", it shows itself only while the
// server needs a look: starting or restarting for longer than `slowStartMs`, or stopped for any reason.
import { assert } from '../../../../shared/core/assert';

export const SERVER_STATUS_LIMITS = {
  /** A start this long is slow enough to show the dot without being asked to. */
  slowStartMs: 3_000,
} as const satisfies Record<string, number>;

export type ServerStopCause = 'asked' | 'crashed' | 'failed';

export type ServerStatus =
  | { readonly kind: 'starting'; readonly sinceMs: number }
  | { readonly kind: 'running' }
  /** `recovering`: started again after it stopped by itself, which stays in view until it runs; `planned`: any other. */
  | { readonly kind: 'restarting'; readonly sinceMs: number; readonly reason: 'planned' | 'recovering' }
  | { readonly kind: 'stopped'; readonly cause: ServerStopCause };

export type ServerStatusEvent =
  | { readonly type: 'start-begun'; readonly atMs: number }
  | { readonly type: 'restart-begun'; readonly atMs: number }
  | { readonly type: 'ready' }
  | { readonly type: 'stop-asked' }
  | { readonly type: 'exited' }
  | { readonly type: 'start-failed' };

/** Before the project's first start: nothing runs, and nobody asked for anything. */
export const SERVER_STATUS_INITIAL: ServerStatus = { kind: 'stopped', cause: 'asked' };

export function nextServerStatus(status: ServerStatus, event: ServerStatusEvent): ServerStatus {
  switch (event.type) {
    case 'start-begun': {
      assert(Number.isFinite(event.atMs), 'nextServerStatus: a start has a time');
      // A start already under way keeps its own beginning, so a slow start is still seen as slow.
      return status.kind === 'starting' ? status : { kind: 'starting', sinceMs: event.atMs };
    }
    case 'restart-begun': {
      assert(Number.isFinite(event.atMs), 'nextServerStatus: a restart has a time');
      if (status.kind === 'restarting') {
        return status;
      }
      // A server that died is being brought back: the dot that showed the crash stays until it runs.
      const recovering = status.kind === 'stopped' && status.cause !== 'asked';
      return { kind: 'restarting', sinceMs: event.atMs, reason: recovering ? 'recovering' : 'planned' };
    }
    case 'ready': {
      return { kind: 'running' };
    }
    case 'stop-asked': {
      return { kind: 'stopped', cause: 'asked' };
    }
    case 'exited': {
      // A server the person stopped is not one that crashed when its process ends a moment later.
      if (status.kind === 'stopped') {
        return status;
      }
      return { kind: 'stopped', cause: 'crashed' };
    }
    case 'start-failed': {
      return { kind: 'stopped', cause: 'failed' };
    }
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

/** Whether the dot is drawn: always when the person asked for it, otherwise only while the server needs a look. */
export function serverStatusShown(status: ServerStatus, options: { readonly alwaysShown: boolean; readonly nowMs: number }): boolean {
  if (options.alwaysShown) {
    return true;
  }
  const shownAtMs = serverStatusShownAtMs(status);
  if (shownAtMs === undefined) {
    return false;
  }
  return options.nowMs >= shownAtMs;
}

/** When a hidden dot shows itself: now for a stopped server, after `slowStartMs` for a start; undefined while running. */
export function serverStatusShownAtMs(status: ServerStatus): number | undefined {
  switch (status.kind) {
    case 'running': {
      return undefined;
    }
    case 'restarting': {
      if (status.reason === 'recovering') {
        return 0;
      }
      const at = status.sinceMs + SERVER_STATUS_LIMITS.slowStartMs;
      assert(at > status.sinceMs, 'serverStatusShownAtMs: a slow restart is later than its beginning');
      return at;
    }
    case 'starting': {
      const at = status.sinceMs + SERVER_STATUS_LIMITS.slowStartMs;
      assert(at > status.sinceMs, 'serverStatusShownAtMs: a slow start is later than its beginning');
      return at;
    }
    case 'stopped': {
      return 0;
    }
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

/** The dot's tone, from the colour tokens; the shape and the words say the same, so colour is never alone. */
export type ServerTone = 'running' | 'busy' | 'stopped';

export function serverTone(status: ServerStatus): ServerTone {
  switch (status.kind) {
    case 'running': {
      return 'running';
    }
    case 'starting':
    case 'restarting': {
      return 'busy';
    }
    case 'stopped': {
      return 'stopped';
    }
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

/** What the menu offers in each state: Start only when stopped, Stop and Restart only when there is a server. */
export interface ServerActions {
  readonly start: boolean;
  readonly stop: boolean;
  readonly restart: boolean;
}

export function serverActions(status: ServerStatus): ServerActions {
  switch (status.kind) {
    case 'running': {
      return { start: false, stop: true, restart: true };
    }
    case 'starting': {
      return { start: false, stop: true, restart: false };
    }
    case 'restarting': {
      return { start: false, stop: false, restart: false };
    }
    case 'stopped': {
      return { start: true, stop: false, restart: false };
    }
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}
