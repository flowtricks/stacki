// Changes to a connected CMS's items, written one at a time. A CMS saves one
// field of one item per request (writeRemoteDocument), so a paste or a bulk set
// is a run of requests: run in order, never two at once, so two edits to one
// field can never land out of order and a CMS's rate limit sees one request
// at a time. A run that keeps failing (the network is down, the CMS refuses)
// stops instead of sending the rest, and every change it did not save is
// counted for one toast. Each write is the item editor's own single-field
// write; there is no undo across a run, so the caller confirms a run first.
import { assert } from '../../../../../shared/core/assert';
import type { RemoteDocument, RemoteResult } from '../../../../../shared/properties/cmsRemote';
import type { RemoteValue } from '../../../../../shared/properties/cmsRemoteSchema';
import { TABLE_LIMITS } from '../tableLimits';

export interface RemoteChange {
  readonly id: string;
  readonly field: string;
  readonly value: RemoteValue | undefined;
}

export interface RunOutcome {
  readonly saved: number;
  readonly failed: number;
  /** The first failure's words, for the toast. */
  readonly reason: string | undefined;
}

/** Consecutive failures after which a run stops: the rest would fail the same way. */
const FAILURES_CONSECUTIVE_MAX = 3;

export async function runWrites(
  changes: readonly RemoteChange[],
  write: (change: RemoteChange) => Promise<RemoteResult<RemoteDocument>>,
  onWritten: (change: RemoteChange, result: RemoteResult<RemoteDocument>) => void,
): Promise<RunOutcome> {
  assert(changes.length <= TABLE_LIMITS.writesQueuedMax, 'runWrites: a run is bounded');
  let saved = 0;
  let failed = 0;
  let failuresConsecutive = 0;
  let reason: string | undefined;
  for (const [index, change] of changes.entries()) {
    if (failuresConsecutive >= FAILURES_CONSECUTIVE_MAX) {
      // Not sent: counted as not saved, and their cells go back to what is stored.
      failed += changes.length - index;
      for (const skipped of changes.slice(index)) {
        onWritten(skipped, { ok: false, message: reason ?? '' });
      }
      break;
    }
    const result = await write(change).catch((error: unknown): RemoteResult<RemoteDocument> => ({ ok: false, message: String(error) }));
    onWritten(change, result);
    if (result.ok) {
      saved += 1;
      failuresConsecutive = 0;
    } else {
      failed += 1;
      failuresConsecutive += 1;
      reason ??= result.message;
    }
  }
  assert(saved + failed === changes.length, 'runWrites: every change is saved or counted as failed');
  return { saved, failed, reason };
}

/** One table's writes, one run after another: a run waits for the one before it. */
export function createWriteChain(): (run: () => Promise<void>) => Promise<void> {
  let tail: Promise<void> = Promise.resolve();
  return (run) => {
    const next = tail.then(run, run);
    tail = next.catch(() => undefined);
    return next;
  };
}
