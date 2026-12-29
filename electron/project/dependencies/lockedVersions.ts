// The versions a pnpm or Bun lockfile gives a project's direct packages, for the check made on every open
// (dependencyCheck.ts). Kept small and quick for that: only the project's own part of the lockfile is read, and a
// pnpm install that is up to date is known without parsing anything.
//
// Only a plain version is answered. A link, a folder, a git address or a version this cannot place is left out, so it
// is never compared and never asks for an install that would change nothing.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { assert } from '../../../shared/core/assert';
import { toArray, toRecord } from '../../../shared/core/record';
import { parseJsonWithCommas } from '../packages/lockfiles';

type Versions = ReadonlyMap<string, string>;

/** What is asked: the project, the folders an install fills for it (nearest first), its name and its direct packages. */
export interface LockedQuery {
  readonly projectPath: string;
  readonly folders: readonly string[];
  readonly projectName: string | undefined;
  readonly names: readonly string[];
}

const PLAIN_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** The locked version of each direct package, or undefined when the lockfile says nothing to compare. */
export function pnpmLockedVersions(query: LockedQuery): Versions | undefined {
  const found = nearest(query.folders, 'pnpm-lock.yaml');
  if (found === undefined) {
    return undefined;
  }
  // This is the copy pnpm keeps of the lockfile it last installed from. The same text means there is nothing to compare.
  if (readText(path.join(found.folder, 'node_modules', '.pnpm', 'lock.yaml')) === found.text) {
    return undefined;
  }
  const importers = toRecord(parseImporters(found.text));
  const importer = path.relative(found.folder, query.projectPath).split(path.sep).join('/');
  const own = toRecord(importers?.[importer === '' ? '.' : importer]);
  const versions = new Map<string, string>();
  for (const section of ['dependencies', 'devDependencies']) {
    const entries = toRecord(own?.[section]) ?? {};
    for (const [name, entry] of Object.entries(entries)) {
      const written = toRecord(entry)?.['version'];
      if (typeof written === 'string') {
        // `1.2.3(react@19.0.0)`: the peers this copy was installed with follow the version.
        keepPlain(versions, name, written.split('(')[0] ?? written);
      }
    }
  }
  return versions;
}

/** Bun's text lockfile. The older binary one is not read, so its projects are checked by presence alone. */
export function bunLockedVersions(query: LockedQuery): Versions | undefined {
  const found = nearest(query.folders, 'bun.lock');
  if (found === undefined) {
    return undefined;
  }
  const packages = toRecord(toRecord(parseJsonWithCommas(found.text))?.['packages']);
  if (packages === undefined) {
    return undefined;
  }
  const versions = new Map<string, string>();
  for (const name of query.names) {
    // A workspace member whose version differs from the shared one has an entry of its own, under the member's name.
    const own = query.projectName === undefined ? undefined : packages[`${query.projectName}/${name}`];
    const resolved = toArray(own ?? packages[name])?.[0];
    if (typeof resolved === 'string') {
      keepPlain(versions, name, resolved.slice(resolved.lastIndexOf('@') + 1));
    }
  }
  return versions;
}

function keepPlain(versions: Map<string, string>, name: string, version: string): void {
  if (PLAIN_VERSION.test(version)) {
    versions.set(name, version);
  }
}

// The `importers` section alone: a large site's lockfile is tens of thousands of lines, nearly all of them the list of
// every package, and parsing that on each open would be felt. A lockfile that holds two documents (a project that pins
// pnpm) has the project's own last. Lockfiles from before pnpm 9 may have no such section and are not compared.
function parseImporters(text: string): unknown {
  const lines = text.split(/\r?\n/);
  const start = lines.lastIndexOf('importers:');
  if (start === -1) {
    return undefined;
  }
  const length = lines.slice(start + 1).findIndex((line) => /^\S/.test(line));
  const section = length === -1 ? lines.slice(start + 1) : lines.slice(start + 1, start + 1 + length);
  try {
    // Aliases are refused: a lockfile never has any.
    const parsed: unknown = parseYaml(section.join('\n'), { maxAliasCount: 0, uniqueKeys: false, prettyErrors: false });
    return parsed;
  } catch {
    return undefined; // Merge conflict markers, or no lockfile of pnpm's.
  }
}

function nearest(folders: readonly string[], name: string): { readonly folder: string; readonly text: string } | undefined {
  assert(folders.length > 0, 'nearest: the project itself is an install folder');
  for (const folder of folders) {
    const text = readText(path.join(folder, name));
    if (text !== undefined) {
      return { folder, text };
    }
  }
  return undefined;
}

function readText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}
