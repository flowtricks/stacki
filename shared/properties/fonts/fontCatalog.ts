// The online font catalogs: a provider's public list of families, read once and filtered on the person's own
// computer, so what they type is never sent anywhere (the approved plan: "Search downloads a provider's list,
// then filters it on your device"). Fontsource's list is parsed here; Bunny Fonts', Fontshare's and an Adobe Fonts
// web project's are parsed in fontProviderCatalogs.ts into the same `CatalogFamily`. The endpoints and their replies
// are described in docs/fonts.md ("Online search"); they are read from each service's documentation and recorded
// replies (test/fixtures/fonts/), and must be re-checked live whenever a service changes its API. Every field is
// parsed and bounded here; a reply that is not the expected shape is refused whole, a single odd entry is skipped.
import { assert } from '../../core/assert';
import { FONT_STYLES, type FontStyle } from './fontsContract';
import { isFamilyName } from './fontNames';

/**
 * The hosts Stacki contacts for online fonts, and nothing else: Fontsource's list and files, Bunny Fonts' list and
 * files, Fontshare's list and files, and Adobe Fonts' public description of a web project.
 */
export const CATALOG_HOSTS = ['api.fontsource.org', 'cdn.jsdelivr.net', 'fonts.bunny.net', 'api.fontshare.com', 'cdn.fontshare.com', 'typekit.com'] as const;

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
  /** Faces one Fontshare family lists with their files (its largest had 20 when this was written). */
  facesMax: 64,
  /** Pages of Fontshare's list, 100 families each (it had 100 families when this was written). */
  pagesMax: 20,
  /** Families one Adobe Fonts web project holds that are read. */
  projectFamiliesMax: 200,
  /** One face downloaded to preview a family: Latin subsets of one weight are tens of kilobytes. */
  previewBytesMax: 1024 * 1024,
  /** How long a downloaded list is used before it is fetched again. */
  freshMsMax: 24 * 60 * 60 * 1000,
  /** One search, typed. */
  queryCharsMax: 100,
} as const satisfies Record<string, number>;

/**
 * How a family's sample is fetched: built from checked parts per provider, never a link taken from a reply.
 * `fontsource`, `bunny`: the CDN path of one subset, weight and style. `fontshare`: the file keys Fontshare lists
 * per face (three 32-letter parts of `cdn.fontshare.com/wf/…`). `none`: no sample (an Adobe web project's files are
 * served only to the project's own sites).
 */
export type CatalogPreview =
  | { readonly kind: 'fontsource' }
  | { readonly kind: 'bunny' }
  | { readonly kind: 'fontshare'; readonly faces: readonly FontshareFace[] }
  | { readonly kind: 'none' };

export interface FontshareFace {
  readonly weight: number;
  readonly style: FontStyle;
  /** `A/B/C`: three runs of 32 capital letters and digits. */
  readonly key: string;
}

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
  readonly preview: CatalogPreview;
  /** The licence in a short word where the provider says (`ofl`, `itf-ffl`); undefined when it does not. */
  readonly license: string | undefined;
}

export interface FontCatalog {
  /** When the list was downloaded, so an old list can say its date. */
  readonly fetchedMs: number;
  readonly families: readonly CatalogFamily[];
}

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/;
const SUBSET = /^[a-z][a-z0-9-]{0,40}$/;
const WORD = /^[a-z][a-z0-9-]{0,39}$/;
const FONTSHARE_KEY = /^[A-Z0-9]{32}\/[A-Z0-9]{32}\/[A-Z0-9]{32}$/;

export function isFontshareKey(value: string): boolean {
  return FONTSHARE_KEY.test(value);
}

export function isCategoryWord(value: string): boolean {
  return WORD.test(value);
}

export function isCatalogId(value: string): boolean {
  return ID.test(value);
}

export function isSubset(value: string): boolean {
  return SUBSET.test(value);
}

export function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

export function textList(input: unknown, max: number, valid: (value: string) => boolean): readonly string[] | undefined {
  if (!Array.isArray(input) || input.length > max) {
    return undefined;
  }
  const values: readonly unknown[] = input;
  const kept = values.filter((value): value is string => typeof value === 'string' && valid(value));
  return kept.length === values.length ? [...new Set(kept)] : undefined;
}

export function weightList(input: unknown): readonly number[] | undefined {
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
    preview: { kind: 'fontsource' },
    license: undefined,
  };
}

export type CatalogParse = { readonly kind: 'catalog'; readonly families: readonly CatalogFamily[] } | { readonly kind: 'refused' };

/** Fontsource's whole list. Refused when it is not a list, is too long, or too many entries are odd to trust the rest. */
export function parseCatalog(input: unknown): CatalogParse {
  if (!Array.isArray(input) || input.length === 0 || input.length > CATALOG_LIMITS.familiesMax) {
    return { kind: 'refused' };
  }
  const entries: readonly unknown[] = input;
  return collectFamilies(entries, parseCatalogFamily);
}

/**
 * Parses each entry of a bounded list, keeping the first of each id. Refused when too many entries are odd to trust
 * the rest (`skippedPercentMax`), or none is left.
 */
export function collectFamilies<T>(entries: readonly T[], parse: (entry: T) => CatalogFamily | undefined): CatalogParse {
  assert(entries.length <= CATALOG_LIMITS.familiesMax, 'A catalog reply is bounded before it is read');
  const families: CatalogFamily[] = [];
  const ids = new Set<string>();
  for (const entry of entries) {
    const family = parse(entry);
    if (family !== undefined && !ids.has(family.id)) {
      ids.add(family.id);
      families.push(family);
    }
  }
  const skipped = entries.length - families.length;
  if (families.length === 0 || skipped * 100 > entries.length * CATALOG_LIMITS.skippedPercentMax) {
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
 * it, then names that contain it, each alphabetical. Empty text lists nothing. Every match is returned (the
 * catalog itself is bounded); the screen draws only the rows in view.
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
  assert(ranked.length <= families.length, 'A search finds no more than the catalog holds');
  return ranked.map((each) => each.family);
}

/** The family a configured name stands for, matched by name; undefined when the catalog has none. */
export function catalogFamilyNamed(families: readonly CatalogFamily[], name: string): CatalogFamily | undefined {
  const wanted = normalized(name);
  return families.find((family) => normalized(family.family) === wanted);
}

/** One face of a catalog family to draw: the provider's CDN path, built from checked parts. */
export type PreviewFace =
  | { readonly kind: 'fontsource' | 'bunny'; readonly id: string; readonly subset: string; readonly weight: number; readonly style: FontStyle }
  | { readonly kind: 'fontshare'; readonly key: string; readonly weight: number; readonly style: FontStyle };

/**
 * The one file a preview downloads, built here from checked parts, never taken from a reply, so a reply cannot point
 * Stacki anywhere else. Fontsource: `cdn.jsdelivr.net/fontsource/fonts/{id}@latest/{subset}-{weight}-{style}.woff2`.
 * Bunny Fonts: `fonts.bunny.net/{id}/files/{id}-{subset}-{weight}-{style}.woff2` (the path its stylesheets name).
 * Fontshare: `cdn.fontshare.com/wf/{key}.woff2` (the file its list names for that face).
 */
export function previewUrlOf(face: PreviewFace): string {
  assert(Number.isSafeInteger(face.weight), 'A preview names a whole weight');
  assert(face.weight >= 1, 'A preview weight is at least 1');
  assert(face.weight <= 1000, 'A preview weight is at most 1000');
  let url: string;
  switch (face.kind) {
    case 'fontsource':
    case 'bunny':
      assert(isCatalogId(face.id), 'A preview names a catalog id');
      assert(isSubset(face.subset), 'A preview names a character set');
      url =
        face.kind === 'fontsource'
          ? `https://cdn.jsdelivr.net/fontsource/fonts/${face.id}@latest/${face.subset}-${face.weight}-${face.style}.woff2`
          : `https://fonts.bunny.net/${face.id}/files/${face.id}-${face.subset}-${face.weight}-${face.style}.woff2`;
      break;
    case 'fontshare':
      assert(isFontshareKey(face.key), 'A preview names a Fontshare file');
      url = `https://cdn.fontshare.com/wf/${face.key}.woff2`;
      break;
    default: {
      const exhaustive: never = face;
      return exhaustive;
    }
  }
  assert(isCatalogHostUrl(url), 'A preview stays on the allowed hosts');
  return url;
}

/** Whether a link is on one of the allowed hosts, over https. */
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
  return { fetchedMs, families: entries.map(parseCatalogFamilyReply) };
}

/** One family as the host hands it on, every field checked again. */
export function parseCatalogFamilyReply(entry: unknown): CatalogFamily {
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
  const license = field(entry, 'license');
  if (license !== undefined && (typeof license !== 'string' || !WORD.test(license))) {
    throw new Error('A licence is a short word');
  }
  return { ...family, preview: parsePreview(field(entry, 'preview')), license };
}

function parsePreview(input: unknown): CatalogPreview {
  // A host from before previews were per provider sent none: Fontsource's, the only one it had.
  if (input === undefined) {
    return { kind: 'fontsource' };
  }
  if (typeof input !== 'object' || input === null) {
    throw new Error('A preview is an object');
  }
  const kind = field(input, 'kind');
  switch (kind) {
    case 'fontsource':
    case 'bunny':
    case 'none':
      return { kind };
    case 'fontshare': {
      const faces = field(input, 'faces');
      if (!Array.isArray(faces) || faces.length > CATALOG_LIMITS.facesMax) {
        throw new Error('Fontshare faces are a bounded list');
      }
      const listed: readonly unknown[] = faces;
      return { kind, faces: listed.map(parseFontshareFace) };
    }
    default:
      throw new Error('A preview is of a known kind');
  }
}

export function parseFontshareFace(input: unknown): FontshareFace {
  if (typeof input !== 'object' || input === null) {
    throw new Error('A Fontshare face is an object');
  }
  const weight = field(input, 'weight');
  const style = FONT_STYLES.find((each) => each === field(input, 'style'));
  const key = field(input, 'key');
  if (typeof weight !== 'number' || !Number.isSafeInteger(weight) || weight < 1 || weight > 1000 || style === undefined) {
    throw new Error('A Fontshare face has a weight and a style');
  }
  if (typeof key !== 'string' || !isFontshareKey(key)) {
    throw new Error('A Fontshare face names its file');
  }
  return { weight, style, key };
}

export type OnlinePreviewRequest = PreviewFace;

export function parseOnlinePreviewRequest(input: unknown): OnlinePreviewRequest {
  if (typeof input !== 'object' || input === null) {
    throw new Error('A preview request is an object');
  }
  // A caller from before Bunny and Fontshare names no kind: Fontsource's.
  const kind = field(input, 'kind') ?? 'fontsource';
  const weight = field(input, 'weight');
  const style = FONT_STYLES.find((each) => each === field(input, 'style'));
  if (typeof weight !== 'number' || !Number.isSafeInteger(weight) || weight < 1 || weight > 1000) {
    throw new Error('A preview names a weight');
  }
  if (style === undefined) {
    throw new Error('A preview names a style');
  }
  if (kind === 'fontshare') {
    const key = field(input, 'key');
    if (typeof key !== 'string' || !isFontshareKey(key)) {
      throw new Error('A Fontshare preview names its file');
    }
    return { kind, key, weight, style };
  }
  if (kind !== 'fontsource' && kind !== 'bunny') {
    throw new Error('A preview is of a known provider');
  }
  const id = field(input, 'id');
  const subset = field(input, 'subset');
  if (typeof id !== 'string' || !isCatalogId(id) || typeof subset !== 'string' || !isSubset(subset)) {
    throw new Error('A preview names a catalog id and a character set');
  }
  return { kind, id, subset, weight, style };
}

/** The face of a catalog family a sample downloads; undefined when the provider has no sample for it. */
export function previewFaceOf(family: CatalogFamily, weight: number, style: FontStyle): PreviewFace | undefined {
  switch (family.preview.kind) {
    case 'fontsource':
    case 'bunny':
      return { kind: family.preview.kind, id: family.id, subset: family.defaultSubset, weight, style };
    case 'fontshare': {
      const face = family.preview.faces.find((each) => each.weight === weight && each.style === style);
      return face === undefined ? undefined : { kind: 'fontshare', key: face.key, weight, style };
    }
    case 'none':
      return undefined;
    default: {
      const exhaustive: never = family.preview;
      return exhaustive;
    }
  }
}
