// The one table of Astro's font providers that Stacki sets up: what each one is called in astro.config, which list
// of families "Add a font" browses for it, which keys of an entry it takes, and the extra value it needs (an Adobe
// Fonts project ID, an npm package). Astro 7.4's `fontProviders` (astro/dist/assets/fonts/providers/index.d.ts)
// exports adobe, bunny, fontshare, fontsource, google, googleicons, local and npm; each is one row here, so a provider
// Astro adds later is a compile error in every table keyed by `SettableProvider` until it has a row. The Desktop side
// keeps its config writer and catalog loader per provider in tables keyed the same way
// (electron/project/astroConfig/configFontProviders.ts, electron/project/fonts/fontOnline.ts), and the screen its logo
// (src/features/fonts/fontProviderLogos.tsx); test/shared/properties/fonts/fontProviderRegistry.test.ts holds them equal.
import { assert } from '../../core/assert';

/**
 * Where a configured font comes from: Astro's providers, by the name `fontProviders.<name>()` gives them, and `other`
 * for any provider Stacki cannot name (a custom one, or a call it cannot read), which stays read-only.
 */
export const FONT_PROVIDERS = ['local', 'google', 'fontsource', 'bunny', 'fontshare', 'adobe', 'npm', 'googleicons', 'other'] as const;
export type FontProvider = (typeof FONT_PROVIDERS)[number];

/** Every provider Stacki can write: all of Astro's, never `other` (a provider it cannot name). */
export type SettableProvider = Exclude<FontProvider, 'other'>;
export const SETTABLE_PROVIDERS: readonly SettableProvider[] = FONT_PROVIDERS.filter((provider): provider is SettableProvider => provider !== 'other');

/**
 * Where "Add a font" finds a provider's families. `fontsource`: Fontsource's public list (Google's families are the
 * ones it marks `google`). `bunny`, `fontshare`: each service's own public list. `adobe-kit`: the families of one
 * Adobe Fonts web project, read by its ID. `packages`: font packages the project already installs. `icons`: Google's
 * icon families, a short fixed list. `files`: the person's own files (uploads).
 */
export const CATALOG_KINDS = ['fontsource', 'bunny', 'fontshare', 'adobe-kit', 'packages', 'icons', 'files'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];

/** The catalogs downloaded from a service once the person agreed to contact it. */
export const NETWORK_CATALOGS = ['fontsource', 'bunny', 'fontshare', 'adobe-kit'] as const;
export type NetworkCatalog = (typeof NETWORK_CATALOGS)[number];

/** The value a provider's entry needs beyond the family: none, the Adobe Fonts project ID, or the npm package. */
export const PROVIDER_NEEDS = ['nothing', 'adobe-project', 'package'] as const;
export type ProviderNeed = (typeof PROVIDER_NEEDS)[number];

export interface ProviderSpec {
  readonly catalog: CatalogKind;
  readonly need: ProviderNeed;
  /** Whether Stacki writes `subsets` for it: Astro passes them on only to providers whose files are split by alphabet. */
  readonly subsets: boolean;
  /** Whether the provider can serve italics on request (`styles: ['normal', 'italic']`). */
  readonly italic: boolean;
}

export const FONT_PROVIDER_SPECS: Readonly<Record<SettableProvider, ProviderSpec>> = {
  google: { catalog: 'fontsource', need: 'nothing', subsets: true, italic: true },
  fontsource: { catalog: 'fontsource', need: 'nothing', subsets: true, italic: true },
  bunny: { catalog: 'bunny', need: 'nothing', subsets: true, italic: true },
  // Fontshare serves each family whole (Latin, plus the scripts a family draws); there is nothing to subset.
  fontshare: { catalog: 'fontshare', need: 'nothing', subsets: false, italic: true },
  // A web project's own fonts, as Adobe serves them for that project: no subsets to choose.
  adobe: { catalog: 'adobe-kit', need: 'adobe-project', subsets: false, italic: true },
  // A package ships the files it ships; the provider picks per-weight files from it.
  npm: { catalog: 'packages', need: 'package', subsets: true, italic: true },
  // Material Symbols and Icons: upright only.
  googleicons: { catalog: 'icons', need: 'nothing', subsets: false, italic: false },
  local: { catalog: 'files', need: 'nothing', subsets: false, italic: true },
};

/** The order the provider lists show: the common free catalogs first, then the ones that need something, then files. */
export const PROVIDER_ORDER: readonly SettableProvider[] = ['google', 'fontsource', 'bunny', 'fontshare', 'adobe', 'npm', 'googleicons', 'local'];

/** The online providers "Add a font" offers: every provider but the person's own files. */
export const ONLINE_PROVIDER_ORDER = PROVIDER_ORDER.filter((provider): provider is Exclude<SettableProvider, 'local'> => provider !== 'local');

export function providerSpecOf(provider: SettableProvider): ProviderSpec {
  const spec = FONT_PROVIDER_SPECS[provider];
  assert(CATALOG_KINDS.includes(spec.catalog), 'A provider names a known catalog');
  assert((spec.catalog === 'files') === (provider === 'local'), 'Only the local provider is the person’s own files');
  return spec;
}

export function isSettableProvider(value: string): value is SettableProvider {
  return SETTABLE_PROVIDERS.some((provider) => provider === value);
}

// ---------------------------------------------------------------------------
// The values a provider needs, checked the same way wherever they arrive
// ---------------------------------------------------------------------------

/**
 * An Adobe Fonts web project ID ("kit ID"), as Adobe shows it on the Web Projects page and in the project's link
 * `https://use.typekit.net/<id>.css`: short lowercase letters and digits. It names a public stylesheet, so it is not a
 * secret: it is in every page that uses the project.
 */
const ADOBE_PROJECT = /^[a-z0-9]{5,32}$/;

export function isAdobeProjectId(value: string): boolean {
  return ADOBE_PROJECT.test(value);
}

/** An npm package name as the registry accepts it, scoped or not, lowercase, at most 214 characters. */
const PACKAGE_NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
export const PACKAGE_NAME_CHARS_MAX = 214;

export function isPackageName(value: string): boolean {
  return value.length <= PACKAGE_NAME_CHARS_MAX && PACKAGE_NAME.test(value) && !value.includes('..');
}

/**
 * Google's icon families, as the Google Icons provider names them (unifont's `googleicons` reads
 * fonts.google.com/metadata/icons; these are the families it lists). A short fixed list, so choosing one needs no
 * download and no consent.
 */
export const GOOGLE_ICON_FAMILIES = [
  'Material Symbols Outlined',
  'Material Symbols Rounded',
  'Material Symbols Sharp',
  'Material Icons',
  'Material Icons Outlined',
  'Material Icons Round',
  'Material Icons Sharp',
  'Material Icons Two Tone',
] as const;
