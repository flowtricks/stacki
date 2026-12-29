// Which project files a running dev server never loads by itself, so a change to them needs a restart
// (docs/preview-restart.md has the measurements this list is made from).
//
// Measured on Astro 7 as Stacki starts it (its generated config, which imports the project's): an edit to the
// project's astro.config, an integration added to it, a tsconfig/jsconfig change (paths) and a dependency that
// was upgraded are all missed until a restart. A `.env` change, a content config change, a new dependency named
// in package.json and a package.json script change are picked up by Astro or Vite on their own, so none of them
// is listed here: a second restart would only cost the person a few seconds.
//
// A dependency change is seen through what an install writes when it finishes: a lockfile in the project, or the
// marker a package manager writes into node_modules last (npm's `.package-lock.json`, pnpm's `.modules.yaml`,
// Yarn's `.yarn-state.yml` and `.yarn-integrity`). Bun writes no marker, so a Bun project's installed packages are
// compared instead once their folder goes quiet (packagesStamp.ts). Any other change to node_modules' own entries is install
// activity: it holds a restart back until the install goes quiet, and restarts nothing by itself. Dot folders in
// node_modules are caches (Vite's `.vite`, Stacki's own `.avb` the dev server is started with), never installs:
// counting them would make each restart cause the next.
import { assert } from '../../shared/core/assert';
import type { DevRestartTrigger } from '../../shared/ipc/devServerControl';
import { PROJECT_LOCKFILES } from '../../shared/properties/packageManager';
import { ASTRO_CONFIG_FILES } from './devServerChecks';

export const RESTART_TRIGGER_LIMITS = {
  /** A file larger than this is compared by size and time, not read: a lockfile is rarely past a few megabytes. */
  fileBytesMax: 64 * 1024 * 1024,
  /** Names longer than this are no file of ours. */
  nameCharsMax: 255,
} as const satisfies Record<string, number>;

/**
 * Every name an Astro config can have (Astro's own restart matches `astro.config.{mjs,mts,cjs,cts,js,ts}`): the ones
 * Astro finds by itself, and the ones a `--config` can name. Creating, deleting or renaming any of them is a change.
 */
export const ASTRO_CONFIG_WATCHED: readonly string[] = [...ASTRO_CONFIG_FILES, 'astro.config.cts'];

const TYPESCRIPT_CONFIGS: readonly string[] = ['tsconfig.json', 'jsconfig.json'];
const INSTALL_MARKERS: readonly string[] = ['.package-lock.json', '.modules.yaml', '.yarn-state.yml', '.yarn-integrity'];
/** node_modules' own entry for executables: an install changes it, and nothing else does. */
const PACKAGE_BINARIES = '.bin';

/** The trigger a change to `name`, an entry of the project folder itself, stands for; undefined when it needs none. */
export function classifyProjectEntry(name: string): DevRestartTrigger | undefined {
  assert(!name.includes('/'), 'classifyProjectEntry: an entry of the project folder, not a path');
  if (name.length > RESTART_TRIGGER_LIMITS.nameCharsMax) {
    return undefined;
  }
  if (ASTRO_CONFIG_WATCHED.includes(name)) {
    return 'astro-config';
  }
  if (TYPESCRIPT_CONFIGS.includes(name)) {
    return 'typescript-config';
  }
  if (PROJECT_LOCKFILES.includes(name)) {
    return 'dependencies';
  }
  return undefined;
}

export type PackagesEntryChange = 'dependencies' | 'activity' | 'ignored';

/** What a change to `name`, an entry of the project's node_modules, means. */
export function classifyPackagesEntry(name: string): PackagesEntryChange {
  assert(!name.includes('/'), 'classifyPackagesEntry: an entry of node_modules, not a path');
  if (name.length === 0) {
    return 'ignored';
  }
  if (name.length > RESTART_TRIGGER_LIMITS.nameCharsMax) {
    return 'ignored';
  }
  if (INSTALL_MARKERS.includes(name)) {
    return 'dependencies';
  }
  if (name === PACKAGE_BINARIES) {
    return 'activity';
  }
  if (name.startsWith('.')) {
    return 'ignored';
  }
  return 'activity';
}

/**
 * What a watched file holds, to tell a real change from an event that changed nothing (a touch, a save of the same
 * bytes, the operating system reporting one write twice). `missing` is a file that is not there.
 */
export type FileStamp =
  | { readonly kind: 'missing' }
  | { readonly kind: 'content'; readonly digest: string }
  | { readonly kind: 'large'; readonly sizeBytes: number; readonly modifiedMs: number };

export function sameStamp(before: FileStamp | undefined, after: FileStamp): boolean {
  if (before === undefined) {
    return false;
  }
  switch (before.kind) {
    case 'missing': {
      return after.kind === 'missing';
    }
    case 'content': {
      return after.kind === 'content' && after.digest === before.digest;
    }
    case 'large': {
      return after.kind === 'large' && after.sizeBytes === before.sizeBytes && after.modifiedMs === before.modifiedMs;
    }
    default: {
      const unreachable: never = before;
      return unreachable;
    }
  }
}
