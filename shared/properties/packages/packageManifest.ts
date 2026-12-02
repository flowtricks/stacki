// package.json, read as data with bounds: the project's own (what it asks for) and an installed package's (what it
// is, what it needs). Every field is checked; anything unexpected is dropped, never trusted, and a manifest that
// is not an object is an error the caller reports ("Can't read package.json").
import { err, ok, type Result } from '../../core/result';
import { toRecord } from '../../core/record';
import { packageNameOf } from './packageNames';
import { PACKAGES_LIMITS } from './packagesLimits';

export interface ProjectManifest {
  readonly name: string | undefined;
  /** name → what package.json asks for, in file order. */
  readonly dependencies: ReadonlyMap<string, string>;
  readonly devDependencies: ReadonlyMap<string, string>;
  /** The `packageManager` field as written (`npm@10.9.9`). */
  readonly packageManager: string | undefined;
  /** `engines.node` as written. */
  readonly nodeRange: string | undefined;
  /** A workspace root lists its members. */
  readonly workspaces: boolean;
  /** Script names → their command lines, for "used by your scripts". */
  readonly scripts: ReadonlyMap<string, string>;
}

export interface InstalledManifest {
  readonly name: string | undefined;
  readonly version: string | undefined;
  readonly description: string | undefined;
  readonly license: string | undefined;
  readonly peerDependencies: ReadonlyMap<string, string>;
  /** Peers the package marks optional: missing ones are no warning. */
  readonly optionalPeers: ReadonlySet<string>;
  readonly nodeRange: string | undefined;
  /** Command names the package puts on the project's path (`astro`, `prettier`). */
  readonly bins: readonly string[];
  /** Keywords as published: `astro-integration` marks an Astro integration. */
  readonly keywords: readonly string[];
  /** The package runs a script when it is installed (preinstall, install or postinstall). */
  readonly installScripts: boolean;
}

export type ManifestError = 'not-json' | 'not-object' | 'too-large';

const KEYWORDS_MAX = 32;
const SCRIPTS_MAX = 200;
const SCRIPT_CHARS_MAX = 4000;

function shortText(input: unknown, max: number): string | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  const value = input.trim().replace(/\s+/g, ' ');
  if (value.length === 0) {
    return undefined;
  }
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/** A name → version-spec record, keeping only valid names and bounded specs. */
export function specsOf(input: unknown): ReadonlyMap<string, string> {
  const source = toRecord(input);
  const specs = new Map<string, string>();
  if (source === undefined) {
    return specs;
  }
  for (const [key, value] of Object.entries(source)) {
    if (specs.size >= PACKAGES_LIMITS.directPackagesMax) {
      break;
    }
    const name = packageNameOf(key);
    if (name !== undefined && typeof value === 'string' && value.length <= PACKAGES_LIMITS.specCharsMax) {
      specs.set(name, value);
    }
  }
  return specs;
}

function parseObject(text: string): Result<Record<string, unknown>, ManifestError> {
  if (text.length > PACKAGES_LIMITS.manifestBytesMax) {
    return err('too-large');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return err('not-json');
  }
  const record = toRecord(parsed);
  return record === undefined ? err('not-object') : ok(record);
}

export function parseProjectManifest(text: string): Result<ProjectManifest, ManifestError> {
  const parsed = parseObject(text);
  if (!parsed.ok) {
    return parsed;
  }
  const value = parsed.value;
  const scripts = new Map<string, string>();
  for (const [name, command] of Object.entries(toRecord(value['scripts']) ?? {})) {
    if (scripts.size < SCRIPTS_MAX && typeof command === 'string' && name.length <= 200 && command.length <= SCRIPT_CHARS_MAX) {
      scripts.set(name, command);
    }
  }
  return ok({
    name: shortText(value['name'], PACKAGES_LIMITS.nameCharsMax),
    dependencies: specsOf(value['dependencies']),
    devDependencies: specsOf(value['devDependencies']),
    packageManager: shortText(value['packageManager'], PACKAGES_LIMITS.specCharsMax),
    nodeRange: shortText(toRecord(value['engines'])?.['node'], PACKAGES_LIMITS.specCharsMax),
    workspaces: value['workspaces'] !== undefined,
    scripts,
  });
}

function stringList(input: unknown, max: number): readonly string[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const values: string[] = [];
  for (const item of input.slice(0, max)) {
    const value = shortText(item, 80);
    if (value !== undefined) {
      values.push(value);
    }
  }
  return values;
}

function licenseOf(input: unknown): string | undefined {
  const direct = shortText(input, 80);
  if (direct !== undefined) {
    return direct;
  }
  // The old form, `{ "type": "MIT" }`.
  return shortText(toRecord(input)?.['type'], 80);
}

function binsOf(name: string | undefined, input: unknown): readonly string[] {
  if (typeof input === 'string') {
    const own = name?.split('/').at(-1);
    return own === undefined ? [] : [own];
  }
  return Object.keys(toRecord(input) ?? {})
    .filter((bin) => /^[A-Za-z0-9._-]{1,64}$/.test(bin))
    .slice(0, 16);
}

export function parseInstalledManifest(text: string): Result<InstalledManifest, ManifestError> {
  const parsed = parseObject(text);
  if (!parsed.ok) {
    return parsed;
  }
  const value = parsed.value;
  const name = packageNameOf(value['name']);
  const scripts = toRecord(value['scripts']) ?? {};
  const optionalPeers = new Set<string>();
  for (const [peer, meta] of Object.entries(toRecord(value['peerDependenciesMeta']) ?? {})) {
    if (toRecord(meta)?.['optional'] === true && optionalPeers.size < PACKAGES_LIMITS.directPackagesMax) {
      optionalPeers.add(peer);
    }
  }
  return ok({
    name,
    version: shortText(value['version'], PACKAGES_LIMITS.specCharsMax),
    description: shortText(value['description'], PACKAGES_LIMITS.descriptionCharsMax),
    license: licenseOf(value['license']),
    peerDependencies: specsOf(value['peerDependencies']),
    optionalPeers,
    nodeRange: shortText(toRecord(value['engines'])?.['node'], PACKAGES_LIMITS.specCharsMax),
    bins: binsOf(name, value['bin']),
    keywords: stringList(value['keywords'], KEYWORDS_MAX),
    installScripts: ['preinstall', 'install', 'postinstall'].some((hook) => typeof scripts[hook] === 'string'),
  });
}
