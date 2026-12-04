// The family lists of Bunny Fonts, Fontshare and an Adobe Fonts web project, parsed into the one `CatalogFamily` the
// screen browses (fontCatalog.ts parses Fontsource's). Each reply is `unknown` until it passes here; each list is
// bounded before it is read; a family with any odd field Stacki uses is skipped, and a reply with too many odd
// families is refused whole. The shapes were checked live on 2026-12-03 and recorded in test/fixtures/fonts/:
// - Bunny Fonts, `GET https://fonts.bunny.net/list`: an object keyed by family id, each
//   `{ familyName, variants: { <subset>: n }, defSubset, styles, weights, isVariable, category }`.
// - Fontshare, `GET https://api.fontshare.com/v2/fonts?offset=<n>&limit=100`: `{ fonts: [...], has_more, count }`,
//   each font `{ name, slug, category, license_type, axes: [{ property, range_left, range_right }],
//   styles: [{ is_italic, is_variable, file: '//cdn.fontshare.com/wf/A/B/C', weight: { weight } }] }`.
// - Adobe Fonts, `GET https://typekit.com/api/v1/json/kits/<project>/published` (public, no sign-in):
//   `{ kit: { id, families: [{ id, name, slug, css_names, variations: ['n4', 'i7'] }] } }`; 404 for an unknown or
//   unpublished project.
// These are the same endpoints Astro's own providers read (unifont 1.0.3), so a family listed here is one Astro finds.
import { assert } from '../../core/assert';
import {
  CATALOG_LIMITS,
  collectFamilies,
  field,
  isCatalogId,
  isFontshareKey,
  isSubset,
  textList,
  weightList,
  type CatalogFamily,
  type CatalogParse,
  type FontshareFace,
} from './fontCatalog';
import { FONT_STYLES, type FontStyle } from './fontsContract';
import { isFamilyName } from './fontNames';
import { GOOGLE_ICON_FAMILIES } from './fontProviderRegistry';

/** Fontshare's list, one page at a time: the page size its own API and Astro's provider use. */
export const FONTSHARE_PAGE_SIZE = 100;
export const BUNNY_LIST_URL = 'https://fonts.bunny.net/list';

export function fontshareListUrl(page: number): string {
  assert(Number.isSafeInteger(page), 'A Fontshare page is whole');
  assert(page >= 0, 'A Fontshare page is at least the first');
  assert(page < CATALOG_LIMITS.pagesMax, 'Fontshare pages are bounded');
  return `https://api.fontshare.com/v2/fonts?offset=${page * FONTSHARE_PAGE_SIZE}&limit=${FONTSHARE_PAGE_SIZE}`;
}

export function adobeProjectUrl(project: string): string {
  assert(/^[a-z0-9]{5,32}$/.test(project), 'An Adobe project ID was checked');
  return `https://typekit.com/api/v1/json/kits/${project}/published`;
}

function isObject(input: unknown): input is object {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

/** The hundreds a family offers: Stacki's weight choices are 100 to 900 in hundreds, as Astro's providers take them. */
function hundreds(weights: readonly number[]): readonly number[] {
  return [...new Set(weights.filter((weight) => weight >= 100 && weight <= 900 && weight % 100 === 0))].sort((first, second) => first - second);
}

function hundredsBetween(low: number, high: number): readonly number[] {
  const values: number[] = [];
  for (let weight = 100; weight <= 900; weight += 100) {
    if (weight >= low && weight <= high) {
      values.push(weight);
    }
  }
  return values;
}

// ---------------------------------------------------------------------------
// Bunny Fonts
// ---------------------------------------------------------------------------

function parseBunnyFamily(id: string, input: unknown): CatalogFamily | undefined {
  if (!isCatalogId(id) || !isObject(input)) {
    return undefined;
  }
  const family = field(input, 'familyName');
  const variants = field(input, 'variants');
  const defaultSubset = field(input, 'defSubset');
  const variable = field(input, 'isVariable');
  const category = field(input, 'category');
  const styles = textList(field(input, 'styles'), FONT_STYLES.length, (value) => FONT_STYLES.some((style) => style === value));
  const weights = weightList(field(input, 'weights'));
  if (typeof family !== 'string' || !isFamilyName(family) || !isObject(variants) || typeof variable !== 'boolean') {
    return undefined;
  }
  const subsets = Object.keys(variants);
  if (subsets.length === 0 || subsets.length > CATALOG_LIMITS.subsetsMax || !subsets.every(isSubset)) {
    return undefined;
  }
  if (styles === undefined || styles.length === 0 || weights === undefined || hundreds(weights).length === 0) {
    return undefined;
  }
  return {
    id,
    family,
    subsets,
    weights: hundreds(weights),
    styles: FONT_STYLES.filter((style) => styles.includes(style)),
    defaultSubset:
      typeof defaultSubset === 'string' && subsets.includes(defaultSubset) ? defaultSubset : subsets.includes('latin') ? 'latin' : (subsets[0] ?? 'latin'),
    variable,
    category: typeof category === 'string' && /^[a-z][a-z-]{0,39}$/.test(category) ? category : 'other',
    google: false,
    preview: { kind: 'bunny' },
    license: undefined,
  };
}

/** Bunny Fonts' whole list. Refused when it is not an object of families, is too long, or too many are odd. */
export function parseBunnyCatalog(input: unknown): CatalogParse {
  if (!isObject(input)) {
    return { kind: 'refused' };
  }
  const ids = Object.keys(input);
  if (ids.length === 0 || ids.length > CATALOG_LIMITS.familiesMax) {
    return { kind: 'refused' };
  }
  return collectFamilies(ids, (id) => parseBunnyFamily(id, field(input, id)));
}

// ---------------------------------------------------------------------------
// Fontshare
// ---------------------------------------------------------------------------

/** Fontshare's categories ("Sans", "Serif, Display", "Handwritten") as the words the other lists use. */
function fontshareCategory(input: unknown): string {
  if (typeof input !== 'string') {
    return 'other';
  }
  const words = input.toLowerCase();
  if (words.includes('handwritten') || words.includes('script')) {
    return 'handwriting';
  }
  if (words.includes('sans')) {
    return 'sans-serif';
  }
  if (words.includes('serif') || words.includes('slab')) {
    return 'serif';
  }
  return words.includes('display') ? 'display' : 'other';
}

/** `//cdn.fontshare.com/wf/A/B/C` as its key `A/B/C`; undefined for any other link. */
function fontshareKey(input: unknown): string | undefined {
  if (typeof input !== 'string' || !input.startsWith('//cdn.fontshare.com/wf/')) {
    return undefined;
  }
  const key = input.slice('//cdn.fontshare.com/wf/'.length);
  return isFontshareKey(key) ? key : undefined;
}

function fontshareFaces(styles: readonly unknown[]): readonly FontshareFace[] | undefined {
  const faces: FontshareFace[] = [];
  for (const style of styles) {
    if (!isObject(style)) {
      return undefined;
    }
    const italic = field(style, 'is_italic');
    const variable = field(style, 'is_variable');
    const weight = field(style, 'weight');
    const value = isObject(weight) ? field(weight, 'weight') : undefined;
    const key = fontshareKey(field(style, 'file'));
    if (typeof italic !== 'boolean' || typeof variable !== 'boolean' || key === undefined) {
      return undefined;
    }
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 1000) {
      return undefined;
    }
    // A variable face's file holds every weight: it draws nothing a static face of the same weight does not.
    if (!variable && value >= 1) {
      const face: FontshareFace = { weight: value, style: italic ? 'italic' : 'normal', key };
      faces.push(face);
    }
  }
  return faces;
}

function weightAxis(input: unknown): { readonly low: number; readonly high: number } | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  const axes: readonly unknown[] = input.slice(0, 16);
  for (const axis of axes) {
    if (isObject(axis) && field(axis, 'property') === 'wght') {
      const low = field(axis, 'range_left');
      const high = field(axis, 'range_right');
      return typeof low === 'number' && typeof high === 'number' && low <= high ? { low, high } : undefined;
    }
  }
  return undefined;
}

function parseFontshareFamily(input: unknown): CatalogFamily | undefined {
  if (!isObject(input)) {
    return undefined;
  }
  const family = field(input, 'name');
  const slug = field(input, 'slug');
  const styles = field(input, 'styles');
  const license = field(input, 'license_type');
  if (typeof family !== 'string' || !isFamilyName(family) || typeof slug !== 'string') {
    return undefined;
  }
  // Fontshare's slugs are mostly lowercase (one is `beVietnam-pro`); the id only names the family in the list.
  const id = slug.toLowerCase();
  if (!isCatalogId(id) || !Array.isArray(styles) || styles.length === 0 || styles.length > CATALOG_LIMITS.facesMax) {
    return undefined;
  }
  const faces = fontshareFaces(styles);
  if (faces === undefined) {
    return undefined;
  }
  const axis = weightAxis(field(input, 'axes'));
  const weights = hundreds([...faces.map((face) => face.weight), ...(axis === undefined ? [] : hundredsBetween(axis.low, axis.high))]);
  const italic = styles.some((style) => isObject(style) && field(style, 'is_italic') === true);
  if (weights.length === 0) {
    return undefined;
  }
  const styleList: readonly FontStyle[] = italic ? ['normal', 'italic'] : ['normal'];
  return {
    id,
    family,
    subsets: ['latin'],
    weights,
    styles: styleList,
    defaultSubset: 'latin',
    variable: axis !== undefined,
    category: fontshareCategory(field(input, 'category')),
    google: false,
    preview: { kind: 'fontshare', faces: faces.filter((face) => face.weight >= 100 && face.weight <= 900 && face.weight % 100 === 0) },
    license: license === 'sil_ofl' ? 'ofl' : license === 'itf_ffl' ? 'itf-ffl' : undefined,
  };
}

export type FontsharePage = { readonly kind: 'page'; readonly families: readonly CatalogFamily[]; readonly more: boolean } | { readonly kind: 'refused' };

/** One page of Fontshare's list. Refused when it is not the expected object, is too long, or too many are odd. */
export function parseFontsharePage(input: unknown): FontsharePage {
  if (!isObject(input)) {
    return { kind: 'refused' };
  }
  const fonts = field(input, 'fonts');
  const more = field(input, 'has_more');
  if (!Array.isArray(fonts) || fonts.length > FONTSHARE_PAGE_SIZE || typeof more !== 'boolean') {
    return { kind: 'refused' };
  }
  const entries: readonly unknown[] = fonts;
  if (entries.length === 0) {
    return { kind: 'page', families: [], more: false };
  }
  const parsed = collectFamilies(entries, parseFontshareFamily);
  return parsed.kind === 'refused' ? parsed : { kind: 'page', families: parsed.families, more };
}

// ---------------------------------------------------------------------------
// Adobe Fonts
// ---------------------------------------------------------------------------

/** Adobe's variation codes, `n4` (upright, 400) and `i7` (italic, 700). */
const VARIATION = /^([ni])([1-9])$/;

function parseAdobeFamily(input: unknown): CatalogFamily | undefined {
  if (!isObject(input)) {
    return undefined;
  }
  const family = field(input, 'name');
  const slug = field(input, 'slug');
  const variations = textList(field(input, 'variations'), CATALOG_LIMITS.weightsMax * 2, (value) => VARIATION.test(value));
  if (typeof family !== 'string' || !isFamilyName(family) || typeof slug !== 'string' || !isCatalogId(slug)) {
    return undefined;
  }
  if (variations === undefined || variations.length === 0) {
    return undefined;
  }
  const weights = hundreds(variations.map((variation) => Number(variation.slice(1)) * 100));
  const italic = variations.some((variation) => variation.startsWith('i'));
  const upright = variations.some((variation) => variation.startsWith('n'));
  const styles: readonly FontStyle[] = [...(upright ? (['normal'] as const) : []), ...(italic ? (['italic'] as const) : [])];
  return {
    id: slug,
    family,
    subsets: ['latin'],
    weights,
    styles,
    defaultSubset: 'latin',
    variable: false,
    category: 'other',
    google: false,
    preview: { kind: 'none' },
    license: undefined,
  };
}

/** A published Adobe Fonts web project's families. Refused when it is not the expected object or names none. */
export function parseAdobeProject(input: unknown): CatalogParse {
  const kit = isObject(input) ? field(input, 'kit') : undefined;
  const families = isObject(kit) ? field(kit, 'families') : undefined;
  if (!Array.isArray(families) || families.length === 0 || families.length > CATALOG_LIMITS.projectFamiliesMax) {
    return { kind: 'refused' };
  }
  const entries: readonly unknown[] = families;
  return collectFamilies(entries, parseAdobeFamily);
}

// ---------------------------------------------------------------------------
// Google Icons
// ---------------------------------------------------------------------------

/** Google's icon families: a fixed list, so it needs no download. Upright only, the full weight range. */
export function googleIconsCatalog(): readonly CatalogFamily[] {
  return GOOGLE_ICON_FAMILIES.map((family) => ({
    id: family.toLowerCase().replaceAll(' ', '-'),
    family,
    subsets: ['latin'],
    weights: family.startsWith('Material Symbols') ? [100, 200, 300, 400, 500, 600, 700] : [400],
    styles: ['normal'],
    defaultSubset: 'latin',
    variable: family.startsWith('Material Symbols'),
    category: 'icons',
    google: true,
    preview: { kind: 'none' },
    license: 'apache',
  }));
}
