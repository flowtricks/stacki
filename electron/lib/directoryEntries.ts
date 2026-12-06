// A directory's entries, read as sliced work (slicedWork.ts).
//
// fs.readdirSync reads a whole directory in one call. For a folder of tens of thousands of files that one call is
// the longest block a listing has: about 23 ms on an Apple-silicon Mac, and over a second on GitHub's Windows
// runner, where the assets listing of a 50,000-file public folder blocked the main process for 1,263 ms (run
// 47647715230, projectScale). An open directory handle reads a few entries at a time, so the walker can yield
// between entries and the driver returns to the event loop whenever its slice is used up.
import * as fs from 'fs';
import type { SlicedWork } from './slicedWork';

/**
 * Every entry of `directory`, yielding after each, in the order `fs.readdirSync` gives them on macOS and Linux
 * (sorted by name), on every system, so a listing reads the same wherever it runs. Throws as `fs.opendirSync` and
 * `Dir.readSync` throw (a missing or unreadable directory).
 */
export function* directoryEntriesSliced(directory: string): SlicedWork<fs.Dirent[]> {
  const entries: fs.Dirent[] = [];
  const handle = fs.opendirSync(directory);
  try {
    // Bounded by the directory itself: each read returns one entry it holds, and null once all are read.
    for (let entry = handle.readSync(); entry !== null; entry = handle.readSync()) {
      entries.push(entry);
      yield;
    }
  } finally {
    handle.closeSync();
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
