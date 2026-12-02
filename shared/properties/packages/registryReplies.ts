// What the public npm registry and its services send back, parsed with bounds before anything uses it: a package's
// newest manifest (`/<name>/latest`), a search page (`/-/v1/search`), last week's downloads, and the advisory
// service's warnings for a list of installed versions. Text from these replies is shown as plain text only. A
// reply that is not the expected shape is an error (the screen says the registry could not be read); a field
// that is missing or odd is left out.
import { toArray, toRecord } from '../../core/record';
import { ADVISORY_SEVERITIES, type AdvisorySeverity, type SearchHit } from './packagesContract';
import { packageNameOf } from './packageNames';
import { PACKAGES_LIMITS } from './packagesLimits';
import { parseVersion } from './semver';

export interface LatestManifest {
  readonly name: string;
  readonly version: string;
  readonly description: string | undefined;
  readonly license: string | undefined;
  readonly unpackedBytes: number | undefined;
  readonly maintainers: readonly string[];
  readonly maintainersCount: number;
  readonly installScripts: boolean;
  readonly deprecated: boolean;
  readonly integration: boolean;
  readonly nodeRange: string | undefined;
  readonly peers: readonly { readonly name: string; readonly range: string }[];
}

export interface RegistryAdvisory {
  readonly id: number;
  readonly title: string;
  readonly severity: AdvisorySeverity;
  readonly range: string;
}

function plain(input: unknown, max: number): string | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  // Control characters never reach the screen; whitespace runs become one space.
  const value = input
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (value.length === 0) {
    return undefined;
  }
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function wholeCount(input: unknown): number | undefined {
  return typeof input === 'number' && Number.isSafeInteger(input) && input >= 0 ? input : undefined;
}

function licenseOf(input: unknown): string | undefined {
  return plain(input, 80) ?? plain(toRecord(input)?.['type'], 80);
}

function keywordsOf(input: unknown): readonly string[] {
  return (toArray(input) ?? []).slice(0, 64).flatMap((keyword) => (typeof keyword === 'string' ? [keyword.toLowerCase()] : []));
}

function personName(input: unknown): string | undefined {
  const person = toRecord(input);
  return plain(person?.['username'] ?? person?.['name'], 80) ?? plain(input, 80);
}

/** Parses `/<name>/latest`. Throws when the reply is not a manifest for `name`. */
export function parseLatestManifest(input: unknown, name: string): LatestManifest {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error('A manifest is an object');
  }
  const version = typeof value['version'] === 'string' ? value['version'] : '';
  if (value['name'] !== name || parseVersion(version) === undefined || version.length > PACKAGES_LIMITS.specCharsMax) {
    throw new Error('A manifest names the package and a version');
  }
  const maintainers = (toArray(value['maintainers']) ?? []).flatMap((person) => {
    const named = personName(person);
    return named === undefined ? [] : [named];
  });
  const scripts = toRecord(value['scripts']) ?? {};
  const peers: { name: string; range: string }[] = [];
  for (const [peer, range] of Object.entries(toRecord(value['peerDependencies']) ?? {})) {
    const peerName = packageNameOf(peer);
    if (
      peerName !== undefined &&
      typeof range === 'string' &&
      range.length <= PACKAGES_LIMITS.specCharsMax &&
      peers.length < PACKAGES_LIMITS.directPackagesMax
    ) {
      peers.push({ name: peerName, range });
    }
  }
  return {
    name,
    version,
    description: plain(value['description'], PACKAGES_LIMITS.descriptionCharsMax),
    license: licenseOf(value['license']),
    unpackedBytes: wholeCount(toRecord(value['dist'])?.['unpackedSize']),
    maintainers: maintainers.slice(0, PACKAGES_LIMITS.maintainersMax),
    maintainersCount: maintainers.length,
    // `npm` also runs `node-gyp rebuild` for a package with binding.gyp and no install script; the registry marks it.
    installScripts: ['preinstall', 'install', 'postinstall'].some((hook) => typeof scripts[hook] === 'string') || value['gypfile'] === true,
    deprecated: typeof value['deprecated'] === 'string' && value['deprecated'].length > 0,
    integration: keywordsOf(value['keywords']).includes('astro-integration'),
    nodeRange: plain(toRecord(value['engines'])?.['node'], PACKAGES_LIMITS.specCharsMax),
    peers,
  };
}

/** Parses a `/-/v1/search` page into hits, best first, bounded. Throws when the reply is not a search page. */
export function parseSearchPage(input: unknown): readonly SearchHit[] {
  const objects = toArray(toRecord(input)?.['objects']);
  if (objects === undefined) {
    throw new Error('A search page lists objects');
  }
  const hits: SearchHit[] = [];
  for (const object of objects.slice(0, PACKAGES_LIMITS.searchResultsMax)) {
    const entry = toRecord(object);
    const item = toRecord(entry?.['package']);
    const name = packageNameOf(item?.['name']);
    const version = typeof item?.['version'] === 'string' ? item['version'] : '';
    if (name === undefined || parseVersion(version) === undefined || version.length > PACKAGES_LIMITS.specCharsMax) {
      continue;
    }
    const date = plain(item?.['date'], 40);
    hits.push({
      name,
      version,
      description: plain(item?.['description'], PACKAGES_LIMITS.descriptionCharsMax),
      published: date !== undefined && !Number.isNaN(Date.parse(date)) ? date : undefined,
      publisher: personName(item?.['publisher']),
      maintainers: Math.min((toArray(item?.['maintainers']) ?? []).length, 10_000),
      downloadsWeekly: wholeCount(toRecord(entry?.['downloads'])?.['weekly']),
      license: licenseOf(item?.['license']),
      integration: keywordsOf(item?.['keywords']).includes('astro-integration'),
    });
  }
  return hits;
}

/**
 * Parses the first publish date out of a package's full document (`/<name>`): `time.created`, an ISO 8601 date no
 * later than `now`. Throws when the reply is not the document for `name`; undefined when it has no usable date.
 */
export function parsePackumentCreated(input: unknown, name: string, now: number): string | undefined {
  const value = toRecord(input);
  if (value === undefined || value['name'] !== name) {
    throw new Error('A package document names the package');
  }
  const created = plain(toRecord(value['time'])?.['created'], 40);
  if (created === undefined) {
    return undefined;
  }
  const at = Date.parse(created);
  if (Number.isNaN(at) || at > now) {
    return undefined;
  }
  return new Date(at).toISOString();
}

/** Parses `api.npmjs.org/downloads/point/last-week/<name>`; undefined when the reply has no count. */
export function parseWeeklyDownloads(input: unknown): number | undefined {
  return wholeCount(toRecord(input)?.['downloads']);
}

/**
 * Parses the advisory service's bulk reply: package name → its warnings. Entries for names that were not asked
 * about are dropped. Throws when the reply is not an object.
 */
export function parseAdvisories(input: unknown, asked: ReadonlySet<string>): ReadonlyMap<string, readonly RegistryAdvisory[]> {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error('Advisories come as an object');
  }
  const found = new Map<string, RegistryAdvisory[]>();
  let total = 0;
  for (const [name, entries] of Object.entries(value)) {
    if (!asked.has(name)) {
      continue;
    }
    for (const entry of toArray(entries) ?? []) {
      const advisory = toRecord(entry);
      const id = wholeCount(advisory?.['id']);
      const title = plain(advisory?.['title'], 200);
      const severity = ADVISORY_SEVERITIES.find((each) => each === advisory?.['severity']);
      const range = plain(advisory?.['vulnerable_versions'], PACKAGES_LIMITS.specCharsMax);
      if (id === undefined || title === undefined || severity === undefined || range === undefined || total >= PACKAGES_LIMITS.advisoriesMax) {
        continue;
      }
      total += 1;
      found.set(name, [...(found.get(name) ?? []), { id, title, severity, range }]);
    }
  }
  return found;
}
