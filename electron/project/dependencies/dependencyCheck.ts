// Whether a project's installed packages match what it asks for: what a clone, an unzipped download or a `git pull`
// leaves behind is a package.json and a lockfile with no node_modules, or with one from before the change.
//
// The check is cheap on purpose, since it runs on every open: each direct dependency (`dependencies` and
// `devDependencies`) must have its folder with a package.json in a node_modules the project installs to (the project,
// or its workspace's root, electron/lib/installFolders.ts). With an npm, pnpm or Bun lockfile, the version installed
// must also be the version locked, which is what a pulled lockfile changes (lockedVersions.ts reads the last two). Yarn's
// lockfiles are not parsed: a missing package is what a stale install of Yarn's shows first.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import type { DependencyNeed } from '../../../shared/ipc/dependencyInstall';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { installFolders, usesYarnPlugAndPlay } from '../../lib/installFolders';
import { bunLockedVersions, pnpmLockedVersions, type LockedQuery } from './lockedVersions';

export const DEPENDENCY_CHECK_LIMITS = {
  /** Direct dependencies looked at; a manifest with more is checked by its first ones. */
  dependenciesMax: 4096,
  /** package.json and package-lock.json read at most this many bytes; a larger lockfile is not compared. */
  manifestBytesMax: 1024 * 1024,
  lockfileBytesMax: 64 * 1024 * 1024,
} as const satisfies Record<string, number>;

export type DependencyCheck =
  | { readonly kind: 'ready' }
  /** No package.json, or one that cannot be read: nothing to install, and the install would only fail. */
  | { readonly kind: 'no-manifest' }
  | { readonly kind: 'needs-install'; readonly need: DependencyNeed; readonly first: string };

export function checkDependencies(projectPath: string, manager: PackageManager): DependencyCheck {
  assert(path.isAbsolute(projectPath), 'checkDependencies: the project folder is absolute');
  const manifest = readJsonRecord(path.join(projectPath, 'package.json'), DEPENDENCY_CHECK_LIMITS.manifestBytesMax);
  if (manifest === undefined) {
    return { kind: 'no-manifest' };
  }
  // Yarn Plug'n'Play keeps no node_modules: its own `.pnp.cjs` is the install.
  if (manager === 'yarn' && usesYarnPlugAndPlay(projectPath)) {
    return { kind: 'ready' };
  }
  const names = directDependencies(manifest);
  const installs = installFolders(projectPath);
  const folders = installs.map((folder) => path.join(folder, 'node_modules'));
  if (names.length > 0 && !folders.some((folder) => fs.existsSync(folder))) {
    const first = names[0];
    assert(first !== undefined, 'checkDependencies: a non-empty list has a first name');
    return { kind: 'needs-install', need: 'missing', first };
  }
  const projectName = typeof manifest['name'] === 'string' ? manifest['name'] : undefined;
  const locked = lockedVersions(manager, { projectPath: path.resolve(projectPath), folders: installs, projectName, names });
  for (const name of names) {
    const installed = installedVersion(folders, name);
    if (installed === undefined) {
      return { kind: 'needs-install', need: 'missing', first: name };
    }
    const wanted = locked?.get(name);
    if (wanted !== undefined) {
      if (wanted !== installed && !(manager === 'bun' && leftoverCopy(folders, name, wanted))) {
        return { kind: 'needs-install', need: 'outdated', first: name };
      }
    }
  }
  return { kind: 'ready' };
}

/** The names under `dependencies` and `devDependencies`, at most dependenciesMax. */
export function directDependencies(manifest: Readonly<Record<string, unknown>>): readonly string[] {
  const names = new Set<string>();
  for (const section of ['dependencies', 'devDependencies']) {
    const entries = toRecord(manifest[section]);
    if (entries === undefined) {
      continue;
    }
    for (const name of Object.keys(entries)) {
      if (names.size < DEPENDENCY_CHECK_LIMITS.dependenciesMax) {
        if (validPackageName(name)) {
          names.add(name);
        }
      }
    }
  }
  return [...names];
}

// Bun leaves a workspace member's own copy behind when the member goes back to the version the root shares, and then
// says there is nothing to change. An install would not remove it, so it would be asked for on every open.
function leftoverCopy(folders: readonly string[], name: string, wanted: string): boolean {
  return folders.slice(1).some((folder) => installedVersion([folder], name) === wanted);
}

// A name that is a folder inside node_modules, never a path out of it.
function validPackageName(name: string): boolean {
  return /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name) && !name.includes('..');
}

function installedVersion(folders: readonly string[], name: string): string | undefined {
  for (const folder of folders) {
    const manifest = readJsonRecord(path.join(folder, name, 'package.json'), DEPENDENCY_CHECK_LIMITS.manifestBytesMax);
    if (manifest !== undefined) {
      const version = manifest['version'];
      // A package with no version (a workspace link, a local folder) is installed all the same.
      return typeof version === 'string' ? version : '';
    }
  }
  return undefined;
}

function lockedVersions(manager: PackageManager, query: LockedQuery): ReadonlyMap<string, string> | undefined {
  switch (manager) {
    case 'npm':
      return npmLockedVersions(query.projectPath);
    case 'pnpm':
      return pnpmLockedVersions(query);
    case 'bun':
      return bunLockedVersions(query);
    case 'yarn':
      return undefined;
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

// An npm lockfile, v2 or v3, says `packages["node_modules/<name>"].version`. A v1 lockfile, a link or a missing version is not
// compared, so only a real difference asks for an install.
function npmLockedVersions(projectPath: string): ReadonlyMap<string, string> | undefined {
  const lockfile = readJsonRecord(path.join(projectPath, 'package-lock.json'), DEPENDENCY_CHECK_LIMITS.lockfileBytesMax);
  const packages = toRecord(lockfile?.['packages']);
  if (packages === undefined) {
    return undefined;
  }
  const versions = new Map<string, string>();
  const prefix = 'node_modules/';
  for (const [key, value] of Object.entries(packages)) {
    if (!key.startsWith(prefix)) {
      continue;
    }
    const name = key.slice(prefix.length);
    // A nested copy (`node_modules/a/node_modules/b`) is not a direct dependency.
    if (name.includes('/node_modules/')) {
      continue;
    }
    const entry = toRecord(value);
    const version = entry?.['version'];
    if (typeof version === 'string' && entry?.['link'] !== true) {
      versions.set(name, version);
    }
  }
  return versions;
}

function readJsonRecord(file: string, bytesMax: number): Readonly<Record<string, unknown>> | undefined {
  let text: string;
  try {
    if (fs.statSync(file).size > bytesMax) {
      return undefined;
    }
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return toRecord(parsed);
  } catch {
    return undefined;
  }
}
