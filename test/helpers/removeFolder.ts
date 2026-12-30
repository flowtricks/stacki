// Removing a folder a suite made. Windows refuses for a moment after a process that ran in the folder has ended (EBUSY
// or EPERM: the process, one it started or a virus scanner still holds it), and a suite whose every assertion passed
// then failed in its cleanup (full run 52624373240, sanityStudioTypes). The removal is tried again until the hold ends;
// a folder that is still held after that is a process the suite left running, and the refusal is thrown.
//
// The tries are made here, round the whole removal: Node's `maxRetries` applies again at every folder level, so one
// held folder a few levels down can keep it waiting for minutes. Synchronous, so it works in any cleanup, `finally`
// included.
import * as fs from 'node:fs';

/** About ten seconds in all: far longer than a hold lasts, far shorter than a suite's own limit. */
const PAUSES_MS = [50, 100, 200, 400, 800, 1_600, 3_000, 4_000] as const;
const HELD_CODES: ReadonlySet<unknown> = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);
// Waited on and never notified: a pause without a busy loop.
const PAUSE_CELL = new Int32Array(new SharedArrayBuffer(4));

/** Removes a folder or file with everything in it. One that is not there is fine. */
export function removeFolder(folder: string): void {
  for (const pauseMs of PAUSES_MS) {
    try {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error: unknown) {
      const code: unknown = error instanceof Error && 'code' in error ? error.code : undefined;
      if (!HELD_CODES.has(code)) {
        throw error;
      }
      Atomics.wait(PAUSE_CELL, 0, 0, pauseMs);
    }
  }
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 0 });
}
