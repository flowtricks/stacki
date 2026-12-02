// The online font catalog: Fontsource's public list of families, read once and filtered on the person's own
// computer, so what they type is never sent anywhere (the approved plan: "Search downloads a provider's list,
// then filters it on your device"). The endpoint and its reply are described in docs/fonts.md ("Online search");
// they are read from Fontsource's documentation and stored test replies, and must be re-checked live whenever
// Fontsource changes its API. Every field is parsed and bounded here; a reply that is not the expected shape is
// refused whole, a single odd entry is skipped.
import { assert } from '../../core/assert';
import { FONT_STYLES, type FontStyle } from './fontsContract';
import { isFamilyName } from './fontNames';

/** The two hosts Stacki contacts for online fonts, and nothing else. */
export const CATALOG_HOSTS = ['api.fontsource.org', 'cdn.jsdelivr.net'] as const;

/** The whole list of families: `[{ id, family, subsets, weights, styles, defSubset, variable, category, type, ... }]`. */
export const CATALOG_URL = 'https://api.fontsource.org/v1/fonts';

// The bounds of the catalog, beside the parser that enforces them (AGENTS.md §10). Fontsource listed about 1,900
// families when this was written; four thousand leaves room without letting a hostile reply grow without end.
export const CATALOG_LIMITS = {
  /** The list as downloaded. */
  bodyBytesMax: 6 * 1024 * 1024,
  familiesMax: 4_000,
  /** Entries that may be skipped as odd before the whole reply is refused, in percent. */
  skippedPercentMax: 10,
  subsetsMax: 64,
  weightsMax: 18,
  /** One face downloaded to preview a family: Latin subsets of one weight are tens of kilobytes. */
  previewBytesMax: 1024 * 1024,
  /** Families a search shows at once. */
  resultsMax: 60,
  /** How long a downloaded list is used before it is fetched again. */
  freshMsMax: 24 * 60 * 60 * 1000,
  /** One search, typed. */
  queryCharsMax: 100,
} as const satisfies Record<string, number>;

export interface CatalogFamily {
  /** Fontsource's id, the slug its URLs use: `inter`, `playfair-display`. */
  readonly id: string;
  readonly family: string;
  readonly subsets: readonly string[];
  /** Ascending. */
  readonly weights: readonly number[];
  readonly styles: readonly FontStyle[];
  readonly defaultSubset: string;
  readonly variable: boolean;
  /** `sans-serif`, `serif`, `display`, `handwriting`, `monospace`, or another short word. */
  readonly category: string;
  /** `google` for the families Google Fonts also serves. */
  readonly google: boolean;
}

export interface FontCatalog {
  /** When the list was downloaded, so an old list can say its date. */
  readonly fetchedMs: number;
  readonly families: readonly CatalogFamily[];
}

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const SUBSET = /^[a-z][a-z0-9-]{0,40}$/;
const WORD = /^[a-z][a-z0-9-]{0,39}$/;

export function isCatalogId(value: string): boolean {
  return ID.test(value);
}

export function isSubset(value: string): boolean {
  return SUBSET.test(value);
}

function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

function textList(input: unknown, max: number, valid: (value: string) => boolean): readonly string[] | undefined {
  if (!Array.isArray(input) || input.length > max) {
    return undefined;
  }
  const values: readonly unknown[] = input;
  const kept = values.filter((value): value is string => typeof value === 'string' && valid(value));
  return kept.length === values.length ? [...new Set(kept)] : undefined;
}

function weightList(input: unknown): readonly number[] | undefined {
  if (!Array.isArray(input) || input.length === 0 || input.length > CATALOG_LIMITS.weightsMax) {
    return undefined;
  }
  const values: readonly unknown[] = input;
  const weights = values.filter((value): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= 1000);
  return weights.length === values.length ? [...new Set(weights)].sort((first, second) => first - second) : undefined;
}

/** One entry of the list; undefined when any field Stacki uses is missing or odd. */
export function parseCatalogFamily(input: unknown): CatalogFamily | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  const id = field(input, 'id');
  const family = field(input, 'family');
  const defaultSubset = field(input, 'defSubset');
  const variable = field(input, 'variable');
  const category = field(input, 'category');
  const type = field(input, 'type');
  const subsets = textList(field(input, 'subsets'), CATALOG_LIMITS.subsetsMax, isSubset);
  const styles = textList(field(input, 'styles'), FONT_STYLES.length, (value) => FONT_STYLES.some((style) => style === value));
  const weights = weightList(field(input, 'weights'));
  if (typeof id !== 'string' || !isCatalogId(id) || typeof family !== 'string' || !isFamilyName(family)) {
    return undefined;
  }
  if (subsets === undefined || subsets.length === 0 || styles === undefined || styles.length === 0 || weights === undefined) {
    return undefined;
  }
  if (typeof defaultSubset !== 'string' || !subsets.includes(defaultSubset) || typeof variable !== 'boolean') {
    return undefined;
  }
  return {
    id,
    family,
    subsets,
    weights,
    styles: FONT_STYLES.filter((style) => styles.includes(style)),
    defaultSubset,
    variable,
    category: typeof category === 'string' && WORD.test(category) ? category : 'other',
    google: type === 'google',
  };
}

export type CatalogParse = { readonly kind: 'catalog'; readonly families: readonly CatalogFamily[] } | { readonly kind: 'refused' };

/** The whole list. Refused when it is not a list, is too long, or too many entries are odd to trust the rest. */
export function parseCatalog(input: unknown): CatalogParse {
  if (!Array.isArray(input) || input.length === 0 || input.length > CATALOG_LIMITS.familiesMax) {
    return { kind: 'refused' };
  }
  const entries: readonly unknown[] = input;
  const families: CatalogFamily[] = [];
  const ids = new Set<string>();
  for (const entry of entries) {
    const family = parseCatalogFamily(entry);
    if (family !== undefined && !ids.has(family.id)) {
      ids.add(family.id);
      families.push(family);
    }
  }
  const skipped = entries.length - families.length;
  if (skipped * 100 > entries.length * CATALOG_LIMITS.skippedPercentMax) {
    return { kind: 'refused' };
  }
  assert(families.length <= CATALOG_LIMITS.familiesMax, 'The catalog is bounded');
  return { kind: 'catalog', families };
}

function normalized(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The families matching what was typed: names that start with it first, then names with a word that starts with
 * it, then names that contain it, each alphabetical. Empty text lists nothing. Bounded by `resultsMax`.
 */
export function searchCatalog(families: readonly CatalogFamily[], query: string, only: 'all' | 'google'): readonly CatalogFamily[] {
  assert(families.length <= CATALOG_LIMITS.familiesMax, 'A search reads a bounded catalog');
  const wanted = normalized(query.slice(0, CATALOG_LIMITS.queryCharsMax));
  if (wanted.length === 0) {
    return [];
  }
  const ranked: { readonly family: CatalogFamily; readonly rank: number }[] = [];
  for (const family of families) {
    if (only === 'google' && !family.google) {
      continue;
    }
    const name = normalized(family.family);
    const rank = name.startsWith(wanted) ? 0 : ` ${name}`.includes(` ${wanted}`) ? 1 : name.includes(wanted) ? 2 : 3;
    if (rank < 3) {
      ranked.push({ family, rank });
    }
  }
  ranked.sort((first, second) => first.rank - second.rank || first.family.family.localeCompare(second.family.family));
  return ranked.slice(0, CATALOG_LIMITS.resultsMax).map((each) => each.family);
}

/** The family a configured name stands for, matched by name; undefined when the catalog has none. */
export function catalogFamilyNamed(families: readonly CatalogFamily[], name: string): CatalogFamily | undefined {
  const wanted = normalized(name);
  return families.find((family) => normalized(family.family) === wanted);
}

export interface PreviewFace {
  readonly id: string;
  readonly subset: string;
  readonly weight: number;
  readonly style: FontStyle;
}

/**
 * The one file a preview downloads: Fontsource's CDN path `fonts/{id}@latest/{subset}-{weight}-{style}.woff2`.
 * Built here from checked parts, never taken from a reply, so a reply cannot point Stacki anywhere else.
 */
export function previewUrlOf(face: PreviewFace): string {
  assert(isCatalogId(face.id), 'A preview names a catalog id');
  assert(isSubset(face.subset), 'A preview names a character set');
  assert(Number.isSafeInteger(face.weight), 'A preview names a whole weight');
  assert(face.weight >= 1, 'A preview weight is at least 1');
  assert(face.weight <= 1000, 'A preview weight is at most 1000');
  const url = `https://cdn.jsdelivr.net/fontsource/fonts/${face.id}@latest/${face.subset}-${face.weight}-${face.style}.woff2`;
  assert(new URL(url).hostname === 'cdn.jsdelivr.net', 'A preview stays on the allowed host');
  return url;
}

/** Whether a link is on one of the two allowed hosts, over https. */
export function isCatalogHostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && CATALOG_HOSTS.some((host) => host === parsed.hostname) && parsed.port === '';
  } catch {
    return false;
  }
}

/** The catalog as the host hands it to the screen: the same shape, parsed again on arrival. */
export function parseCatalogReply(input: unknown): FontCatalog {
  if (typeof input !== 'object' || input === null) {
    throw new Error('A catalog is an object');
  }
  const fetchedMs = field(input, 'fetchedMs');
  const families = field(input, 'families');
  if (typeof fetchedMs !== 'number' || !Number.isSafeInteger(fetchedMs) || fetchedMs < 0) {
    throw new Error('A catalog says when it was downloaded');
  }
  if (!Array.isArray(families) || families.length > CATALOG_LIMITS.familiesMax) {
    throw new Error('A catalog is a bounded list');
  }
  const entries: readonly unknown[] = families;
  const parsed = entries.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error('A catalog family is an object');
    }
    const family = parseCatalogFamily({
      ...entry,
      defSubset: field(entry, 'defaultSubset'),
      type: field(entry, 'google') === true ? 'google' : 'other',
    });
    if (family === undefined) {
      throw new Error('A catalog family is well formed');
    }
    return family;
  });
  return { fetchedMs, families: parsed };
}

export interface OnlinePreviewRequest {
  readonly id: string;
  readonly subset: string;
  readonly weight: number;
  readonly style: FontStyle;
}

export function parseOnlinePreviewRequest(input: unknown): OnlinePreviewRequest {
  if (typeof input !== 'object' || input === null) {
    throw new Error('A preview request is an object');
  }
  const id = field(input, 'id');
  const subset = field(input, 'subset');
  const weight = field(input, 'weight');
  const style = field(input, 'style');
  if (typeof id !== 'string' || !isCatalogId(id) || typeof subset !== 'string' || !isSubset(subset)) {
    throw new Error('A preview names a catalog id and a character set');
  }
  if (typeof weight !== 'number' || !Number.isSafeInteger(weight) || weight < 1 || weight > 1000) {
    throw new Error('A preview names a weight');
  }
  const found = FONT_STYLES.find((each) => each === style);
  if (found === undefined) {
    throw new Error('A preview names a style');
  }
  return { id, subset, weight, style: found };
}
