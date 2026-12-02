// What the project's Astro version allows a CMS source to do. Two verified facts drive it
// (docs/cms-sources-astro-facts.md): the content layer (file() parsers, custom loaders, refreshContent) starts at
// Astro 5.0.0, and from Astro 6 getCollection() returns entries sorted by id, so a row's place in a file is no longer
// its place on the page.
import { assert } from '../../core/assert';
import { sourceDescriptor, type CmsSourceKind } from './sourceKinds';

/** An installed Astro's version, from its `package.json`. Prerelease tags are kept out: only the numbers decide. */
export interface AstroVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

export const ASTRO_SUPPORT = {
  /** The first major with the content layer Stacki's sources are built on. */
  sourcesMajorMin: 5,
  /** The first major whose getCollection() sorts by id instead of keeping the loader's order. */
  sortedByIdMajorMin: 6,
  versionCharsMax: 64,
  versionPartMax: 100_000,
} as const satisfies Record<string, number>;

/** Why a source cannot be added: the plain words live in the catalog under `cmsSources.support.*`. */
export type SourceSupport = { readonly kind: 'supported' } | { readonly kind: 'unsupported'; readonly reason: 'needs-astro-5' | 'astro-missing' };

/** `5.18.2`, `7.0.0-beta.3` or `v6.1.0` as numbers; undefined for anything else (a range, a tag, garbage). */
export function parseAstroVersion(input: unknown): AstroVersion | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  if (input.length > ASTRO_SUPPORT.versionCharsMax) {
    return undefined;
  }
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(input.trim());
  if (match === null) {
    return undefined;
  }
  const [major, minor, patch] = [match[1], match[2], match[3]].map((part) => Number.parseInt(part ?? '', 10));
  if (major === undefined || minor === undefined || patch === undefined) {
    return undefined;
  }
  const parts = [major, minor, patch];
  if (!parts.every((part) => Number.isSafeInteger(part) && part <= ASTRO_SUPPORT.versionPartMax)) {
    return undefined;
  }
  assert(major >= 0, 'A version part is a whole number');
  return { major, minor, patch };
}

/**
 * Whether the project can take a new generated source at all. Undefined is "no Astro installed or readable": the
 * menu cannot promise a loader will run, so it says to install packages first.
 */
export function sourceSupport(version: AstroVersion | undefined): SourceSupport {
  if (version === undefined) {
    return { kind: 'unsupported', reason: 'astro-missing' };
  }
  if (version.major < ASTRO_SUPPORT.sourcesMajorMin) {
    return { kind: 'unsupported', reason: 'needs-astro-5' };
  }
  assert(version.major >= 5, 'A supported version has the content layer');
  return { kind: 'supported' };
}

/** Whether one kind works on this version: only kinds built on the content layer depend on it. */
export function kindSupport(kind: CmsSourceKind, version: AstroVersion | undefined): SourceSupport {
  if (sourceDescriptor(kind).capabilities.requiresAstro5) {
    return sourceSupport(version);
  }
  return { kind: 'supported' };
}

/**
 * Whether the order of rows in a source is the order a page's getCollection() loop shows them. True only on Astro 5:
 * 6 and 7 sort by id. An unknown version answers false, because offering a reorder that may not show is dishonest.
 */
export function rowOrderIsPageOrder(version: AstroVersion | undefined): boolean {
  if (version === undefined) {
    return false;
  }
  if (version.major < ASTRO_SUPPORT.sortedByIdMajorMin) {
    return version.major >= ASTRO_SUPPORT.sourcesMajorMin;
  }
  return false;
}
