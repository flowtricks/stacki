// Version numbers and version ranges as npm writes them, read without a dependency (AGENTS.md §17): enough to say
// whether an installed version meets what a package asks for ("node": ">=22.12.0", peer "^7"), whether a newer one
// is a small or a major step, and to sort versions. Anything this reader does not understand ("latest",
// "workspace:*", a Git link) is `undefined`, never a guess: the screen then says "Unknown" rather than "OK".
import { assert } from '../../core/assert';
import { PACKAGES_LIMITS } from './packagesLimits';

export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** Dot-separated identifiers after `-`; empty for a release. */
  readonly prerelease: readonly (string | number)[];
}

type Operator = '<' | '<=' | '>' | '>=' | '=';

interface Comparator {
  readonly operator: Operator;
  readonly version: Version;
}

/** Sets joined by `||`; inside one set every comparator must hold. An empty set matches every release. */
export type VersionRange = readonly (readonly Comparator[])[];

export const SEMVER_LIMITS = {
  /** `||` alternatives in one range. */
  setsMax: 16,
  /** Comparators in one alternative. */
  comparatorsMax: 16,
  /** A number part: npm refuses anything past Number.MAX_SAFE_INTEGER. */
  partDigitsMax: 15,
} as const satisfies Record<string, number>;

const NUMBER = /^(?:0|[1-9]\d*)$/;
const IDENTIFIER = /^[0-9A-Za-z-]+$/;

function numberPart(text: string): number | undefined {
  if (!NUMBER.test(text) || text.length > SEMVER_LIMITS.partDigitsMax) {
    return undefined;
  }
  return Number.parseInt(text, 10);
}

/** A full version, `1.2.3` or `1.2.3-beta.1`, with an optional `v` or `=` and build metadata ignored. */
export function parseVersion(input: string): Version | undefined {
  if (input.length === 0 || input.length > PACKAGES_LIMITS.specCharsMax) {
    return undefined;
  }
  const trimmed = input.trim().replace(/^[=v]+/, '');
  const withoutBuild = trimmed.split('+')[0] ?? '';
  const dash = withoutBuild.indexOf('-');
  const core = dash === -1 ? withoutBuild : withoutBuild.slice(0, dash);
  const pre = dash === -1 ? '' : withoutBuild.slice(dash + 1);
  const parts = core.split('.');
  if (parts.length !== 3) {
    return undefined;
  }
  const [major, minor, patch] = parts.map(numberPart);
  if (major === undefined || minor === undefined || patch === undefined) {
    return undefined;
  }
  if (dash !== -1 && pre.length === 0) {
    return undefined;
  }
  const prerelease: (string | number)[] = [];
  for (const identifier of pre.length === 0 ? [] : pre.split('.')) {
    if (!IDENTIFIER.test(identifier)) {
      return undefined;
    }
    const asNumber = /^\d+$/.test(identifier) ? numberPart(identifier) : undefined;
    prerelease.push(asNumber ?? identifier);
  }
  return { major, minor, patch, prerelease };
}

export function formatVersion(version: Version): string {
  const core = `${version.major}.${version.minor}.${version.patch}`;
  return version.prerelease.length === 0 ? core : `${core}-${version.prerelease.join('.')}`;
}

function compareIdentifiers(left: string | number, right: string | number): number {
  if (typeof left === 'number' && typeof right === 'number') {
    return Math.sign(left - right);
  }
  if (typeof left === 'number') {
    return -1;
  }
  if (typeof right === 'number') {
    return 1;
  }
  return left < right ? -1 : left > right ? 1 : 0;
}

/** -1, 0 or 1, by semver's order: a prerelease comes before its release. */
export function compareVersions(left: Version, right: Version): number {
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (left[key] !== right[key]) {
      return Math.sign(left[key] - right[key]);
    }
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    return Math.sign(right.prerelease.length - left.prerelease.length);
  }
  const shared = Math.min(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < shared; index += 1) {
    const order = compareIdentifiers(left.prerelease[index] ?? 0, right.prerelease[index] ?? 0);
    if (order !== 0) {
      return order;
    }
  }
  return Math.sign(left.prerelease.length - right.prerelease.length);
}

// A loose version, as ranges write them: `1`, `1.2`, `1.x`, `*`. Missing parts are undefined.
interface LooseVersion {
  readonly major: number | undefined;
  readonly minor: number | undefined;
  readonly patch: number | undefined;
  readonly prerelease: readonly (string | number)[];
}

function parsePartial(input: string): LooseVersion | undefined {
  const text = input.replace(/^[=v]+/, '');
  if (text === '' || text === '*' || text === 'x' || text === 'X') {
    return { major: undefined, minor: undefined, patch: undefined, prerelease: [] };
  }
  const full = parseVersion(text);
  if (full !== undefined) {
    return full;
  }
  const parts = text.split('+')[0]?.split('.') ?? [];
  if (parts.length === 0 || parts.length > 3) {
    return undefined;
  }
  const values: (number | undefined)[] = [];
  for (const part of parts) {
    if (part === 'x' || part === 'X' || part === '*') {
      values.push(undefined);
    } else {
      const value = numberPart(part);
      if (value === undefined) {
        return undefined;
      }
      // A number after a wildcard (`1.x.3`) means nothing.
      if (values.includes(undefined)) {
        return undefined;
      }
      values.push(value);
    }
  }
  return { major: values[0], minor: values[1], patch: values[2], prerelease: [] };
}

const release = (major: number, minor: number, patch: number): Version => ({ major, minor, patch, prerelease: [] });

// `1.2.x` and its kind as plain comparators.
function partialRange(partial: LooseVersion): readonly Comparator[] {
  const { major, minor, patch } = partial;
  if (major === undefined) {
    return [];
  }
  if (minor === undefined) {
    return [
      { operator: '>=', version: release(major, 0, 0) },
      { operator: '<', version: release(major + 1, 0, 0) },
    ];
  }
  if (patch === undefined) {
    return [
      { operator: '>=', version: release(major, minor, 0) },
      { operator: '<', version: release(major, minor + 1, 0) },
    ];
  }
  return [{ operator: '=', version: { major, minor, patch, prerelease: partial.prerelease } }];
}

function caret(partial: LooseVersion): readonly Comparator[] {
  const { major, minor, patch } = partial;
  if (major === undefined) {
    return [];
  }
  const from: Version = { major, minor: minor ?? 0, patch: patch ?? 0, prerelease: partial.prerelease };
  const upper =
    major > 0 || minor === undefined ? release(major + 1, 0, 0) : minor > 0 || patch === undefined ? release(0, minor + 1, 0) : release(0, 0, (patch ?? 0) + 1);
  return [
    { operator: '>=', version: from },
    { operator: '<', version: upper },
  ];
}

function tilde(partial: LooseVersion): readonly Comparator[] {
  const { major, minor, patch } = partial;
  if (major === undefined) {
    return [];
  }
  const from: Version = { major, minor: minor ?? 0, patch: patch ?? 0, prerelease: partial.prerelease };
  const upper = minor === undefined ? release(major + 1, 0, 0) : release(major, minor + 1, 0);
  return [
    { operator: '>=', version: from },
    { operator: '<', version: upper },
  ];
}

// `>1.2`, `<=1`, and so on, where a missing part widens the bound the way npm reads it.
function compared(operator: Exclude<Operator, '='>, partial: LooseVersion): readonly Comparator[] | undefined {
  const { major, minor, patch } = partial;
  if (major === undefined) {
    // `>*` matches nothing, `>=*` everything: neither is a real range.
    return operator === '>=' || operator === '<=' ? [] : undefined;
  }
  if (minor !== undefined && patch !== undefined) {
    return [{ operator, version: { major, minor, patch, prerelease: partial.prerelease } }];
  }
  switch (operator) {
    case '>':
      return [{ operator: '>=', version: minor === undefined ? release(major + 1, 0, 0) : release(major, minor + 1, 0) }];
    case '>=':
      return [{ operator: '>=', version: release(major, minor ?? 0, 0) }];
    case '<':
      return [{ operator: '<', version: release(major, minor ?? 0, 0) }];
    case '<=':
      return [{ operator: '<', version: minor === undefined ? release(major + 1, 0, 0) : release(major, minor + 1, 0) }];
    default: {
      const exhaustive: never = operator;
      return exhaustive;
    }
  }
}

function hyphen(fromText: string, toText: string): readonly Comparator[] | undefined {
  const from = parsePartial(fromText);
  const to = parsePartial(toText);
  if (from === undefined || to === undefined) {
    return undefined;
  }
  const lower = from.major === undefined ? [] : [{ operator: '>=' as const, version: release(from.major, from.minor ?? 0, from.patch ?? 0) }];
  const upper = compared('<=', to);
  return upper === undefined ? undefined : [...lower, ...upper];
}

function comparatorsOf(token: string): readonly Comparator[] | undefined {
  const match = /^(\^|~>?|>=|<=|>|<|=)?\s*(.*)$/.exec(token);
  const operator = match?.[1];
  const partial = parsePartial(match?.[2] ?? '');
  if (partial === undefined) {
    return undefined;
  }
  switch (operator) {
    case undefined:
    case '=':
      return partialRange(partial);
    case '^':
      return caret(partial);
    case '~':
    case '~>':
      return tilde(partial);
    case '>':
    case '>=':
    case '<':
    case '<=':
      return compared(operator, partial);
    default:
      return undefined;
  }
}

function parseSet(text: string): readonly Comparator[] | undefined {
  const trimmed = text.trim();
  const dashed = /^(\S+)\s+-\s+(\S+)$/.exec(trimmed);
  if (dashed !== null) {
    return hyphen(dashed[1] ?? '', dashed[2] ?? '');
  }
  // `>= 1.2.3` is written with a space after the operator now and then.
  const tokens = trimmed
    .replace(/(\^|~>?|>=|<=|>|<|=)\s+/g, '$1')
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length > SEMVER_LIMITS.comparatorsMax) {
    return undefined;
  }
  const set: Comparator[] = [];
  for (const token of tokens) {
    const comparators = comparatorsOf(token);
    if (comparators === undefined) {
      return undefined;
    }
    set.push(...comparators);
  }
  return set;
}

/** A range as package.json writes it; undefined for anything that is not one (a tag, a link, a workspace). */
export function parseRange(input: string): VersionRange | undefined {
  if (input.length > PACKAGES_LIMITS.specCharsMax) {
    return undefined;
  }
  const plain = input.replace(/(^|[\s=<>^~|])v(?=\d)/g, '$1').replace(/-[0-9A-Za-z.-]+/g, '');
  if (/[a-wyzA-WYZ:/#@]/.test(plain)) {
    // Letters outside a prerelease (`latest`, `next`), a protocol (`npm:`, `workspace:`), a link or a tag.
    return undefined;
  }
  const alternatives = input.split('||');
  if (alternatives.length > SEMVER_LIMITS.setsMax) {
    return undefined;
  }
  const sets: (readonly Comparator[])[] = [];
  for (const alternative of alternatives) {
    const set = parseSet(alternative);
    if (set === undefined) {
      return undefined;
    }
    sets.push(set);
  }
  assert(sets.length > 0, 'A range has at least one alternative');
  return sets;
}

function holds(version: Version, comparator: Comparator): boolean {
  const order = compareVersions(version, comparator.version);
  switch (comparator.operator) {
    case '<':
      return order < 0;
    case '<=':
      return order <= 0;
    case '>':
      return order > 0;
    case '>=':
      return order >= 0;
    case '=':
      return order === 0;
    default: {
      const exhaustive: never = comparator.operator;
      return exhaustive;
    }
  }
}

function sameRelease(left: Version, right: Version): boolean {
  return left.major === right.major && left.minor === right.minor && left.patch === right.patch;
}

/**
 * Whether a version meets a range. As npm does, a prerelease meets a range only when one of the set's own bounds
 * is a prerelease of the same release: `^7.0.0` is not met by `8.0.0-beta.1`, nor by `7.1.0-beta.1`.
 */
export function satisfies(version: Version, range: VersionRange): boolean {
  return range.some((set) => {
    if (!set.every((comparator) => holds(version, comparator))) {
      return false;
    }
    if (version.prerelease.length === 0) {
      return true;
    }
    return set.some((comparator) => comparator.version.prerelease.length > 0 && sameRelease(comparator.version, version));
  });
}

/** `satisfies` from text on both sides; undefined when either cannot be read. */
export function versionMeets(version: string, range: string): boolean | undefined {
  const parsedVersion = parseVersion(version);
  const parsedRange = parseRange(range);
  if (parsedVersion === undefined || parsedRange === undefined) {
    return undefined;
  }
  return satisfies(parsedVersion, parsedRange);
}

/** The lowest release a range lets in, for "needs 22.12 or newer"; undefined when it has no lower bound. */
export function lowestOf(range: VersionRange): Version | undefined {
  let lowest: Version | undefined;
  for (const set of range) {
    const bounds = set.filter((comparator) => comparator.operator === '>=' || comparator.operator === '=' || comparator.operator === '>');
    if (set.length === 0 || bounds.length === 0) {
      return undefined;
    }
    for (const bound of bounds) {
      if (lowest === undefined || compareVersions(bound.version, lowest) < 0) {
        lowest = bound.version;
      }
    }
  }
  return lowest;
}

export type UpdateKind = 'none' | 'small' | 'major' | 'unknown';

/**
 * How big a step from `installed` to `latest` is. A different first number is major; below 1.0 a different middle
 * number is treated as major too (plan 4.1: versions below 1.0 make no promise), and below 0.1 any change is.
 */
export function updateKindOf(installed: string, latest: string): UpdateKind {
  const from = parseVersion(installed);
  const to = parseVersion(latest);
  if (from === undefined || to === undefined) {
    return 'unknown';
  }
  if (compareVersions(to, from) <= 0) {
    return 'none';
  }
  if (to.major !== from.major) {
    return 'major';
  }
  if (from.major === 0 && to.minor !== from.minor) {
    return 'major';
  }
  if (from.major === 0 && from.minor === 0 && to.patch !== from.patch) {
    return 'major';
  }
  return 'small';
}

/** "7.4" for a version, as the screen says it in a sentence; the patch is kept when it is not zero. */
export function shortVersion(text: string): string {
  const version = parseVersion(text);
  if (version === undefined) {
    return text;
  }
  if (version.prerelease.length > 0 || version.patch !== 0) {
    return formatVersion(version);
  }
  return `${version.major}.${version.minor}`;
}
