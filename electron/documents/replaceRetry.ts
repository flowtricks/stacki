// The bounded retry of the atomic replace's rename (atomicWrite.ts). On Windows the
// rename is MoveFileEx with REPLACE_EXISTING, and it is refused while another program
// has the target open: a virus scanner, a sync client, a file watcher or a reader. Those
// holds end within moments, so the staged temporary file is renamed again a few times
// with a growing pause before the save gives up.
//
// Why synchronous: the document actor runs each intent to its outcome inside one call
// (shared/engine/documentActor.ts, plan §3.5), with the advisory lock held, so the pause
// happens in the main process while the renderer stays responsive. The whole wait is
// bounded by RENAME_RETRY_DELAYS_MS (620 ms) and is spent only while a file is held,
// below the 719 ms stall the scale suites allow the main event loop.
//
// Why safe: before every retry the target is checked against what it was when the save
// began (same file, size and modification time). If anything changed, someone else
// wrote it, and the save stops instead of overwriting their bytes. The advisory lock
// keeps every other Stacki writer out for the whole wait, and the actor reads the file
// back afterwards to verify the bytes it wrote.
import fs from 'node:fs';
import { assert } from '../../shared/core/assert';

/** Pauses between rename attempts: six attempts at most, 620 ms of waiting in all. */
export const RENAME_RETRY_DELAYS_MS: readonly number[] = [20, 40, 80, 160, 320];
/** The most rename attempts one replace makes. */
export const RENAME_ATTEMPTS_MAX = RENAME_RETRY_DELAYS_MS.length + 1;

/** Codes a held file reports. EBUSY means "in use" everywhere; on Windows a held
 * target also reports EPERM or EACCES, while elsewhere those are real permission
 * failures that no wait will cure. */
export function isHeldFileCode(code: string | undefined, platform: NodeJS.Platform): boolean {
  if (code === 'EBUSY') {
    return true;
  }
  if (platform === 'win32') {
    if (code === 'EPERM') {
      return true;
    }
    return code === 'EACCES';
  }
  return false;
}

/** What a target looked like when the save began; a retry needs it unchanged. */
export interface TargetFingerprint {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
}

export function fingerprintOf(stats: fs.Stats): TargetFingerprint {
  return { dev: stats.dev, ino: stats.ino, size: stats.size, mtimeMs: stats.mtimeMs };
}

export type RenameOutcome =
  | { readonly tag: 'renamed'; readonly attempts: number }
  | { readonly tag: 'held'; readonly attempts: number; readonly error: unknown }
  | { readonly tag: 'changed'; readonly attempts: number }
  | { readonly tag: 'failed'; readonly attempts: number; readonly error: unknown };

export interface RenameRetrySeams {
  readonly platform: NodeJS.Platform;
  /** Block for `milliseconds`; tests record the pauses instead. */
  readonly pause: (milliseconds: number) => void;
}

const DEFAULT_SEAMS: RenameRetrySeams = { platform: process.platform, pause: pauseSync };

/** Rename `temporary` over `target`, retrying a held target (see header). The caller
 * owns the temporary file and removes it on any outcome but `renamed`. */
export function renameWithRetry(temporary: string, target: string, before: TargetFingerprint, seams: RenameRetrySeams = DEFAULT_SEAMS): RenameOutcome {
  assert(RENAME_ATTEMPTS_MAX === RENAME_RETRY_DELAYS_MS.length + 1, 'One pause sits between two attempts');
  let attempts = 0;
  let lastError: unknown = undefined;
  for (let index = 0; index < RENAME_ATTEMPTS_MAX; index += 1) {
    if (index > 0) {
      const delay = RENAME_RETRY_DELAYS_MS[index - 1];
      assert(delay !== undefined, 'Every retry has a pause');
      seams.pause(delay);
      // Someone else's write since the save began wins: never rename over it.
      if (!unchanged(target, before)) {
        return { tag: 'changed', attempts };
      }
    }
    attempts += 1;
    try {
      fs.renameSync(temporary, target);
      return { tag: 'renamed', attempts };
    } catch (error: unknown) {
      lastError = error;
      if (!isHeldFileCode(codeOf(error), seams.platform)) {
        return { tag: 'failed', attempts, error };
      }
    }
  }
  assert(attempts === RENAME_ATTEMPTS_MAX, 'A held file used every attempt');
  return { tag: 'held', attempts, error: lastError };
}

function unchanged(target: string, before: TargetFingerprint): boolean {
  let now: fs.Stats;
  try {
    now = fs.statSync(target);
  } catch {
    return false; // Gone or unreadable: not the file the save was planned against.
  }
  const after = fingerprintOf(now);
  if (after.dev !== before.dev) {
    return false;
  }
  if (after.ino !== before.ino) {
    return false;
  }
  if (after.size !== before.size) {
    return false;
  }
  return after.mtimeMs === before.mtimeMs;
}

function codeOf(error: unknown): string | undefined {
  if (error instanceof Error) {
    if ('code' in error) {
      return typeof error.code === 'string' ? error.code : undefined;
    }
  }
  return undefined;
}

// A blocking pause without a busy loop: Atomics.wait on a private cell that is never notified.
const PAUSE_CELL = new Int32Array(new SharedArrayBuffer(4));

function pauseSync(milliseconds: number): void {
  assert(Number.isSafeInteger(milliseconds), 'A pause is whole milliseconds');
  assert(milliseconds <= 1_000, 'A single pause stays under a second');
  Atomics.wait(PAUSE_CELL, 0, 0, milliseconds);
}
