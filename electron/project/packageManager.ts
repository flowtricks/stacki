// Which package manager a project uses. Kept apart from projectFiles so Studio's
// publishing services can share it without the project scan.

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { installFolders } from '../lib/installFolders';
import { readJson, parseRecord } from '../lib/mainHelpers';
import { parsePackageManagerField, type PackageManager } from '../../shared/properties/packageManager';

// By default `pnpm` blocks dependency build scripts and, since v11, exits with an error when it
// does, though everything else is installed. Keep them blocked; just don't fail the install.
export const PNPM_TOLERATE_IGNORED_BUILDS = '--config.strict-dep-builds=false';

// Installs a project's dependencies with its own manager.
//
// pnpm: Stacki's runner sets CI, and with CI set pnpm refuses to install a project whose lockfile is behind its
// package.json (ERR_PNPM_OUTDATED_LOCKFILE), which is what a `git pull` or an edited package.json leaves. The other
// managers bring the lockfile up to date, as pnpm does in a terminal, so it is told to.
export function installArguments(manager: PackageManager): readonly string[] {
  switch (manager) {
    case 'npm':
      return ['install', '--no-audit', '--no-fund'];
    case 'pnpm':
      return ['install', '--no-frozen-lockfile', PNPM_TOLERATE_IGNORED_BUILDS];
    case 'yarn':
    case 'bun':
      return ['install'];
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

// The packageManager field in package.json names it outright; otherwise the lockfile shows
// which one last installed; else npm. A package inside a workspace keeps neither (the root
// owns the lockfile and the field), so each folder up to the workspace's root, or else the
// repository's top folder, is asked in turn, nearest first, and no further: a stray lockfile
// in a parent folder, or the home folder, belongs to something else and once picked the wrong
// tool (the search used to run to the top of the disk).
export function detectPackageManager(directory: string, homePath: string = os.homedir()): PackageManager {
  return packageManagerOf(directory, homePath).manager;
}

/** Which manager, how it was found, and the other managers whose lockfiles are there too. */
export interface PackageManagerFinding {
  readonly manager: PackageManager;
  readonly source: 'field' | 'lockfile' | 'none';
  /** The folder whose field or lockfile decided; the project itself when nothing did. */
  readonly folder: string;
  /** Managers whose lockfiles sit beside the one that decided, which a person should resolve. */
  readonly conflicts: readonly PackageManager[];
}

export function packageManagerOf(directory: string, homePath: string = os.homedir()): PackageManagerFinding {
  for (const folder of detectionFolders(directory, homePath)) {
    const declared = declaredPackageManager(folder);
    const locked = lockfileManagers(folder);
    if (declared !== undefined) {
      return { manager: declared, source: 'field', folder, conflicts: locked.filter((manager) => manager !== declared) };
    }
    const first = locked[0];
    if (first !== undefined) {
      return { manager: first, source: 'lockfile', folder, conflicts: locked.slice(1) };
    }
  }
  return { manager: 'npm', source: 'none', folder: path.resolve(directory), conflicts: [] };
}

/** The folder itself, then each parent up to the filesystem root. A monorepo package keeps its lockfile, node_modules and `astro` dependency in the workspace root. */
export function ancestorsOf(directory: string): readonly string[] {
  let current = path.resolve(directory);
  const chain = [current];
  let parent = path.dirname(current);
  // Each step moves one folder up and stops where `dirname` stops changing: the root.
  while (parent !== current) {
    current = parent;
    chain.push(current);
    parent = path.dirname(current);
  }
  return chain;
}

/** Folder levels looked at above a project: real workspaces and repositories nest a few. */
const DETECTION_DEPTH_MAX = 16;

/**
 * The folders whose field or lockfile may decide, nearest first: up to the workspace's root when the project is in
 * one (installFolders), else up to the repository's top folder when there is one within reach, else the project
 * alone. Never the home folder or above it.
 */
export function detectionFolders(directory: string, homePath: string): readonly string[] {
  const install = installFolders(directory, homePath);
  const chain: string[] = [];
  let current = path.resolve(directory);
  for (let depth = 0; depth < DETECTION_DEPTH_MAX; depth += 1) {
    if (depth > 0 && isAtOrAbove(current, homePath)) {
      break;
    }
    chain.push(current);
    if (install.length > 1 && current === install.at(-1)) {
      return chain;
    }
    if (fs.existsSync(path.join(current, '.git'))) {
      return chain;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return install;
}

function isAtOrAbove(directory: string, homePath: string): boolean {
  const relative = path.relative(directory, path.resolve(homePath));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// The managers one folder's lockfiles name, in the order a tie was always broken: pnpm, Yarn, Bun, npm.
function lockfileManagers(directory: string): readonly PackageManager[] {
  const has = (file: string): boolean => fs.existsSync(path.join(directory, file));
  const found: PackageManager[] = [];
  if (has('pnpm-lock.yaml') || has('pnpm-workspace.yaml')) {
    found.push('pnpm');
  }
  if (has('yarn.lock')) {
    found.push('yarn');
  }
  if (has('bun.lockb') || has('bun.lock')) {
    found.push('bun');
  }
  if (has('package-lock.json') || has('npm-shrinkwrap.json')) {
    found.push('npm');
  }
  return found;
}

function declaredPackageManager(directory: string): PackageManager | undefined {
  const manifest = path.join(directory, 'package.json');
  if (!fs.existsSync(manifest)) {
    return undefined;
  }
  try {
    return parsePackageManagerField(parseRecord(readJson(manifest))['packageManager']);
  } catch {
    // An unreadable package.json falls back to the lockfile; the install reports it.
    return undefined;
  }
}
