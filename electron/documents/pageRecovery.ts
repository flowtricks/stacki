// Recovery copies of a page about to lose most of itself (shared/engine/pageWipe.ts): the bytes
// before the write, kept in the project's `.stacki/io/recovery/` so a page emptied by any route
// (an undo, typed code, a large delete) can be had back by hand even after the editor's history
// is gone.
//
// Why `.stacki/io/`: the project watcher ignores it (atomicWrite.ts, isAtomicTemporary), so a copy
// never restarts the preview or reads as an outside edit, and Stacki's git exclusion names it
// (electron/lib/projectExclusions.ts), so a copy is never committed. Not `.stacki/preview/`, which
// the preview checkout deletes and recreates.
//
// Bounded: `copiesPerFileMax` per page and `copiesMax` in all, the oldest dropped first. A copy is
// best effort: a full disk or a read-only folder is logged and never holds the write.
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { err, ok, type Result } from '../../shared/core/result';
import { atomicDirectoryOf } from './atomicDirectory';
import { ensureExcluded } from '../lib/projectExclusions';

export const PAGE_RECOVERY_LIMITS = {
  /** Copies kept of one page; the oldest goes first. */
  copiesPerFileMax: 5,
  /** Copies kept in one project's recovery folder. */
  copiesMax: 100,
} as const satisfies Record<string, number>;

export const RECOVERY_FOLDER = 'recovery';
const COPY_SUFFIX = '.recovered';

/** The project's recovery folder for `file`: `<project>/.stacki/io/recovery`. */
export function recoveryDirectoryOf(file: string): string {
  return path.join(atomicDirectoryOf(file), RECOVERY_FOLDER);
}

/** Keep `bytes`, the page as it is before a write, as a dated copy beside the others. Returns the copy's path. */
export function keepRecoveryCopy(file: string, bytes: Uint8Array, now: Date = new Date()): Result<string, string> {
  assert(path.isAbsolute(file), 'A recovery copy is of an absolute file');
  assert(bytes.length > 0, 'A recovery copy keeps a page that holds something');
  const directory = recoveryDirectoryOf(file);
  const project = path.dirname(path.dirname(path.dirname(directory)));
  const relative = path.relative(project, file);
  // One flat folder: the page's project path, its separators spelt `__`, then the time.
  const stem = relative.split(path.sep).join('__');
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const target = path.join(directory, `${stem}.${stamp}${COPY_SUFFIX}`);
  try {
    fs.mkdirSync(directory, { recursive: true });
    // The exclusion is normally written when the project opens; a copy made by a write that came another way (a git
    // merge's resolution, a test repository) names it here too, so the copy never shows as a change to commit.
    ensureExcluded(project);
    fs.writeFileSync(target, bytes, { flag: 'w' });
    const back = fs.readFileSync(target);
    assert(back.length === bytes.length, 'The recovery copy reads back at the length written');
    prune(directory, `${stem}.`);
  } catch (error: unknown) {
    return err(`Stacki could not keep a recovery copy of ${relative}: ${String(error)}`);
  }
  return ok(target);
}

// Drop the oldest copies past the bounds: per page first, then in all. ISO stamps sort by time.
function prune(directory: string, ownPrefix: string): void {
  const copies = fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(COPY_SUFFIX))
    .slice(0, PAGE_RECOVERY_LIMITS.copiesMax * 4);
  const own = copies.filter((name) => name.startsWith(ownPrefix)).sort();
  const dropped = new Set(own.slice(0, Math.max(0, own.length - PAGE_RECOVERY_LIMITS.copiesPerFileMax)));
  const rest = copies.filter((name) => !dropped.has(name)).sort(byStamp);
  for (const name of rest.slice(0, Math.max(0, rest.length - PAGE_RECOVERY_LIMITS.copiesMax))) {
    dropped.add(name);
  }
  for (const name of dropped) {
    fs.rmSync(path.join(directory, name), { force: true });
  }
  assert(copies.length - dropped.size <= PAGE_RECOVERY_LIMITS.copiesMax, 'The recovery folder stays inside its bound');
}

// Oldest first across pages: the stamp is the part between the last two dots' neighbours.
function byStamp(left: string, right: string): number {
  return stampOf(left).localeCompare(stampOf(right));
}

function stampOf(name: string): string {
  const withoutSuffix = name.slice(0, name.length - COPY_SUFFIX.length);
  return withoutSuffix.slice(withoutSuffix.lastIndexOf('.') + 1);
}
