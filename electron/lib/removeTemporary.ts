// Removing a temporary file or folder once the work that used it is over. The answer of that work is already decided, so
// a removal that fails never changes it: this never throws, and nothing waits for it.
//
// Why it fails at all: Windows refuses to remove a folder a process ran in, or a file it wrote, for a moment after the
// process has ended (EBUSY or EPERM), while the process, one it started or a virus scanner still holds it. Thrown in a
// child's exit handler that was an uncaught exception in the main process, and the promise beside it never settled.
//
// The first attempt is made at once, so nearly always the temporary is gone when this returns. The later ones run in the
// background. They are this module's own: Node's `maxRetries` applies again at every folder level, so one held file deep
// in a folder multiplies the wait (designSandbox.ts, removeSandboxAsync).
import fs from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { assert } from '../../shared/core/assert';
import { toRecord } from '../../shared/core/record';

/** The pause before each later attempt. A hold ends within moments; a scanner may keep one for some seconds. */
const RETRY_DELAYS_MS = [100, 400, 1_500, 5_000, 15_000] as const;

/** What a hold that ends by itself reports; any other refusal is not cured by waiting. */
const HELD_CODES: ReadonlySet<unknown> = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);

const REMOVE = { recursive: true, force: true, maxRetries: 0 } as const;

/** Removes a file or folder this app made for one piece of work. What cannot go is logged and left to the system. */
export function removeTemporary(target: string): void {
  assert(target.length > 0, 'removeTemporary: something is named');
  try {
    fs.rmSync(target, REMOVE);
  } catch (failure: unknown) {
    void removeLater(target, failure);
  }
}

/** Never rejects. Its waits do not keep the process alive. */
async function removeLater(target: string, refusal: unknown): Promise<void> {
  let failure = refusal;
  for (const waitMs of RETRY_DELAYS_MS) {
    if (!HELD_CODES.has(toRecord(failure)?.['code'])) {
      break;
    }
    await delay(waitMs, undefined, { ref: false });
    try {
      await fs.promises.rm(target, REMOVE);
      return;
    } catch (again: unknown) {
      failure = again;
    }
  }
  console.warn('A temporary folder could not be removed.', String(failure));
}
