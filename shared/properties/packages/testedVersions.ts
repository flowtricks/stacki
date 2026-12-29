// Choosing and judging versions by the tested list (testedMajors.ts, which says what it is for).
import { assert } from '../../core/assert';
import { compareVersions, parseVersion, versionMeets } from './semver';
import { TESTED_MAJORS } from './testedMajors';

export type TestedPackage = keyof typeof TESTED_MAJORS;

const MAJORS: ReadonlyMap<string, readonly number[]> = new Map(Object.entries(TESTED_MAJORS));

export function isTestedPackage(name: string): name is TestedPackage {
  return MAJORS.has(name);
}

/** Every tested major of `name`, oldest first; undefined for a package without a list. */
export function testedMajorsOf(name: string): readonly number[] | undefined {
  return MAJORS.get(name);
}

export function newestTestedMajor(name: TestedPackage): number {
  return Math.max(...TESTED_MAJORS[name]);
}

/**
 * The newest tested major when `version` is of a newer one than any on the list; undefined when it is listed, older, or
 * not on a list at all. Older majors get no warning: they were either supported once or are the person's own choice.
 */
export function untestedAgainst(name: string, version: string): number | undefined {
  const majors = MAJORS.get(name);
  const parsed = parseVersion(version);
  if (majors === undefined || parsed === undefined) {
    return undefined;
  }
  const newest = Math.max(...majors);
  return parsed.major > newest ? newest : undefined;
}

/** One published version and the Astro it asks for (its `astro` peer range), as the registry lists them. */
export interface PublishedVersion {
  readonly version: string;
  readonly astro: string | undefined;
  readonly deprecated: boolean;
}

/**
 * The version a new setup installs: the newest release of the newest tested major whose peer range takes `astro`, else
 * of the next older one. Undefined when none fits. When the site's Astro is not known the peer range cannot be judged,
 * and the newest tested major is chosen.
 */
export function chooseTestedVersion(name: TestedPackage, published: readonly PublishedVersion[], astro: string | undefined): string | undefined {
  const majors: readonly number[] = TESTED_MAJORS[name];
  const newestFirst = published
    .flatMap((entry) => {
      const parsed = parseVersion(entry.version);
      const usable = parsed !== undefined && parsed.prerelease.length === 0 && !entry.deprecated && majors.includes(parsed.major);
      return usable ? [{ entry, parsed }] : [];
    })
    .sort((left, right) => compareVersions(right.parsed, left.parsed));
  const fits = ({ entry }: (typeof newestFirst)[number]): boolean =>
    astro === undefined || entry.astro === undefined || versionMeets(astro, entry.astro) === true;
  const chosen = newestFirst.find(fits)?.entry.version;
  assert(chosen === undefined || untestedAgainst(name, chosen) === undefined, 'A new setup installs a tested major');
  return chosen;
}
