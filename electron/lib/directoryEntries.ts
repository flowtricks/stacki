// A directory's entries, read off the main thread.
//
// The assets listing of a 50,000-file public folder blocked the main process for 1,263 ms on GitHub's Windows runner
// (run 47647715230, projectScale) while it read the folder with one fs.readdirSync. Reading it a few entries at a time
// through fs.opendirSync and Dir.readSync, yielding between entries, did not cure it: the next night it blocked for
// 2,258 ms (run 48083910039), while the same listing's longest block on a Mac was 15 ms. Every step of JavaScript work
// in it was already sliced, which leaves the filesystem calls themselves: on Windows a directory read or a stat can
// wait on the system (an on-access virus scan, a cloud-synced folder, a network drive), and a synchronous call waits
// on the main thread, where no slicing can reach. So the read is asynchronous: each batch of entries is read on
// libuv's thread pool and the main thread runs the window, the preview and the watcher meanwhile.
import * as fs from 'fs';

export const DIRECTORY_ENTRIES_LIMITS = {
  // Entries the system hands back per read on the thread pool: a batching choice, not a cap. Every entry is read.
  readBatchCount: 256,
} as const satisfies Record<string, number>;

/**
 * Every entry of `directory`, in the order `fs.readdirSync` gives them on macOS and Linux (sorted by name), on every
 * system, so a listing reads the same wherever it runs. Rejects as `fs.promises.opendir` and `Dir.read` reject (a
 * missing or unreadable directory).
 */
export async function directoryEntries(directory: string): Promise<fs.Dirent[]> {
  const entries: fs.Dirent[] = [];
  // `for await` closes the handle when the entries end and when a read fails. Bounded by the directory itself: each
  // step is one entry it holds.
  for await (const entry of await fs.promises.opendir(directory, { bufferSize: DIRECTORY_ENTRIES_LIMITS.readBatchCount, recursive: false })) {
    entries.push(entry);
  }
  return entries.sort(byName);
}

// Code-unit order, as readdirSync's byte order for every name outside the astral planes. One sort of names already
// in memory, with no comparator work beyond two string comparisons, costs a few milliseconds per 50,000 entries.
function byName(left: fs.Dirent, right: fs.Dirent): number {
  if (left.name < right.name) {
    return -1;
  }
  if (left.name > right.name) {
    return 1;
  }
  return 0;
}
