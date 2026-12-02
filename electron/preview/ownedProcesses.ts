// The dev server processes Stacki started, and the only way it stops one: asked first, then ended.
//
// Stopping is by process group (the server is spawned detached, so its group is its own: Astro, Vite and anything
// they start). A group is signalled only when its leader is in this registry, the exact ChildProcess the app
// spawned: an id from a lock file, a port or a log is never enough, because an id is reused by the system once its
// process ends, and a stranger's process must never be signalled. Signalling one that is not ours is a programmer
// error and crashes loudly (assert), so it is found in testing rather than in someone's terminal.
//
// The stop is graceful and bounded: SIGTERM to the group, `graceMs` for it to end, then SIGKILL to the same group,
// `killWaitMs` more. Windows has no groups or signals: `taskkill /T /F` ends the tree at once (nodeTools.ts).
import type { ChildProcess } from 'node:child_process';
import { assert } from '../../shared/core/assert';
import { stopProcessTree, type ProcessTreeHost } from '../lib/nodeTools';

export const OWNED_PROCESS_LIMITS = {
  /** How long a server gets to end after being asked. Vite closes its watchers and sockets in well under this. */
  graceMs: 5_000,
  /** How long an ended group gets to go after SIGKILL. */
  killWaitMs: 3_000,
  /** Servers held at once: the canvas's, plus a couple being replaced. */
  ownedMax: 16,
} as const satisfies Record<string, number>;

export type OwnedStop = 'exited' | 'killed';

type OwnedProcess = Pick<ChildProcess, 'pid' | 'exitCode' | 'signalCode' | 'kill' | 'once' | 'removeListener'>;

/** How a group is ended, handed in so a test can count the signals without sending them. */
export interface OwnedStopHost {
  readonly platform: NodeJS.Platform;
  readonly signalGroup: (processId: number, signal: 'SIGTERM' | 'SIGKILL') => void;
  readonly tree?: ProcessTreeHost;
}

const DEFAULT_HOST: OwnedStopHost = {
  platform: process.platform,
  signalGroup: (processId, signal) => process.kill(-processId, signal),
};

const owned = new Map<number, OwnedProcess>();

/** Records `child`, just spawned by the app, as one it may stop. */
export function claimOwnedProcess(child: OwnedProcess): void {
  const processId = child.pid;
  if (processId === undefined) {
    return; // It never started: the spawn's own `error` says why, and there is nothing to stop.
  }
  assert(Number.isSafeInteger(processId), 'claimOwnedProcess: a process id is an integer');
  assert(processId > 0, 'claimOwnedProcess: a process id is positive');
  forgetEnded();
  assert(owned.size < OWNED_PROCESS_LIMITS.ownedMax, 'claimOwnedProcess: the servers held are bounded');
  owned.set(processId, child);
  child.once('exit', () => {
    if (owned.get(processId) === child) {
      owned.delete(processId);
    }
  });
}

/** Whether `child` is a process the app started and still holds. */
export function ownsProcess(child: Pick<ChildProcess, 'pid'>): boolean {
  return child.pid !== undefined && owned.get(child.pid) === child;
}

function assertOwned(child: OwnedProcess): number {
  const processId = child.pid;
  assert(processId !== undefined, 'An owned process has an id');
  assert(owned.get(processId) === child, `Only a process Stacki started is stopped (pid ${processId})`);
  return processId;
}

function ended(child: OwnedProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

/** Asks the group to end and returns at once: closing a project or quitting, which cannot wait. */
export function signalOwnedProcess(child: OwnedProcess, host: OwnedStopHost = DEFAULT_HOST): void {
  assertOwned(child);
  if (host.platform === 'win32') {
    stopProcessTree(child, host.tree);
    return;
  }
  sendToGroup(child, 'SIGTERM', host);
}

/**
 * Stops `child`'s group: asked, waited for, ended. Resolves with how it went; rejects only when even SIGKILL left it
 * running past `killWaitMs`, which the caller reports (the person still has the stopped screen and its Restart).
 */
export async function stopOwnedProcess(child: OwnedProcess, host: OwnedStopHost = DEFAULT_HOST): Promise<OwnedStop> {
  assertOwned(child);
  if (ended(child)) {
    return 'exited';
  }
  const exited = exitOf(child);
  signalOwnedProcess(child, host);
  if (await exited.within(OWNED_PROCESS_LIMITS.graceMs)) {
    return 'exited';
  }
  // Still ours: the exit listener has not fired, so the id has not been handed to anyone else.
  assert(!ended(child), 'stopOwnedProcess: a process past its grace has not ended');
  if (host.platform !== 'win32') {
    sendToGroup(child, 'SIGKILL', host);
  }
  if (await exited.within(OWNED_PROCESS_LIMITS.killWaitMs)) {
    return 'killed';
  }
  exited.release();
  throw new Error('Preview did not stop in time. Try switching branches again.');
}

function sendToGroup(child: OwnedProcess, signal: 'SIGTERM' | 'SIGKILL', host: OwnedStopHost): void {
  const processId = assertOwned(child);
  try {
    host.signalGroup(processId, signal);
  } catch {
    // The group is gone already, or never formed: the process alone is ours to ask.
    try {
      child.kill(signal);
    } catch {
      /* already gone */
    }
  }
}

// The process's exit, waited for in steps: subscribed before the first signal so a fast exit is never missed.
function exitOf(child: OwnedProcess): { readonly within: (waitMs: number) => Promise<boolean>; readonly release: () => void } {
  let done = ended(child);
  const waiters = new Set<() => void>();
  const onExit = (): void => {
    done = true;
    for (const waiter of [...waiters]) {
      waiter();
    }
  };
  child.once('exit', onExit);
  return {
    within: (waitMs) =>
      new Promise((resolve) => {
        if (done) {
          resolve(true);
          return;
        }
        const finish = (outcome: 'exited' | 'waiting'): void => {
          clearTimeout(timer);
          waiters.delete(heard);
          resolve(outcome === 'exited');
        };
        const heard = (): void => finish('exited');
        const timer = setTimeout(() => finish(done ? 'exited' : 'waiting'), waitMs);
        waiters.add(heard);
      }),
    release: () => {
      child.removeListener('exit', onExit);
      waiters.clear();
    },
  };
}

function forgetEnded(): void {
  for (const [processId, child] of owned) {
    if (ended(child)) {
      owned.delete(processId);
    }
  }
}
