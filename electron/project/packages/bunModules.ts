// What a Bun run leaves in node_modules, and taking it out again. Bun's own install puts every package back that the
// lockfile names, even after it was killed halfway (tried by killing Bun 1.3 to 1.5 at random moments, with whole
// folder trees compared), but it never takes out what the lockfile does not name: an undone addition stays, and so do
// the folders of a stopped run (`.old-…`, `.bun-tmp-…`). A package left behind would still be found by the site's
// imports here and by no one else's install. So what was there before is written down, and the rest is removed after.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { TEST_BUILDS_FOLDER } from './buildFolder';

/** A folder that holds packages, to be listed: `node_modules`, a package's own, or one inside Bun's store. */
interface Pending {
  readonly folder: string;
  readonly kind: 'modules' | 'group' | 'store';
}

function entriesOf(folder: string): readonly fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return []; // Not there: nothing is installed in it.
  }
}

/**
 * Every package, program and store copy in these folders' node_modules, absolute, parents before what is in them.
 * - Hoisted: `node_modules/<name>`, and `node_modules/<name>/node_modules/<other>` where two versions are needed.
 * - Isolated: links in node_modules, and `node_modules/.bun/<name>@<version>`, each with a node_modules of its own.
 * Links are listed and never followed, so a store shared by all projects (`globalStore`) is left alone. The walk
 * visits each folder that is really there once.
 */
export function bunEntries(folders: readonly string[]): ReadonlySet<string> {
  const found = new Set<string>();
  const pending: Pending[] = folders.map((folder) => ({ folder: path.join(folder, 'node_modules'), kind: 'modules' }));
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const entry of entriesOf(next.folder)) {
      const full = path.join(next.folder, entry.name);
      if (next.kind === 'modules' && entry.name.startsWith('.')) {
        if (entry.name === '.bin' || entry.name === '.bun') {
          found.add(full);
          pending.push({ folder: full, kind: entry.name === '.bin' ? 'group' : 'store' });
        } else if (/^\.(?:old|bun-tmp)-/.test(entry.name)) {
          found.add(full);
        } else if (entry.name.startsWith('.old_modules-') && !fs.existsSync(path.join(full, TEST_BUILDS_FOLDER))) {
          // Up to 1.3, a hoisted site that bunfig.toml now makes isolated: Bun moves all of node_modules in here. With
          // a test build of another Stacki inside, it may hold the site's own deploy output, which is never deleted.
          found.add(full);
        }
        continue; // Other dot folders are the caches of tools (`.vite`, `.astro`) and test builds (buildFolder.ts).
      }
      found.add(full);
      if (!entry.isDirectory() || path.basename(next.folder) === '.bin') {
        continue;
      }
      if (next.kind === 'modules' && entry.name.startsWith('@')) {
        pending.push({ folder: full, kind: 'group' });
      } else if (next.kind === 'store' && entry.name === 'node_modules') {
        pending.push({ folder: full, kind: 'modules' });
      } else {
        const nested = path.join(full, 'node_modules');
        if (fs.existsSync(nested)) {
          found.add(nested); // Bun up to 1.3 leaves it behind empty.
          pending.push({ folder: nested, kind: 'modules' });
        }
      }
    }
  }
  return found;
}

/** Takes out what is there now and was not `before`; a link is removed, never what it points to. */
export function removeBunStrays(folders: readonly string[], before: ReadonlySet<string>): void {
  for (const entry of bunEntries(folders)) {
    if (!before.has(entry)) {
      fs.rmSync(entry, { recursive: true, force: true });
    }
  }
}

/**
 * Removes the store's copies of `name@version` before a run that may run install scripts. Bun keeps the copy of a
 * removed package, and up to 1.4.3 it then links that copy again without running the script it was allowed to run.
 */
export function forgetStoreCopies(folders: readonly string[], targets: readonly string[]): void {
  for (const target of targets) {
    assert(target.length > 0, 'forgetStoreCopies: a target names a package');
    const copy = target.split('/').join('+');
    for (const folder of folders) {
      const store = path.join(folder, 'node_modules', '.bun');
      for (const entry of entriesOf(store)) {
        // `name@1.0.0`, or `name@1.0.0+<hash>` when its peers matter.
        if (entry.name === copy || entry.name.startsWith(`${copy}+`)) {
          fs.rmSync(path.join(store, entry.name), { recursive: true, force: true });
        }
      }
    }
  }
}
