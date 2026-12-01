// Which tests the gate runs, found by name rather than listed by hand: every
// `*.test.js` and `*.test.ts` under test/, outside the fixtures, the corpus,
// the integration suite and the helpers. A new test file is in the gate the
// moment it exists; there is no second list to forget to update. The few
// suites that need something unusual say so in testSuites.ts.

import fs = require('node:fs');
import path = require('node:path');
import { TEST_SUITES, type SuiteOptions } from './testSuites';

export const DISCOVERY_LIMITS = {
  /**
   * Test files in the tree: a runaway guard, not a budget. 1,611 on 2026-12-01, up from 251 two
   * months earlier; at 2,000 it would have refused new tests within weeks.
   */
  testFilesMax: 50_000,
  /** Folder depth below test/. The mirror is three deep. */
  folderDepthMax: 8,
} as const satisfies Record<string, number>;

// Folders below test/ that hold inputs and support, never suites.
const NOT_SUITES = new Set(['corpus', 'fixtures', 'helpers', 'integration']);
const TEST_FILE = /\.test\.(?:js|ts)$/;

export interface Suite {
  // The repository path of the test file, as testSuites.ts names it.
  readonly file: string;
  // The file's path below test/ without its suffix: `renderer/props/listField`.
  readonly name: string;
  readonly options: SuiteOptions;
}

/** Every test file under `test/`, repository-relative, sorted. */
export function discoverTestFiles(root: string): readonly string[] {
  const found: string[] = [];
  const pending: { readonly folder: string; readonly depth: number }[] = [{ folder: 'test', depth: 0 }];
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === undefined) {
      break;
    }
    if (next.depth > DISCOVERY_LIMITS.folderDepthMax) {
      throw new Error(`discoverTestFiles: ${next.folder} is deeper than the limit`);
    }
    for (const entry of fs.readdirSync(path.join(root, next.folder), { withFileTypes: true })) {
      const file = `${next.folder}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!(next.depth === 0 && NOT_SUITES.has(entry.name))) {
          pending.push({ folder: file, depth: next.depth + 1 });
        }
      } else if (TEST_FILE.test(entry.name)) {
        found.push(file);
      }
    }
    if (found.length > DISCOVERY_LIMITS.testFilesMax) {
      throw new Error('discoverTestFiles: more test files than the limit');
    }
  }
  return found.sort();
}

/** The suites for these files, with each one's options from testSuites.ts. */
export function suitesFor(files: readonly string[]): readonly Suite[] {
  const known = new Set(files);
  const stale = Object.keys(TEST_SUITES).filter((file) => !known.has(file));
  if (stale.length > 0) {
    throw new Error(`testSuites.ts names files that are not tests: ${stale.join(', ')}`);
  }
  return files.map((file) => ({
    file,
    name: file.slice('test/'.length).replace(TEST_FILE, ''),
    options: TEST_SUITES[file] ?? {},
  }));
}

/** Which runs carry a suite: `every-run` (the full gate, the shards, pre-push) or `nightly`. */
export type SuiteTier = 'every-run' | 'nightly';

export const SUITE_TIERS = ['every-run', 'nightly'] as const satisfies readonly SuiteTier[];

export function tierOf(suite: Suite): SuiteTier {
  return suite.options.tier === 'nightly' ? 'nightly' : 'every-run';
}

/** The suites of one tier, in their original order. The tiers partition the suites. */
export function suitesInTier(suites: readonly Suite[], tier: SuiteTier): readonly Suite[] {
  const selected = suites.filter((suite) => tierOf(suite) === tier);
  if (selected.length > suites.length) {
    throw new Error('suitesInTier: a tier cannot hold more suites than exist');
  }
  return selected;
}

// A suite that opens Electron either runs under the Electron binary or starts it from a probe by
// `electronPath`, the name every probe here gives the path `require('electron')` returns.
const STARTS_ELECTRON = /\belectronPath\b|require\(['"]electron['"]\)/;

/** Whether this suite launches real Electron processes, so the pool can cap how many run at once. */
export function startsElectron(root: string, suite: Suite): boolean {
  if (suite.options.runner === 'electron') {
    return true;
  }
  return STARTS_ELECTRON.test(fs.readFileSync(path.join(root, suite.file), 'utf8'));
}

// A query's letters only, lower-cased: `test:popoverdropdown`, `popover-dropdown`
// and `popoverDropdown` all name the same suite.
function folded(text: string): string {
  return text
    .replace(/^test:/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * The suites a command line asks for: each query matches a suite by its
 * name's last part, ignoring case and punctuation, or — when it holds a `/` —
 * every suite whose name starts with it (`electron/parse`). No queries is
 * every suite. Queries that match nothing come back for the caller to report.
 */
export function selectSuites(
  suites: readonly Suite[],
  queries: readonly string[],
): { readonly selected: readonly Suite[]; readonly unmatched: readonly string[] } {
  if (queries.length === 0) {
    return { selected: suites, unmatched: [] };
  }
  const selected = new Set<Suite>();
  const unmatched: string[] = [];
  for (const query of queries) {
    const matches = suites.filter((suite) => matchesQuery(suite, query));
    if (matches.length === 0) {
      unmatched.push(query);
    }
    for (const suite of matches) {
      selected.add(suite);
    }
  }
  return { selected: suites.filter((suite) => selected.has(suite)), unmatched };
}

function matchesQuery(suite: Suite, query: string): boolean {
  if (query.includes('/')) {
    return suite.name.startsWith(query.replace(/^test\//, ''));
  }
  const last = suite.name.split('/').pop() ?? suite.name;
  return folded(last) === folded(query);
}
