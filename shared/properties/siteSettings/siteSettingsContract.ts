// The Site settings screen's contract between the screen and whoever holds the project's files (Electron's
// main process on Desktop). The host describes what astro.config says about each setting the screen offers;
// the screen sends back only which settings to change and to what. The file written is always the project's
// own astro.config, found by the host, so a request cannot reach any other file. Replies are parsed in
// siteSettingsReplies.ts.
import { boolean, count, digest, list, optional, record, text } from '../../core/boundary';
import type { Digest } from '../../core/brand';
import type { Result } from '../../core/result';
import { webAddress } from '../seo/seoValues';
import type { ChangePreview } from './changePreview';
import { SITE_SETTINGS_LIMITS } from './siteSettingsLimits';

export const SITE_SECTIONS = ['address', 'urls', 'languages', 'images', 'speed', 'preview', 'security'] as const;
export type SiteSection = (typeof SITE_SECTIONS)[number];

export const PREFETCH_STRATEGIES = ['tap', 'hover', 'viewport', 'load'] as const;
export type PrefetchStrategy = (typeof PREFETCH_STRATEGIES)[number];

/** Astro's `prefetch`: off, on, or on with options. */
export type PrefetchValue = boolean | { readonly prefetchAll?: boolean; readonly defaultStrategy?: PrefetchStrategy };

export type SiteValue = string | number | boolean | readonly string[] | PrefetchValue;

export type FieldKind = 'address' | 'basePath' | 'choice' | 'toggle' | 'port' | 'locale' | 'locales' | 'domains' | 'prefetch';

export interface FieldSpec {
  readonly path: readonly string[];
  readonly kind: FieldKind;
  readonly section: SiteSection;
  readonly choices?: readonly string[];
  /** Astro's own value when the config sets none (Astro 7); undefined when Astro has none. */
  readonly fallback: SiteValue | undefined;
}

export const SITE_FIELD_IDS = [
  'site',
  'base',
  'trailingSlash',
  'buildFormat',
  'i18nDefaultLocale',
  'i18nLocales',
  'i18nPrefixDefault',
  'imageDomains',
  'imageLayout',
  'imageResponsiveStyles',
  'prefetch',
  'inlineStylesheets',
  'serverPort',
  'serverHost',
  'devToolbar',
  'checkOrigin',
] as const;
export type SiteFieldId = (typeof SITE_FIELD_IDS)[number];

/**
 * Every setting the screen reads and may change, by its path in astro.config. The list is the approved scope
 * (stage 2 of the fonts, site settings and packages plan): anything not here is shown read-only or left to code.
 */
export const SITE_FIELDS: Readonly<Record<SiteFieldId, FieldSpec>> = {
  site: { path: ['site'], kind: 'address', section: 'address', fallback: undefined },
  base: { path: ['base'], kind: 'basePath', section: 'address', fallback: '/' },
  trailingSlash: { path: ['trailingSlash'], kind: 'choice', section: 'urls', choices: ['ignore', 'always', 'never'], fallback: 'ignore' },
  buildFormat: { path: ['build', 'format'], kind: 'choice', section: 'urls', choices: ['directory', 'file', 'preserve'], fallback: 'directory' },
  i18nDefaultLocale: { path: ['i18n', 'defaultLocale'], kind: 'locale', section: 'languages', fallback: undefined },
  i18nLocales: { path: ['i18n', 'locales'], kind: 'locales', section: 'languages', fallback: undefined },
  i18nPrefixDefault: { path: ['i18n', 'routing', 'prefixDefaultLocale'], kind: 'toggle', section: 'languages', fallback: false },
  imageDomains: { path: ['image', 'domains'], kind: 'domains', section: 'images', fallback: [] },
  imageLayout: { path: ['image', 'layout'], kind: 'choice', section: 'images', choices: ['constrained', 'fixed', 'full-width', 'none'], fallback: undefined },
  imageResponsiveStyles: { path: ['image', 'responsiveStyles'], kind: 'toggle', section: 'images', fallback: false },
  prefetch: { path: ['prefetch'], kind: 'prefetch', section: 'speed', fallback: false },
  inlineStylesheets: { path: ['build', 'inlineStylesheets'], kind: 'choice', section: 'speed', choices: ['auto', 'always', 'never'], fallback: 'auto' },
  serverPort: { path: ['server', 'port'], kind: 'port', section: 'preview', fallback: 4321 },
  serverHost: { path: ['server', 'host'], kind: 'toggle', section: 'preview', fallback: false },
  devToolbar: { path: ['devToolbar', 'enabled'], kind: 'toggle', section: 'preview', fallback: true },
  checkOrigin: { path: ['security', 'checkOrigin'], kind: 'toggle', section: 'security', fallback: true },
};

export function fieldSpec(field: SiteFieldId): FieldSpec {
  return SITE_FIELDS[field];
}

/**
 * `unset`: Astro's default applies. `value`: written plainly, editable. `code`: decided by code (computed, spread,
 * changed later), shown read-only with a way to the file. `unsupported`: written plainly in a form this screen
 * does not edit (`server.host: '0.0.0.0'`, a locale object), shown as written, read-only.
 */
export type SiteFieldView =
  | { readonly field: SiteFieldId; readonly state: 'unset' }
  | { readonly field: SiteFieldId; readonly state: 'value'; readonly value: SiteValue }
  | { readonly field: SiteFieldId; readonly state: 'code' }
  | { readonly field: SiteFieldId; readonly state: 'unsupported'; readonly written: string };

export const SITE_BLOCKS = ['config-missing', 'config-unreadable', 'config-code', 'astro-missing', 'astro-untested'] as const;
/** Why the screen only looks, whatever the person's role. */
export type SiteBlock = (typeof SITE_BLOCKS)[number];

export type ReadOnlySetting = { readonly kind: 'unset' } | { readonly kind: 'code' } | { readonly kind: 'value'; readonly value: string };

export interface SiteIntegration {
  /** The package the add-on comes from (`@astrojs/sitemap`), or the call's name when it is not imported. */
  readonly name: string;
  /** False when it is behind a condition or the list is built by code. */
  readonly direct: boolean;
}

export interface SiteSettingsState {
  readonly revision: Digest;
  /** Project-relative; undefined when the project has no astro.config. */
  readonly configFile: string | undefined;
  readonly block: SiteBlock | undefined;
  readonly astroVersion: string | undefined;
  readonly fields: readonly SiteFieldView[];
  /** Hosting mode (`output`), read-only: changing it belongs to publishing. */
  readonly output: ReadOnlySetting;
  /** The adapter's package, read-only. */
  readonly adapter: ReadOnlySetting;
  readonly integrations: readonly SiteIntegration[];
  /** `integrations` is built by code: the list may not be all of them. */
  readonly integrationsByCode: boolean;
  /** Names in `env.schema`; read-only. */
  readonly envNames: { readonly kind: 'none' } | { readonly kind: 'code' } | { readonly kind: 'names'; readonly names: readonly string[] };
  /** How many redirects astro.config lists; undefined when none, -1 when they are code. */
  readonly redirectsCount: number | undefined;
}

export const SITE_ERROR_CODES = [
  'changed',
  'invalid',
  'blocked',
  'needs-permission',
  'unusual-config',
  'set-in-code',
  'unreadable',
  'not-found',
  'too-large',
  'undo-gone',
  'filesystem',
] as const;
export type SiteErrorCode = (typeof SITE_ERROR_CODES)[number];

export interface SiteError {
  readonly code: SiteErrorCode;
}

export type SiteResult<T> = Result<T, SiteError>;

export interface SiteChange {
  readonly field: SiteFieldId;
  /** Undefined takes the setting out of the config, so Astro's default applies. */
  readonly value: SiteValue | undefined;
}

export interface SiteChangeRequest {
  readonly revision: Digest;
  readonly changes: readonly SiteChange[];
}

export const IMPACT_REASONS = ['site-address', 'root-link'] as const;
export type ImpactReason = (typeof IMPACT_REASONS)[number];

/** What a change to how addresses are made affects, as far as reading the files can tell. */
export interface SiteImpact {
  /** A few of the site's addresses, before and after. */
  readonly examples: readonly { readonly before: string; readonly after: string }[];
  /** Files that write the old address, or link from `/` and may miss a new base. */
  readonly files: readonly { readonly file: string; readonly reason: ImpactReason }[];
  readonly filesMore: number;
  /** The site has a sitemap or robots.txt that takes the address from this setting. */
  readonly searchFiles: boolean;
}

export interface SitePlan {
  readonly changes: readonly ChangePreview[];
  readonly impact: SiteImpact;
}

export interface SiteChanged {
  readonly state: SiteSettingsState;
  /** Names the step for undo and redo; undefined when nothing was written. */
  readonly undo: string | undefined;
}

export interface SiteRevertRequest {
  readonly token: string;
  readonly direction: 'undo' | 'redo';
}

export interface SiteSource {
  readonly file: string;
  readonly text: string;
  readonly revision: Digest;
  readonly writable: boolean;
}

export interface SiteSaveRequest {
  readonly revision: Digest;
  readonly text: string;
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

const LOCALE = /^[A-Za-z]{2,3}(?:[_-][A-Za-z0-9]{2,8}){0,3}$/;
const DOMAIN = /^(?:\*\.)?(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

function plain(input: unknown): string {
  const value = text(input);
  if (value.length === 0 || value.length > SITE_SETTINGS_LIMITS.valueCharsMax || value.trim() !== value) {
    throw new Error('A setting is short text without spaces around it');
  }
  return value;
}

/** A base path: `/`, or `/docs` and deeper, written as a folder of web-safe characters. */
export function basePathValue(input: unknown): string {
  const value = plain(input);
  // Segments joined by single slashes: each character has one place in the pattern, so a long hostile path is read in
  // one pass (the old `(segment/?)*` retried every way of splitting a segment).
  if (!/^\/(?:[A-Za-z0-9._~%-]+(?:\/[A-Za-z0-9._~%-]+)*\/?)?$/.test(value) || value.includes('//')) {
    throw new Error('A base path starts with / and holds letters, numbers, dots, dashes and slashes');
  }
  return value;
}

export function localeValue(input: unknown): string {
  const value = plain(input);
  if (!LOCALE.test(value)) {
    throw new Error('A language is a code such as en, fr or pt-br');
  }
  return value;
}

function stringList(input: unknown, empty: 'allow' | 'refuse', item: (value: unknown) => string): readonly string[] {
  const values = list(item)(input);
  if (values.length > SITE_SETTINGS_LIMITS.listItemsMax) {
    throw new Error('A list is too long');
  }
  if (empty === 'refuse' && values.length === 0) {
    throw new Error('A list needs at least one item');
  }
  if (new Set(values).size !== values.length) {
    throw new Error('A list names each item once');
  }
  return values;
}

function domainValue(input: unknown): string {
  const value = plain(input);
  if (!DOMAIN.test(value)) {
    throw new Error('A domain is a host name such as images.example.com');
  }
  return value;
}

function choiceValue(choices: readonly string[], input: unknown): string {
  const found = choices.find((choice) => choice === input);
  if (found === undefined) {
    throw new Error('Not one of the choices');
  }
  return found;
}

function prefetchValue(input: unknown): PrefetchValue {
  if (typeof input === 'boolean') {
    return input;
  }
  const value = record(input);
  if (Object.keys(value).some((key) => key !== 'prefetchAll' && key !== 'defaultStrategy')) {
    throw new Error('Prefetch takes prefetchAll and defaultStrategy only');
  }
  const all = optional(boolean)(value['prefetchAll']);
  const strategy = value['defaultStrategy'] === undefined ? undefined : PREFETCH_STRATEGIES.find((each) => each === value['defaultStrategy']);
  if (value['defaultStrategy'] !== undefined && strategy === undefined) {
    throw new Error('Unknown prefetch strategy');
  }
  return { ...(all === undefined ? {} : { prefetchAll: all }), ...(strategy === undefined ? {} : { defaultStrategy: strategy }) };
}

/** A value for `field`, checked as Astro 7's schema and the screen's own bounds take it. Throws otherwise. */
export function parseFieldValue(field: SiteFieldId, input: unknown): SiteValue {
  const spec = SITE_FIELDS[field];
  switch (spec.kind) {
    case 'address':
      return webAddress(input);
    case 'basePath':
      return basePathValue(input);
    case 'choice':
      return choiceValue(spec.choices ?? [], input);
    case 'toggle':
      return boolean(input);
    case 'port': {
      const port = count(input);
      if (port < 1 || port > 65_535) {
        throw new Error('A port is 1 to 65535');
      }
      return port;
    }
    case 'locale':
      return localeValue(input);
    case 'locales':
      return stringList(input, 'refuse', localeValue);
    case 'domains':
      return stringList(input, 'allow', domainValue);
    case 'prefetch':
      return prefetchValue(input);
    default: {
      const exhaustive: never = spec.kind;
      return exhaustive;
    }
  }
}

// ---------------------------------------------------------------------------
// Request parsers
// ---------------------------------------------------------------------------

export function parseSiteFieldId(input: unknown): SiteFieldId {
  const found = SITE_FIELD_IDS.find((field) => field === input);
  if (found === undefined) {
    throw new Error('Unknown setting');
  }
  return found;
}

function parseChange(input: unknown): SiteChange {
  const value = record(input);
  const field = parseSiteFieldId(value['field']);
  return { field, value: value['value'] === undefined ? undefined : parseFieldValue(field, value['value']) };
}

export function parseSiteChangeRequest(input: unknown): SiteChangeRequest {
  const value = record(input);
  const changes = list(parseChange)(value['changes']);
  if (changes.length === 0 || changes.length > SITE_SETTINGS_LIMITS.changesMax) {
    throw new Error('A request changes one to a few settings');
  }
  if (new Set(changes.map((change) => change.field)).size !== changes.length) {
    throw new Error('A request names each setting once');
  }
  return { revision: digest(value['revision']), changes };
}

export function parseSiteRevertRequest(input: unknown): SiteRevertRequest {
  const value = record(input);
  const token = text(value['token']);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(token)) {
    throw new Error('Unknown undo step');
  }
  const direction = value['direction'];
  if (direction !== 'undo' && direction !== 'redo') {
    throw new Error('An undo step runs back or forward');
  }
  return { token, direction };
}

export function parseSiteSaveRequest(input: unknown): SiteSaveRequest {
  const value = record(input);
  const source = value['text'];
  if (typeof source !== 'string' || source.length > SITE_SETTINGS_LIMITS.sourceCharsMax) {
    throw new Error('The saved text is bounded');
  }
  return { revision: digest(value['revision']), text: source };
}
