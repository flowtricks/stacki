// Whether a Bun install changed what is installed. Bun writes no file that says an install finished, as npm, pnpm and
// Yarn do, and after a `git pull` its lockfile is already the new one, so the packages themselves are what is left to
// compare. Two installs leave two shapes (test/helpers/bunSite.ts):
// - hoisted: a folder per package, whose package.json has another size or time when its version changed;
// - isolated: a link per direct package into `node_modules/.bun/<name>@<version>`, and that store's own list.
// Nothing is parsed, so a site with a thousand packages is stamped in a few milliseconds.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { assert } from '../../shared/core/assert';

/** Bun's store of an isolated install, an entry of node_modules. */
export const BUN_STORE = '.bun';

/** A digest of what is installed in a node_modules folder; the same digest is the same packages. */
export function packagesStamp(packagesFolder: string): string {
  assert(path.isAbsolute(packagesFolder), 'packagesStamp: the packages folder is absolute');
  const lines: string[] = names(path.join(packagesFolder, BUN_STORE));
  for (const entry of entries(packagesFolder)) {
    if (entry.name.startsWith('.')) {
      continue; // Caches, and Bun's own leftovers.
    }
    if (entry.name.startsWith('@') && !entry.isSymbolicLink()) {
      for (const scoped of entries(path.join(packagesFolder, entry.name))) {
        lines.push(packageLine(packagesFolder, `${entry.name}/${scoped.name}`, scoped));
      }
    } else {
      lines.push(packageLine(packagesFolder, entry.name, entry));
    }
  }
  return createHash('sha256').update(lines.sort().join('\n')).digest('hex');
}

/**
 * The folders inside node_modules that an isolated install can change without touching node_modules itself, each with
 * its identity: the store, and every scope that holds links. None for a hoisted install, which replaces its packages
 * by way of node_modules, and whose scopes can be many. `storeFolder` is the node_modules with the store: in a
 * workspace the root's, while each member has its own links.
 */
export function isolatedFolders(packagesFolder: string, storeFolder: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  if (folderIdentity(path.join(storeFolder, BUN_STORE)) === undefined) {
    return found;
  }
  for (const entry of entries(packagesFolder)) {
    if (entry.name === BUN_STORE || (entry.name.startsWith('@') && !entry.isSymbolicLink())) {
      const folder = path.join(packagesFolder, entry.name);
      const identity = folderIdentity(folder);
      if (identity !== undefined) {
        found.set(folder, identity);
      }
    }
  }
  return found;
}

/** The folder's device and inode, or undefined when it is not there. */
export function folderIdentity(folder: string): string | undefined {
  try {
    const stats = fs.statSync(folder);
    return stats.isDirectory() ? `${stats.dev}:${stats.ino}` : undefined;
  } catch {
    return undefined;
  }
}

function packageLine(packagesFolder: string, name: string, entry: fs.Dirent): string {
  const folder = path.join(packagesFolder, name);
  try {
    if (entry.isSymbolicLink()) {
      return `${name} ${fs.readlinkSync(folder)}`;
    }
    const { size, mtimeMs } = fs.statSync(path.join(folder, 'package.json'));
    return `${name} ${String(size)} ${String(mtimeMs)}`;
  } catch {
    return `${name} missing`; // Halfway through an install; the stamp is taken again when it ends.
  }
}

function names(folder: string): string[] {
  return entries(folder).map((entry) => `${BUN_STORE}/${entry.name}`);
}

function entries(folder: string): readonly fs.Dirent[] {
  try {
    return fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}
