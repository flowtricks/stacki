// A temporary folder or file that is still held, as Windows holds one for a moment after the process that worked in it
// has ended: every removal of it is refused with EBUSY until `release` is called. No other platform does this on its
// own, so the refusal is made here; everything else a suite removes goes to the disk as usual.
import fs from 'node:fs';
import * as path from 'node:path';
import type { TestContext } from 'node:test';

export interface Held {
  /** The paths whose removal was refused, in order. */
  readonly refused: readonly string[];
  readonly release: () => void;
}

/** Refuses every removal, by `fs.rmSync` or `fs.promises.rm`, of a path whose own name starts with `prefix`. */
export function holdTemporary(context: TestContext, prefix: string): Held {
  const refused: string[] = [];
  let held: 'held' | 'released' = 'held';
  const refuse = (target: fs.PathLike): void => {
    const name = String(target);
    if (held === 'held' && path.basename(name).startsWith(prefix)) {
      refused.push(name);
      throw Object.assign(new Error(`EBUSY: resource busy or locked, rmdir '${name}'`), { code: 'EBUSY' });
    }
  };
  const { rmSync } = fs;
  const { rm } = fs.promises;
  context.mock.method(fs, 'rmSync', (target: fs.PathLike, options?: fs.RmOptions) => {
    refuse(target);
    rmSync(target, options);
  });
  context.mock.method(fs.promises, 'rm', async (target: fs.PathLike, options?: fs.RmOptions) => {
    refuse(target);
    await rm(target, options);
  });
  return {
    refused,
    release: () => {
      held = 'released';
    },
  };
}
