// Parsers for what the host sends the Packages screen: every reply is checked here before the screen uses it, with
// the bounds the host keeps, so a broken or hostile reply fails loudly at the door. Registry text (descriptions,
// advisory titles) arrives as plain text and is only ever shown as text.
import { boolean, count, digest, list, optional, record, text } from '../../core/boundary';
import { assert } from '../../core/assert';
import { err, ok } from '../../core/result';
import { PACKAGE_MANAGERS } from '../packageManager';
import { parseChangePreview } from '../siteSettings/changePreview';
import { projectFile } from '../fonts/fontsContract';
import type { LeftSetting } from './leftSetting';
import { exactVersion, PACKAGE_SOURCES, packageName } from './packageNames';
import {
  ADVISORY_SEVERITIES,
  CHANGE_BLOCKS,
  CONSENT_STATES,
  GLOSSARY_IDS,
  JOB_KINDS,
  JOB_PHASES,
  LOCK_READS,
  PACKAGE_FILES_STATES,
  PACKAGE_USES,
  PART_KINDS,
  PACKAGES_ERROR_CODES,
  parsePackageChange,
  parsePackageSection,
  parseUndoToken,
  type Advisory,
  type FailedBuild,
  type JobOutcome,
  type JobStatus,
  type LatestState,
  type PackageDetails,
  type PackageFlag,
  type PackageJob,
  type PackagePart,
  type PackageRow,
  type PackagesPlan,
  type PackagesResult,
  type PackagesState,
  type PackageWarning,
  type PlanNotice,
  type SearchHit,
  type UseFile,
  type UseSpot,
} from './packagesContract';
import { PACKAGES_LIMITS } from './packagesLimits';

function oneOf<const T extends readonly string[]>(values: T, input: unknown): T[number] {
  const found = values.find((value) => value === input);
  if (found === undefined) {
    throw new Error('Unexpected value');
  }
  return found;
}

function bounded<T>(input: unknown, max: number, parse: (input: unknown) => T): readonly T[] {
  const values = list(parse)(input);
  if (values.length > max) {
    throw new Error('A list is too long');
  }
  return values;
}

function shortText(max: number): (input: unknown) => string {
  return (input) => {
    const value = text(input);
    if (value.length > max) {
      throw new Error('A text is too long');
    }
    return value;
  };
}

const spec = shortText(PACKAGES_LIMITS.specCharsMax);
const description = shortText(PACKAGES_LIMITS.descriptionCharsMax);
const label = shortText(200);

/** A version as a lockfile or a package writes it: short text, never parsed into a command. */
const versionText = spec;

function timestamp(input: unknown): number {
  const value = count(input);
  assert(value >= 0, 'A time is not before 1970');
  return value;
}

function parseWarning(input: unknown): PackageWarning {
  const value = record(input);
  const kind = oneOf(['not-installed', 'mismatch', 'peer-missing', 'peer-mismatch', 'node'] as const, value['kind']);
  switch (kind) {
    case 'not-installed':
      return { kind };
    case 'mismatch':
      return { kind, installed: versionText(value['installed']) };
    case 'peer-missing':
      return { kind, peer: packageName(value['peer']), range: spec(value['range']) };
    case 'peer-mismatch':
      return { kind, peer: packageName(value['peer']), range: spec(value['range']), installed: versionText(value['installed']) };
    case 'node':
      return { kind, range: spec(value['range']) };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function parseLatest(input: unknown): LatestState {
  const value = record(input);
  const kind = oneOf(['not-checked', 'private', 'failed', 'checked'] as const, value['kind']);
  if (kind !== 'checked') {
    return { kind };
  }
  return {
    kind,
    version: versionText(value['version']),
    update: oneOf(['none', 'small', 'major', 'unknown'] as const, value['update']),
    deprecated: boolean(value['deprecated']),
  };
}

/** A 1-based line or column, inside a source file's bounds. */
function position(input: unknown): number {
  const value = count(input);
  if (value < 1 || value > PACKAGES_LIMITS.spotPositionMax) {
    throw new Error('A line or column is 1-based and inside a source file');
  }
  return value;
}

function parseSpot(input: unknown): UseSpot {
  const value = record(input);
  return { line: position(value['line']), column: position(value['column']) };
}

/** A file a package or part is used in, with its places in reading order. */
export function parseUseFile(input: unknown): UseFile {
  const value = record(input);
  const spots = bounded(value['spots'], PACKAGES_LIMITS.spotsPerFileMax, parseSpot);
  for (let index = 1; index < spots.length; index += 1) {
    const before = spots[index - 1];
    const after = spots[index];
    assert(before !== undefined, 'parseUseFile: the previous index names a place');
    assert(after !== undefined, 'parseUseFile: the index names a place');
    if (after.line < before.line || (after.line === before.line && after.column <= before.column)) {
      throw new Error('A file names its places once each, in reading order');
    }
  }
  return { path: projectFile(value['path']), spots };
}

function parseUseFiles(input: unknown, max: number): readonly UseFile[] {
  const files = bounded(input, max, parseUseFile);
  if (new Set(files.map((file) => file.path)).size !== files.length) {
    throw new Error('A file is listed once');
  }
  return files;
}

function parsePart(input: unknown): PackagePart {
  const value = record(input);
  const name = text(value['name']);
  if (name.length === 0 || name.length > PACKAGES_LIMITS.partCharsMax || /[\s'"`]/.test(name)) {
    throw new Error('A part is a short name without spaces or quotes');
  }
  return {
    name,
    kind: oneOf(PART_KINDS, value['kind']),
    files: parseUseFiles(value['files'], PACKAGES_LIMITS.partFilesMax),
    filesMore: count(value['filesMore']),
    missing: boolean(value['missing']),
  };
}

function parseRow(input: unknown): PackageRow {
  const value = record(input);
  return {
    name: packageName(value['name']),
    section: parsePackageSection(value['section']),
    wanted: spec(value['wanted']),
    installed: optional(versionText)(value['installed']),
    source: oneOf(PACKAGE_SOURCES, value['source']),
    group: oneOf(['site', 'build', 'unknown'] as const, value['group']),
    glossary: value['glossary'] === undefined ? undefined : oneOf(GLOSSARY_IDS, value['glossary']),
    description: optional(description)(value['description']),
    uses: bounded(value['uses'], PACKAGE_USES.length, (use) => oneOf(PACKAGE_USES, use)),
    useFiles: parseUseFiles(value['useFiles'], PACKAGES_LIMITS.useFilesMax),
    useFilesMore: count(value['useFilesMore']),
    parts: bounded(value['parts'], PACKAGES_LIMITS.partsMax, parsePart),
    warnings: bounded(value['warnings'], PACKAGES_LIMITS.warningsMax, parseWarning),
    latest: parseLatest(value['latest']),
    integration: boolean(value['integration']),
  };
}

function parseAdvisory(input: unknown): Advisory {
  const value = record(input);
  return {
    id: count(value['id']),
    package: packageName(value['package']),
    version: versionText(value['version']),
    title: label(value['title']),
    severity: oneOf(ADVISORY_SEVERITIES, value['severity']),
    range: spec(value['range']),
    direct: boolean(value['direct']),
    fixKnown: optional(boolean)(value['fixKnown']),
  };
}

function managers(input: unknown): readonly (typeof PACKAGE_MANAGERS)[number][] {
  return bounded(input, PACKAGE_MANAGERS.length, (each) => oneOf(PACKAGE_MANAGERS, each));
}

export function parsePackagesState(input: unknown): PackagesState {
  const value = record(input);
  const manager = record(value['manager']);
  const node = record(value['node']);
  const astro = record(value['astro']);
  const online = record(value['online']);
  return {
    revision: digest(value['revision']),
    manifest: oneOf(['read', 'missing', 'unreadable'] as const, value['manifest']),
    manager: {
      manager: oneOf(PACKAGE_MANAGERS, manager['manager']),
      source: oneOf(['field', 'lockfile', 'none'] as const, manager['source']),
      lockfile: optional(shortText(500))(manager['lockfile']),
      lockRead: oneOf(LOCK_READS, manager['lockRead']),
      conflicts: managers(manager['conflicts']),
      workspace: boolean(manager['workspace']),
      installed: boolean(manager['installed']),
      toolVersion: optional(versionText)(manager['toolVersion']),
    },
    node: { installed: optional(versionText)(node['installed']), astroNeeds: optional(spec)(node['astroNeeds']) },
    astro: { installed: optional(versionText)(astro['installed']), wanted: optional(spec)(astro['wanted']), latest: optional(versionText)(astro['latest']) },
    packages: bounded(value['packages'], PACKAGES_LIMITS.directPackagesMax, parseRow),
    packagesMore: count(value['packagesMore']),
    block: value['block'] === undefined ? undefined : oneOf(CHANGE_BLOCKS, value['block']),
    packageFiles: oneOf(PACKAGE_FILES_STATES, value['packageFiles']),
    online: {
      updates: oneOf(CONSENT_STATES, online['updates']),
      security: oneOf(CONSENT_STATES, online['security']),
      updatesCheckedAt: optional(timestamp)(online['updatesCheckedAt']),
      updatesFailed: boolean(online['updatesFailed']),
      securityCheckedAt: optional(timestamp)(online['securityCheckedAt']),
      securityFailed: boolean(online['securityFailed']),
      advisories: bounded(online['advisories'], PACKAGES_LIMITS.advisoriesMax, parseAdvisory),
      advisoriesMore: count(online['advisoriesMore']),
      securitySkipped: count(online['securitySkipped']),
    },
    usesComplete: boolean(value['usesComplete']),
    cloudflare: optional(parseCloudflare)(value['cloudflare']),
    canRun: boolean(value['canRun']),
  };
}

function parseHit(input: unknown): SearchHit {
  const value = record(input);
  return {
    name: packageName(value['name']),
    version: versionText(value['version']),
    description: optional(description)(value['description']),
    published: optional(label)(value['published']),
    publisher: optional(label)(value['publisher']),
    maintainers: count(value['maintainers']),
    downloadsWeekly: optional(count)(value['downloadsWeekly']),
    license: optional(label)(value['license']),
    integration: boolean(value['integration']),
  };
}

export function parseSearchHits(input: unknown): readonly SearchHit[] {
  return bounded(input, PACKAGES_LIMITS.searchResultsMax, parseHit);
}

export function parsePackageFlags(input: unknown): readonly PackageFlag[] {
  return bounded(input, PACKAGES_LIMITS.searchResultsMax, (entry) => {
    const value = record(entry);
    return { name: packageName(value['name']), deprecated: boolean(value['deprecated']) };
  });
}

export function parsePackageDetails(input: unknown): PackageDetails {
  const value = record(input);
  return {
    name: packageName(value['name']),
    version: exactVersion(value['version']),
    description: optional(description)(value['description']),
    license: optional(label)(value['license']),
    unpackedBytes: optional(count)(value['unpackedBytes']),
    maintainers: bounded(value['maintainers'], PACKAGES_LIMITS.maintainersMax, label),
    maintainersCount: count(value['maintainersCount']),
    published: optional(label)(value['published']),
    firstPublished: optional(label)(value['firstPublished']),
    downloadsWeekly: optional(count)(value['downloadsWeekly']),
    installScripts: boolean(value['installScripts']),
    deprecated: boolean(value['deprecated']),
    integration: boolean(value['integration']),
    nodeRange: optional(spec)(value['nodeRange']),
    peers: bounded(value['peers'], PACKAGES_LIMITS.directPackagesMax, (peer) => {
      const entry = record(peer);
      return { name: packageName(entry['name']), range: spec(entry['range']) };
    }),
    homepage: optional(webAddress)(value['homepage']),
    repository: optional(webAddress)(value['repository']),
    readme: optional(shortText(PACKAGES_LIMITS.readmeCharsMax))(value['readme']),
  };
}

/** An `https:` address the details window may open; anything else is refused at the boundary. */
function webAddress(input: unknown): string {
  const value = shortText(PACKAGES_LIMITS.linkCharsMax)(input);
  if (!value.startsWith('https://')) {
    throw new Error('A package link is an https address');
  }
  return value;
}

function parsePlanNotice(input: unknown): PlanNotice {
  const value = record(input);
  const kind = oneOf(['untested-version', 'cloudflare-config', 'cloudflare-config-failed'] as const, value['kind']);
  switch (kind) {
    case 'untested-version':
      return {
        kind,
        name: packageName(value['name']),
        version: exactVersion(value['version']),
        tested: shortText(PACKAGES_LIMITS.specCharsMax)(value['tested']),
      };
    case 'cloudflare-config':
      // As many as the person's own file has settings for.
      return { kind, source: projectFile(value['source']), left: list(parseLeftSetting)(value['left']) };
    case 'cloudflare-config-failed':
      return { kind, source: projectFile(value['source']), reason: oneOf(['unreadable', 'failed'] as const, value['reason']) };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function parseLeftSetting(input: unknown): LeftSetting {
  const value = record(input);
  const reason = record(value['reason']);
  const kind = oneOf(['secret', 'tool'] as const, reason['kind']);
  return { path: text(value['path']), reason: kind === 'secret' ? { kind } : { kind, text: text(reason['text']) } };
}

function parseCloudflare(input: unknown): NonNullable<PackagesState['cloudflare']> {
  const value = record(input);
  return { wranglerFile: projectFile(value['wranglerFile']), cfVersion: exactVersion(value['cfVersion']) };
}

export function parsePackagesPlan(input: unknown): PackagesPlan {
  const value = record(input);
  return {
    digest: digest(value['digest']),
    change: parsePackageChange(value['change']),
    targets: bounded(value['targets'], PACKAGES_LIMITS.updateNamesMax, shortText(PACKAGES_LIMITS.nameCharsMax + PACKAGES_LIMITS.specCharsMax + 1)),
    command: shortText(4000)(value['command']),
    files: bounded(value['files'], 4, (file) => parseChangePreview(file, projectFile)),
    major: boolean(value['major']),
    integration: oneOf(['none', 'added', 'code'] as const, value['integration']),
    snippet: optional(shortText(2000))(value['snippet']),
    notices: bounded(value['notices'], PACKAGES_LIMITS.updateNamesMax, parsePlanNotice),
    savePoint: oneOf(['will-save', 'clean', 'no-history'] as const, value['savePoint']),
    uses: bounded(value['uses'], PACKAGE_USES.length, (use) => oneOf(PACKAGE_USES, use)),
    useFiles: bounded(value['useFiles'], PACKAGES_LIMITS.useFilesMax, projectFile),
  };
}

const FAILURES = ['install-failed', 'build-failed', 'config-failed', 'cancelled', 'timeout', 'save-failed'] as const;

function parseOutcome(input: unknown): JobOutcome {
  const value = record(input);
  const kind = oneOf(['kept', 'restored', 'broken-before', 'recovery', 'reverted'] as const, value['kind']);
  switch (kind) {
    case 'kept':
      return { kind, undo: optional(parseUndoToken)(value['undo']), build: oneOf(['passed', 'failed'] as const, value['build']) };
    case 'restored': {
      const untested = optional(record)(value['untested']);
      return {
        kind,
        reason: oneOf(FAILURES, value['reason']),
        buildBefore: oneOf(['passed', 'failed', 'not-checked'] as const, value['buildBefore']),
        ...(untested === undefined ? {} : { untested: { name: packageName(untested['name']), version: exactVersion(untested['version']) } }),
      };
    }
    case 'broken-before':
      return { kind, offer: parseUndoToken(value['offer']), error: oneOf(['same', 'different'] as const, value['error']) };
    case 'recovery':
      return { kind, reason: oneOf(FAILURES, value['reason']), files: bounded(value['files'], 16, shortText(500)) };
    case 'reverted':
      return { kind };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** How many packages one run changes: at least one, at most one "Update all". */
function jobCount(input: unknown): number {
  const value = count(input);
  if (value < 1 || value > PACKAGES_LIMITS.updateNamesMax) {
    throw new Error('A run changes 1 to updateNamesMax packages');
  }
  return value;
}

function parseJob(input: unknown): PackageJob {
  const value = record(input);
  const base = {
    id: shortText(64)(value['id']),
    kind: oneOf(JOB_KINDS, value['kind']),
    name: packageName(value['name']),
    count: jobCount(value['count']),
    startedAt: timestamp(value['startedAt']),
  };
  const state = oneOf(['running', 'finished'] as const, value['state']);
  if (state === 'running') {
    return { ...base, state, phase: oneOf(JOB_PHASES, value['phase']) };
  }
  return { ...base, state, outcome: parseOutcome(value['outcome']) };
}

const FAILED_SITES = ['changed', 'unchanged'] as const;

function parseFailedBuild(input: unknown): FailedBuild {
  const value = record(input);
  const text = shortText(PACKAGES_LIMITS.logReplyCharsMax);
  return { site: oneOf(FAILED_SITES, value['site']), error: text(value['error']), output: text(value['output']) };
}

export function parseJobStatus(input: unknown): JobStatus {
  const value = record(input);
  return {
    job: value['job'] === undefined ? undefined : parseJob(value['job']),
    log: shortText(PACKAGES_LIMITS.logReplyCharsMax)(value['log']),
    failedBuilds: bounded(value['failedBuilds'], FAILED_SITES.length, parseFailedBuild),
  };
}

export function parseJobStarted(input: unknown): { readonly id: string } {
  return { id: shortText(64)(record(input)['id']) };
}

/** A host reply: the value, parsed, or one of the known errors. */
export function parsePackagesResult<T>(input: unknown, parse: (value: unknown) => T): PackagesResult<T> {
  const value = record(input);
  if (value['ok'] === true) {
    return ok(parse(value['value']));
  }
  if (value['ok'] === false) {
    return err({ code: oneOf(PACKAGES_ERROR_CODES, record(value['error'])['code']) });
  }
  throw new Error('A reply is ok or not');
}
