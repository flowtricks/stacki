// Where a sheet source's rows wait between fetches, so the CMS table opens at once (instant UI) and Studio can show
// them without fetching:
//   - `.stacki/preview/sources/<collection>.csv`: the last fetched CSV, exactly as fetched. Ignored by Git (the
//     only ignored `.stacki/` path), so it is this computer's own cache.
//   - `.stacki/preview/sources/<collection>.json`: when it was fetched, and when the last attempt failed.
//   - the source's saved copy (`src/data/<name>.snapshot.csv`, when the source keeps one): committed with the site,
//     so a clean build and hosted Studio have rows too. Rewritten after each successful refresh, never deleted.
// The table lists the cache when there is one, else the saved copy. None of this is part of an undo step: a
// refresh brings in the sheet's rows, it does not change the site.
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../../../shared/core/assert';
import { toRecord } from '../../../../shared/core/record';
import { createProjectText, writeProjectText } from '../../../documents/documentWrites';
import { readProjectFile } from '../sourceSteps';

export const SHEET_STATE_LIMITS = {
  /** The state file is a few numbers; anything larger is not Stacki's. */
  stateBytesMax: 4096,
  /** A cached or saved CSV: the codec's own cap. */
  rowsBytesMax: 8 * 1024 * 1024,
} as const satisfies Record<string, number>;

const CACHE_FOLDER = '.stacki/preview/sources';
const STATE_VERSION = 1;

/** What a source's last fetches left behind. Times are milliseconds since 1970. */
export interface SheetState {
  readonly fetchedAtMs: number | undefined;
  readonly failedAtMs: number | undefined;
}

const NO_STATE: SheetState = { fetchedAtMs: undefined, failedAtMs: undefined };

/** The rows file the table lists, project-relative: the cache, else the saved copy; undefined when there is neither. */
export function sheetRowsFile(projectPath: string, collection: string, snapshot: string | undefined): string | undefined {
  const cache = cacheFile(collection, 'csv');
  if (fs.existsSync(path.join(projectPath, cache))) {
    return cache;
  }
  if (snapshot !== undefined && fs.existsSync(path.join(projectPath, snapshot))) {
    return snapshot;
  }
  return undefined;
}

/** The source's state, or none when it was never fetched here (or its state file is not one Stacki wrote). */
export function readSheetState(projectPath: string, collection: string): SheetState {
  const file = path.join(projectPath, cacheFile(collection, 'json'));
  let raw: string;
  try {
    if (fs.statSync(file).size > SHEET_STATE_LIMITS.stateBytesMax) {
      return NO_STATE;
    }
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    return NO_STATE;
  }
  let parsed: unknown;
  try {
    const value: unknown = JSON.parse(raw);
    parsed = value;
  } catch {
    return NO_STATE;
  }
  const value = toRecord(parsed);
  if (value?.['version'] !== STATE_VERSION) {
    return NO_STATE;
  }
  return { fetchedAtMs: timeOf(value['fetchedAtMs']), failedAtMs: timeOf(value['failedAtMs']) };
}

/** Keeps a successful fetch: the cache, the state, and the saved copy when the source has one and its text changed. */
export function keepFetchedSheet(
  projectPath: string,
  source: { readonly collection: string; readonly snapshot: string | undefined },
  fetched: { readonly text: string; readonly fetchedAtMs: number },
): void {
  assert(Number.isSafeInteger(fetched.fetchedAtMs), 'A fetch has a time');
  writeCacheText(projectPath, cacheFile(source.collection, 'csv'), fetched.text);
  writeState(projectPath, source.collection, { fetchedAtMs: fetched.fetchedAtMs, failedAtMs: undefined });
  if (source.snapshot !== undefined) {
    const absolute = path.join(projectPath, source.snapshot);
    assert(absolute.startsWith(`${path.resolve(projectPath)}${path.sep}`), 'A saved copy is inside its project');
    const before = readProjectFile(projectPath, source.snapshot);
    if (before === undefined) {
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      createProjectText(absolute, fetched.text);
    } else if (before !== fetched.text) {
      writeProjectText(absolute, fetched.text, before);
    }
  }
}

/** Notes a failed attempt; the rows shown stay as they were, and the table shows them as stale. */
export function noteSheetFailure(projectPath: string, collection: string, failedAtMs: number): void {
  assert(Number.isSafeInteger(failedAtMs), 'A failure has a time');
  const state = readSheetState(projectPath, collection);
  writeState(projectPath, collection, { fetchedAtMs: state.fetchedAtMs, failedAtMs });
}

function writeState(projectPath: string, collection: string, state: SheetState): void {
  const text = JSON.stringify({ version: STATE_VERSION, ...state });
  assert(text.length <= SHEET_STATE_LIMITS.stateBytesMax, 'A source state stays small');
  writeCacheText(projectPath, cacheFile(collection, 'json'), text);
}

// Cache files are this computer's own: written whole through a temporary file, so a reader never sees half of one.
function writeCacheText(projectPath: string, relative: string, text: string): void {
  const absolute = path.join(projectPath, relative);
  assert(absolute.startsWith(`${path.resolve(projectPath)}${path.sep}`), 'A cache file is inside its project');
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const temporary = `${absolute}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, text);
  fs.renameSync(temporary, absolute);
}

function cacheFile(collection: string, extension: 'csv' | 'json'): string {
  assert(/^[A-Za-z_][\w.-]{0,127}$/.test(collection), 'A cached source is named by its collection');
  return `${CACHE_FOLDER}/${collection}.${extension}`;
}

function timeOf(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isSafeInteger(input) && input > 0 ? input : undefined;
}
