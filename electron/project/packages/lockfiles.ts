// Lockfiles, read as data and never by running a package manager (plan, appendix C): which version of each direct
// package is locked, and every package the project installs, direct or not, with whether it comes from the public
// registry. npm's package-lock.json (versions 1 to 3), pnpm's pnpm-lock.yaml, Yarn's yarn.lock (classic text and
// the newer YAML) and Bun's text bun.lock are read; Bun's binary bun.lockb is not ("direct packages only"). Anything
// a reader cannot place is left out and the read says it is incomplete, so a security check never claims more than
// it saw. Bounded throughout: a lockfile is read once, whole, up to PACKAGES_LIMITS.lockfileBytesMax.
import { parse as parseYaml, parseAllDocuments } from 'yaml';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { packageNameOf } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { parseVersion } from '../../../shared/properties/packages/semver';

export const LOCKFILE_NAMES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'] as const;
export type LockfileName = (typeof LOCKFILE_NAMES)[number];
/** Bun's: the text one first, which Bun reads when both are there. */
export const BUN_LOCKFILES = ['bun.lock', 'bun.lockb'] as const satisfies readonly LockfileName[];

export interface LockedPackage {
  readonly name: string;
  readonly version: string;
  /** From the public npm registry, as far as the lockfile shows; anything else is never sent anywhere. */
  readonly registry: boolean;
}

export type LockfileRead =
  | {
      readonly kind: 'read';
      /** Direct package name → the version locked for it. */
      readonly direct: ReadonlyMap<string, string>;
      /** Every installed package once per version, direct and indirect, bounded. */
      readonly all: readonly LockedPackage[];
      /** False when entries were skipped (unreadable, past a bound): what was not read is "Not checked". */
      readonly complete: boolean;
      /**
       * Bun only, else empty: every entry of bun.lock as it names it, `name` or `parent/name` where the parent has a
       * version of its own. Bun installs missing peers itself, and in its isolated layout only this file shows them.
       */
      readonly entries: ReadonlyMap<string, string>;
    }
  | { readonly kind: 'binary' }
  | { readonly kind: 'unreadable' };

/** What the project asks for: the lockfile is read against it. `importer` is the project's folder from the lockfile's. */
export interface LockContext {
  readonly specs: ReadonlyMap<string, string>;
  readonly importer: string;
}

const NPM_REGISTRY = /^https:\/\/registry\.npmjs\.org\//;
const YARN_REGISTRY = /^https:\/\/registry\.(?:yarnpkg\.com|npmjs\.org)\//;

class Collector {
  readonly direct = new Map<string, string>();
  private readonly seen = new Set<string>();
  readonly all: LockedPackage[] = [];
  readonly entries = new Map<string, string>();
  complete = true;

  /** A package from Git, a folder or a file: it has no version to ask about, and is counted as not checked. */
  addElsewhere(name: string, resolution: string): void {
    const key = `${name}@${resolution}`;
    if (this.seen.has(key)) {
      return;
    }
    if (this.all.length >= PACKAGES_LIMITS.lockPackagesMax) {
      this.complete = false;
      return;
    }
    this.seen.add(key);
    this.all.push({ name, version: resolution, registry: false });
  }

  add(name: string | undefined, version: string | undefined, origin: { readonly registry: boolean }): void {
    if (name === undefined || version === undefined || parseVersion(version) === undefined) {
      this.complete = false;
      return;
    }
    const key = `${name}@${version}`;
    if (this.seen.has(key)) {
      return;
    }
    if (this.all.length >= PACKAGES_LIMITS.lockPackagesMax) {
      this.complete = false;
      return;
    }
    this.seen.add(key);
    this.all.push({ name, version, registry: origin.registry });
  }

  result(): LockfileRead {
    assert(this.all.length <= PACKAGES_LIMITS.lockPackagesMax, 'A lockfile read is bounded');
    return { kind: 'read', direct: this.direct, all: this.all, complete: this.complete, entries: this.entries };
  }
}

/** The package a `node_modules/...` path in package-lock.json installs: its last `node_modules/` segment. */
function npmPathName(key: string): string | undefined {
  const at = key.lastIndexOf('node_modules/');
  return at === -1 ? undefined : packageNameOf(key.slice(at + 'node_modules/'.length));
}

function readNpm(text: string, context: LockContext): LockfileRead {
  const lock = toRecord(parseJson(text));
  if (lock === undefined) {
    return { kind: 'unreadable' };
  }
  const collector = new Collector();
  const packages = toRecord(lock['packages']);
  if (packages !== undefined) {
    // Versions 2 and 3: one flat map of install paths.
    const prefix = context.importer === '' ? '' : `${context.importer}/`;
    for (const [key, entry] of Object.entries(packages)) {
      const value = toRecord(entry);
      const name = npmPathName(key) ?? packageNameOf(value?.['name']);
      if (key === '' || value === undefined || value['link'] === true || (key.startsWith('node_modules/') === false && !key.includes('/node_modules/'))) {
        continue;
      }
      const version = typeof value['version'] === 'string' ? value['version'] : undefined;
      const resolved = typeof value['resolved'] === 'string' ? value['resolved'] : '';
      collector.add(name, version, { registry: NPM_REGISTRY.test(resolved) });
      // A direct package sits in the project's own node_modules, or the workspace root's when hoisted.
      if (name !== undefined && version !== undefined && context.specs.has(name)) {
        if (key === `${prefix}node_modules/${name}` || (!collector.direct.has(name) && key === `node_modules/${name}`)) {
          collector.direct.set(name, version);
        }
      }
    }
    return collector.result();
  }
  // Version 1: nested `dependencies`, walked without recursion and bounded.
  const pending: { readonly entries: Record<string, unknown>; readonly depth: number }[] = [];
  const top = toRecord(lock['dependencies']);
  if (top === undefined) {
    return { kind: 'unreadable' };
  }
  pending.push({ entries: top, depth: 0 });
  for (let index = 0; index < pending.length && index < PACKAGES_LIMITS.lockPackagesMax; index += 1) {
    const next = pending[index];
    assert(next !== undefined, 'The walk reads inside its queue');
    for (const [key, entry] of Object.entries(next.entries)) {
      const value = toRecord(entry);
      const name = packageNameOf(key);
      const version = typeof value?.['version'] === 'string' ? value['version'] : undefined;
      const resolved = typeof value?.['resolved'] === 'string' ? value['resolved'] : '';
      collector.add(name, version, { registry: NPM_REGISTRY.test(resolved) });
      if (next.depth === 0 && name !== undefined && version !== undefined && context.specs.has(name)) {
        collector.direct.set(name, version);
      }
      const nested = toRecord(value?.['dependencies']);
      if (nested !== undefined) {
        pending.push({ entries: nested, depth: next.depth + 1 });
      }
    }
  }
  return collector.result();
}

// `1.2.3(react@18.3.1)` → `1.2.3`: pnpm writes the peers a copy was installed with after the version.
const pnpmVersion = (text: string): string => text.split('(')[0] ?? text;

/**
 * How a lockfile writes a package that is not from a registry: a folder, a file, Git or an address. It has no version
 * to compare or to ask about, which is not a damaged entry.
 */
const ELSEWHERE = /^(?:file:|git\+|git:|github:|gitlab:|bitbucket:|https?:|\.{0,2}\/)|\.(?:tgz|tar\.gz)$/;

const isElsewhere = (version: string): boolean => parseVersion(version) === undefined && ELSEWHERE.test(version);

/** `/name@1.2.3`, `name@1.2.3(peer@1)`, or the older `/name/1.2.3`. */
function pnpmKey(key: string): { readonly name: string | undefined; readonly version: string | undefined } {
  const bare = key.startsWith('/') ? key.slice(1) : key;
  const at = bare.indexOf('@', 1);
  if (at !== -1) {
    return { name: packageNameOf(bare.slice(0, at)), version: pnpmVersion(bare.slice(at + 1)) };
  }
  const slash = bare.lastIndexOf('/');
  return slash === -1 ? { name: undefined, version: undefined } : { name: packageNameOf(bare.slice(0, slash)), version: pnpmVersion(bare.slice(slash + 1)) };
}

/**
 * The project's part of pnpm-lock.yaml. A project that pins pnpm 11 or 12 gets two YAML documents in one file: first
 * pnpm's own (`packageManagerDependencies`), then the project's packages, always last.
 */
function pnpmProjectLock(text: string): unknown {
  if (!text.startsWith('---')) {
    return parseYamlSafely(text);
  }
  try {
    const documents = parseAllDocuments(text, { uniqueKeys: false, prettyErrors: false });
    const last = Array.isArray(documents) ? documents.at(-1) : undefined;
    if (last === undefined || last.errors.length > 0) {
      return undefined;
    }
    const lock: unknown = last.toJS({ maxAliasCount: 0 });
    return lock;
  } catch {
    return undefined;
  }
}

function readPnpm(text: string, context: LockContext): LockfileRead {
  const lock = toRecord(pnpmProjectLock(text));
  if (lock === undefined) {
    return { kind: 'unreadable' };
  }
  const collector = new Collector();
  const packages = toRecord(lock['packages']) ?? {};
  for (const [key, entry] of Object.entries(packages)) {
    // `folder-lib@file:folder`, or in the older format `file:folder` with the name inside the entry.
    const { name, version } = key.startsWith('file:') ? { name: packageNameOf(toRecord(entry)?.['name']), version: key } : pnpmKey(key);
    if (name !== undefined && version !== undefined && isElsewhere(version)) {
      collector.addElsewhere(name, version);
      continue;
    }
    const resolution = toRecord(toRecord(entry)?.['resolution']);
    // The default registry is written as an integrity hash alone; a tarball address or a link is somewhere else.
    const registry = typeof resolution?.['integrity'] === 'string' && resolution['tarball'] === undefined && resolution['type'] === undefined;
    collector.add(name, version, { registry: registry });
  }
  // Version 6 and later list each project's direct packages under `importers`; version 5 at the top.
  const importer = toRecord(toRecord(lock['importers'])?.[context.importer === '' ? '.' : context.importer]) ?? lock;
  for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [key, entry] of Object.entries(toRecord(importer[section]) ?? {})) {
      const name = packageNameOf(key);
      const written = typeof entry === 'string' ? entry : toRecord(entry)?.['version'];
      // A package from elsewhere has no version here; its own package.json in node_modules says it.
      if (name !== undefined && typeof written === 'string' && !written.startsWith('link:') && !isElsewhere(written)) {
        collector.direct.set(name, pnpmVersion(written));
      }
    }
  }
  return collector.result();
}

/** The name of a Yarn entry key: `name@range`, `@scope/name@npm:range`. */
function yarnKeyName(key: string): string | undefined {
  const at = key.indexOf('@', 1);
  return at === -1 ? undefined : packageNameOf(key.slice(0, at));
}

function readYarnBerry(lock: Record<string, unknown>, context: LockContext): LockfileRead {
  const collector = new Collector();
  for (const [header, entry] of Object.entries(lock)) {
    if (header === '__metadata') {
      continue;
    }
    const value = toRecord(entry);
    const keys = header.split(',').map((key) => key.trim());
    const name = yarnKeyName(keys[0] ?? '');
    const version = typeof value?.['version'] === 'string' ? value['version'] : undefined;
    const resolution = typeof value?.['resolution'] === 'string' ? value['resolution'] : '';
    if (resolution.includes('@workspace:')) {
      continue;
    }
    collector.add(name, version, { registry: /@npm:/.test(resolution) });
    for (const key of keys) {
      const keyName = yarnKeyName(key);
      const spec = keyName === undefined ? undefined : context.specs.get(keyName);
      if (keyName !== undefined && version !== undefined && spec !== undefined && (key === `${keyName}@npm:${spec}` || key === `${keyName}@${spec}`)) {
        collector.direct.set(keyName, version);
      }
    }
  }
  return collector.result();
}

function unquote(text: string): string {
  const trimmed = text.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') ? trimmed.slice(1, -1) : trimmed;
}

function readYarnClassic(text: string, context: LockContext): LockfileRead {
  const collector = new Collector();
  const lines = text.split(/\r?\n/);
  let keys: readonly string[] = [];
  let version: string | undefined;
  let resolved = '';
  const flush = (): void => {
    if (keys.length === 0) {
      return;
    }
    const name = yarnKeyName(keys[0] ?? '');
    collector.add(name, version, { registry: YARN_REGISTRY.test(resolved) });
    for (const key of keys) {
      const keyName = yarnKeyName(key);
      const spec = keyName === undefined ? undefined : context.specs.get(keyName);
      if (keyName !== undefined && version !== undefined && spec !== undefined && key === `${keyName}@${spec}`) {
        collector.direct.set(keyName, version);
      }
    }
    keys = [];
    version = undefined;
    resolved = '';
  };
  for (const line of lines) {
    if (line.startsWith('#') || line.trim() === '') {
      continue;
    }
    if (!line.startsWith(' ') && line.endsWith(':')) {
      flush();
      keys = line.slice(0, -1).split(',').map(unquote).slice(0, 64);
    } else if (/^ {2}version /.test(line)) {
      version = unquote(line.slice('  version '.length));
    } else if (/^ {2}resolved /.test(line)) {
      resolved = unquote(line.slice('  resolved '.length));
    }
  }
  flush();
  return collector.result();
}

/** JSON with comments and trailing commas, as Bun writes bun.lock: both taken out outside strings, then parsed. */
export function parseJsonWithCommas(text: string): unknown {
  let out = '';
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index] ?? '';
    if (inString) {
      out += character;
      if (character === '\\') {
        out += text[index + 1] ?? '';
        index += 1;
      } else if (character === '"') {
        inString = false;
      }
    } else if (character === '"') {
      inString = true;
      out += character;
    } else if (character === '/' && text[index + 1] === '/') {
      const end = text.indexOf('\n', index);
      index = end === -1 ? text.length : end - 1;
    } else if (character === ',' && /^\s*[}\]]/.test(text.slice(index + 1, index + 200))) {
      // A trailing comma: dropped.
    } else {
      out += character;
    }
  }
  return parseJson(out);
}

function readBun(text: string, context: LockContext): LockfileRead {
  const lock = toRecord(parseJsonWithCommas(text));
  if (lock === undefined) {
    return { kind: 'unreadable' };
  }
  const collector = new Collector();
  // A workspace member's own version is under the member's name: `web/tiny-lib` beside the shared `tiny-lib`.
  const member = toRecord(toRecord(lock['workspaces'])?.[context.importer])?.['name'];
  for (const [key, entry] of Object.entries(toRecord(lock['packages']) ?? {})) {
    if (!Array.isArray(entry)) {
      collector.complete = false;
      continue;
    }
    const ident: unknown = entry[0];
    const registryField: unknown = entry[1];
    if (typeof ident !== 'string') {
      collector.complete = false;
      continue;
    }
    // After the name, not the last `@`: `lib@git+ssh://git@github.com/…` has a second one.
    const at = ident.indexOf('@', 1);
    const name = at > 0 ? packageNameOf(ident.slice(0, at)) : undefined;
    const version = at > 0 ? ident.slice(at + 1) : undefined;
    if (version !== undefined && /^(?:workspace|link):/.test(version)) {
      continue; // The project's own folders, which no install brings in.
    }
    if (name !== undefined && version !== undefined && isElsewhere(version)) {
      collector.addElsewhere(name, version);
      continue;
    }
    // The default registry is written as an empty address; a mirror or a private one in full.
    collector.add(name, version, { registry: registryField === '' });
    if (name === undefined || version === undefined) {
      continue;
    }
    collector.entries.set(key, version);
    // The top-level entry for a name is the one the project's own packages resolve to. The key is the name
    // package.json lists, which for an alias (`npm:other@1`) is not the package's own.
    const own = typeof member === 'string' && context.importer !== '' && key.startsWith(`${member}/`) ? key.slice(member.length + 1) : undefined;
    if (own !== undefined && context.specs.has(own)) {
      collector.direct.set(own, version);
    } else if (context.specs.has(key) && !collector.direct.has(key)) {
      collector.direct.set(key, version);
    }
  }
  return collector.result();
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseYamlSafely(text: string): unknown {
  try {
    // Aliases are refused outright and the document is bounded by the caller: a lockfile never needs either.
    return parseYaml(text, { maxAliasCount: 0, uniqueKeys: false, prettyErrors: false });
  } catch {
    return undefined;
  }
}

/** Reads one lockfile's text for the project described by `context`. */
export function readLockfile(name: LockfileName, text: string, context: LockContext): LockfileRead {
  if (text.length > PACKAGES_LIMITS.lockfileBytesMax) {
    return { kind: 'unreadable' };
  }
  switch (name) {
    case 'package-lock.json':
    case 'npm-shrinkwrap.json':
      return readNpm(text, context);
    case 'pnpm-lock.yaml':
      return readPnpm(text, context);
    case 'yarn.lock': {
      if (text.includes('__metadata:')) {
        const lock = toRecord(parseYamlSafely(text));
        return lock === undefined ? { kind: 'unreadable' } : readYarnBerry(lock, context);
      }
      return readYarnClassic(text, context);
    }
    case 'bun.lock':
      return readBun(text, context);
    case 'bun.lockb':
      return { kind: 'binary' };
    default: {
      const exhaustive: never = name;
      return exhaustive;
    }
  }
}
