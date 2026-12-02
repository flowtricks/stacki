// What the build makes of a file() collection whose loader has a parser, so Stacki shows the rows Astro builds
// rather than its own reading of the file (docs/cms-sources-astro-facts.md, gaps G4 and G5).
//
// Stacki never runs a loader's load(). A parser is different: it is a pure function of the file's text that the
// config module already defined, and the config reader's child process (contentConfig.ts) already runs that module.
// So the child runs the parser once over the file and answers with the ids and rows it made, or the error it threw.
// A parser that throws leaves the build with no rows (file() logs and carries on), which Stacki shows as an error
// instead of a table of rows that will never be published.
import fs from 'node:fs';

import { assert } from '../../../shared/core/assert';
import { astroArrayIds } from '../../../shared/properties/cmsSources/astroEntryIds';

export const BUILD_CHECK_LIMITS = {
  rowsMax: 5_000,
  detailCharsMax: 300,
  fileBytesMax: 8 * 1024 * 1024,
  cacheEntriesMax: 64,
} as const satisfies Record<string, number>;

/** One row as the build makes it: its id and the parser's data for it. */
export interface BuildRow {
  readonly id: string;
  readonly data: Readonly<Record<string, unknown>>;
}

export type BuildCheck =
  /** The parser ran: the rows the build keeps, in the parser's order, and how many it leaves out. */
  | { readonly kind: 'rows'; readonly rows: readonly BuildRow[]; readonly skipped: number }
  /** The parser threw: the build has no rows for this collection. */
  | { readonly kind: 'threw'; readonly detail: string }
  /** The check could not run (the reader is down, the file is too large): Stacki falls back to its own reading. */
  | { readonly kind: 'unchecked' };

/** Runs a collection's parser over a text in the config reader's child; the raw answer is parsed here. */
export type ParserRunner = (collection: string, text: string) => Promise<unknown>;

/** The child's answer as a BuildCheck: bounded, every row an object, every id Astro's (astroEntryIds.ts). */
export function parseBuildAnswer(input: unknown): BuildCheck {
  const value = plain(input);
  if (value === undefined) {
    return { kind: 'unchecked' };
  }
  const threw = value['threw'];
  if (typeof threw === 'string') {
    return { kind: 'threw', detail: threw.slice(0, BUILD_CHECK_LIMITS.detailCharsMax) };
  }
  if (value['tooMany'] === true) {
    return { kind: 'threw', detail: `More than ${BUILD_CHECK_LIMITS.rowsMax} rows.` };
  }
  const shape = value['shape'];
  const data = value['data'];
  if (shape === 'array' && Array.isArray(data)) {
    return arrayRows(data);
  }
  const keyed = plain(data);
  if (shape === 'keyed' && keyed !== undefined) {
    return keyedRows(keyed);
  }
  return { kind: 'unchecked' };
}

function arrayRows(data: readonly unknown[]): BuildCheck {
  if (data.length > BUILD_CHECK_LIMITS.rowsMax) {
    return { kind: 'threw', detail: `More than ${BUILD_CHECK_LIMITS.rowsMax} rows.` };
  }
  const ids = astroArrayIds(data);
  const rows = ids.kept.map(({ index, id }) => ({ id, data: plain(data[index]) ?? {} }));
  assert(rows.length <= BUILD_CHECK_LIMITS.rowsMax, 'Build rows stay bounded');
  return { kind: 'rows', rows, skipped: ids.skipped.length + ids.replaced.length };
}

// An object keyed by id: each key is an entry, `$schema` aside (file.js skips a string `$schema`).
function keyedRows(data: Readonly<Record<string, unknown>>): BuildCheck {
  const entries = Object.entries(data).filter(([key, item]) => !(key === '$schema' && typeof item === 'string'));
  if (entries.length > BUILD_CHECK_LIMITS.rowsMax) {
    return { kind: 'threw', detail: `More than ${BUILD_CHECK_LIMITS.rowsMax} rows.` };
  }
  const rows = entries.map(([id, item]) => ({ id, data: plain(item) ?? {} }));
  return { kind: 'rows', rows, skipped: 0 };
}

function plain(input: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(input));
}

// The answers already had, by collection, file and the file's size and time: reading the CMS list again must not
// run every parser again, and an edit to the file (a new size or time) asks once more.
const cache = new Map<string, BuildCheck>();

/** The build check for a collection's file, from the cache or the runner. */
export async function checkBuild(
  run: ParserRunner,
  target: { readonly collection: string; readonly projectPath: string; readonly absolute: string },
): Promise<BuildCheck> {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(target.absolute);
  } catch {
    return { kind: 'unchecked' };
  }
  if (stat.size > BUILD_CHECK_LIMITS.fileBytesMax) {
    return { kind: 'unchecked' };
  }
  const key = `${target.projectPath}\u0000${target.collection}\u0000${target.absolute}\u0000${stat.size}\u0000${stat.mtimeMs}`;
  const known = cache.get(key);
  if (known !== undefined) {
    return known;
  }
  let answer: BuildCheck;
  try {
    answer = parseBuildAnswer(await run(target.collection, fs.readFileSync(target.absolute, 'utf8')));
  } catch {
    // The reader is down or timed out: no answer, never a guess. The next read asks again.
    return { kind: 'unchecked' };
  }
  if (cache.size >= BUILD_CHECK_LIMITS.cacheEntriesMax) {
    cache.clear();
  }
  cache.set(key, answer);
  assert(cache.size <= BUILD_CHECK_LIMITS.cacheEntriesMax, 'The build check cache is bounded');
  return answer;
}
