// A configured font's advanced settings, as Astro 7's font schema names them (astro/dist/assets/fonts/config.js,
// FontFamilySchema; checked against 7.4.13): fallbacks, optimizedFallbacks, display, subsets, formats,
// unicodeRange, featureSettings, variationSettings, stretch, and the Google provider's
// `options.experimental.variableAxis`. Each is read from astro.config as plain data, as code (an expression or a
// value Stacki cannot read, shown as "Set in code" and never rewritten), or not written (Astro's default
// applies). A change sets or removes exactly one key of one entry. Every value is checked here, on both sides of
// the IPC boundary, against the same rules and bounds, so what the screen sends is what Astro accepts.
import { assert } from '../../core/assert';
import { record, text } from '../../core/boundary';
import { FONT_LIMITS } from './fontLimits';
import { GENERIC_FAMILIES, isFamilyName } from './fontNames';

/** `font-display` values Astro's DisplaySchema accepts. */
export const FONT_DISPLAYS = ['swap', 'block', 'fallback', 'optional', 'auto'] as const;
export type FontDisplay = (typeof FONT_DISPLAYS)[number];

/** Astro's FONT_TYPES: the formats a remote provider may be asked for. */
export const FONT_FILE_FORMATS = ['woff2', 'woff', 'otf', 'ttf', 'eot'] as const;
export type FontFileFormat = (typeof FONT_FILE_FORMATS)[number];

/** The generic families offered first in the fallbacks list, most used first. */
export const FALLBACK_GENERICS = [
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'ui-rounded',
  'cursive',
  'fantasy',
  'math',
  'emoji',
] as const;

/** `font-stretch` keywords; a percentage or a range of two percentages is also accepted. */
export const STRETCH_KEYWORDS = [
  'normal',
  'ultra-condensed',
  'extra-condensed',
  'condensed',
  'semi-condensed',
  'semi-expanded',
  'expanded',
  'extra-expanded',
  'ultra-expanded',
] as const;

export const ADVANCED_LIMITS = {
  /** Unicode ranges one family lists. */
  unicodeRangesMax: 64,
  /** Feature or variation settings one family lists. */
  settingsMax: 32,
  /** Characters of one settings string as Astro reads it. */
  settingsCharsMax: 600,
  /** Ranges one family asks of the Google provider's variable axes. */
  axisRangesMax: 32,
  /** The largest magnitude an axis value may have; real axes stay within ±1000. */
  axisValueMax: 100_000,
  /** The highest Unicode code point. */
  codePointMax: 0x10_ffff,
  /** Characters of one entry's code shown or edited in the code view. */
  entryCodeCharsMax: 20_000,
} as const satisfies Record<string, number>;

/** What astro.config says for one key: plain data, code Stacki will not rewrite, or nothing (Astro's default). */
export type AdvancedSetting<T> = { readonly kind: 'unset' } | { readonly kind: 'value'; readonly value: T } | { readonly kind: 'code' };

/** One value or range asked of a variable axis: a single value has `min === max`. */
export interface AxisRange {
  readonly tag: string;
  readonly min: number;
  readonly max: number;
}

/** One four-letter OpenType tag with its value (`"liga" 1`, `"wght" 650`). */
export interface TagSetting {
  readonly tag: string;
  readonly value: number;
}

export interface FontAdvancedView {
  readonly fallbacks: AdvancedSetting<readonly string[]>;
  readonly optimizedFallbacks: AdvancedSetting<boolean>;
  readonly display: AdvancedSetting<FontDisplay>;
  readonly subsets: AdvancedSetting<readonly string[]>;
  readonly formats: AdvancedSetting<readonly FontFileFormat[]>;
  readonly unicodeRange: AdvancedSetting<readonly string[]>;
  readonly featureSettings: AdvancedSetting<string>;
  readonly variationSettings: AdvancedSetting<string>;
  readonly stretch: AdvancedSetting<string>;
  /** `options.experimental.variableAxis`, Google only. */
  readonly variableAxis: AdvancedSetting<readonly AxisRange[]>;
}

export const ADVANCED_KEYS = [
  'fallbacks',
  'optimizedFallbacks',
  'display',
  'subsets',
  'formats',
  'unicodeRange',
  'featureSettings',
  'variationSettings',
  'stretch',
  'variableAxis',
] as const;
export type AdvancedKey = (typeof ADVANCED_KEYS)[number];

/** One key set (`value`) or removed so Astro's default applies (`value: undefined`). */
export type AdvancedEdit =
  | { readonly key: 'fallbacks'; readonly value: readonly string[] | undefined }
  | { readonly key: 'optimizedFallbacks'; readonly value: boolean | undefined }
  | { readonly key: 'display'; readonly value: FontDisplay | undefined }
  | { readonly key: 'subsets'; readonly value: readonly string[] | undefined }
  | { readonly key: 'formats'; readonly value: readonly FontFileFormat[] | undefined }
  | { readonly key: 'unicodeRange'; readonly value: readonly string[] | undefined }
  | { readonly key: 'featureSettings'; readonly value: string | undefined }
  | { readonly key: 'variationSettings'; readonly value: string | undefined }
  | { readonly key: 'stretch'; readonly value: string | undefined }
  | { readonly key: 'variableAxis'; readonly value: readonly AxisRange[] | undefined };

/** The keys a provider's entries may carry: `variableAxis` is the Google provider's own option. */
export function advancedKeysFor(provider: string): readonly AdvancedKey[] {
  if (provider === 'google') {
    return ADVANCED_KEYS;
  }
  // A provider Stacki cannot name may read its entries any way it likes: nothing is offered.
  if (provider === 'other') {
    return [];
  }
  // Local fonts are the project's own files: subsets and formats are what a remote provider is asked for.
  const remoteOnly: readonly AdvancedKey[] = provider === 'local' ? ['subsets', 'formats', 'variableAxis'] : ['variableAxis'];
  return ADVANCED_KEYS.filter((key) => !remoteOnly.includes(key));
}

// ---------------------------------------------------------------------------
// Value rules, shared by the reader, the screen and the request parser
// ---------------------------------------------------------------------------

export function isFallbackName(value: string): boolean {
  return GENERIC_FAMILIES.some((generic) => generic === value) || isFamilyName(value);
}

/** Fallbacks: names Astro passes to CSS, each once. An empty list is Astro's "no fallbacks". */
export function fallbacksProblem(values: readonly string[]): 'too-many' | 'invalid' | 'duplicate' | undefined {
  if (values.length > FONT_LIMITS.valuesMax) {
    return 'too-many';
  }
  if (!values.every(isFallbackName)) {
    return 'invalid';
  }
  return new Set(values.map((value) => value.toLowerCase())).size === values.length ? undefined : 'duplicate';
}

export function isSubsetName(value: string): boolean {
  return /^[a-z][a-z0-9-]{0,40}$/.test(value);
}

const UNICODE_RANGE = /^U\+([0-9A-F]{1,6})(?:-([0-9A-F]{1,6}))?$|^U\+([0-9A-F?]{1,6})$/i;

/** `U+0000-00FF`, `U+0131`, `U+4??`: a CSS unicode-range token within the Unicode code space. */
export function isUnicodeRange(value: string): boolean {
  const match = UNICODE_RANGE.exec(value);
  if (match === null) {
    return false;
  }
  if (match[3] !== undefined) {
    // A wildcard range: question marks only at the end.
    return /^[0-9A-F]*\?*$/i.test(match[3]) && Number.parseInt(match[3].replace(/\?/g, 'F'), 16) <= ADVANCED_LIMITS.codePointMax;
  }
  const low = Number.parseInt(match[1] ?? '', 16);
  const high = match[2] === undefined ? low : Number.parseInt(match[2], 16);
  return low <= high && high <= ADVANCED_LIMITS.codePointMax;
}

export function isAxisTag(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]{3}$/.test(value);
}

function isAxisValue(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) <= ADVANCED_LIMITS.axisValueMax;
}

export function axisRangeProblem(range: AxisRange): 'tag' | 'value' | 'order' | undefined {
  if (!isAxisTag(range.tag)) {
    return 'tag';
  }
  if (!isAxisValue(range.min) || !isAxisValue(range.max)) {
    return 'value';
  }
  return range.min <= range.max ? undefined : 'order';
}

/** `"liga" 1, "ss01" 0`, as tag/value rows; undefined when the text is not that plain form. */
export function parseTagSettings(value: string): readonly TagSetting[] | undefined {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed === 'normal' || trimmed.length > ADVANCED_LIMITS.settingsCharsMax) {
    return trimmed === 'normal' || trimmed.length === 0 ? [] : undefined;
  }
  const parts = trimmed.split(',');
  if (parts.length > ADVANCED_LIMITS.settingsMax) {
    return undefined;
  }
  const settings: TagSetting[] = [];
  for (const part of parts) {
    const match = /^\s*(["'])([A-Za-z0-9 ]{4})\1(?:\s+(-?\d+(?:\.\d+)?|on|off))?\s*$/.exec(part);
    if (match === null) {
      return undefined;
    }
    const raw = match[3];
    const number = raw === undefined || raw === 'on' ? 1 : raw === 'off' ? 0 : Number(raw);
    if (!isAxisValue(number)) {
      return undefined;
    }
    settings.push({ tag: match[2] ?? '', value: number });
  }
  return settings;
}

/** Tag/value rows as the CSS text Astro writes into `@font-face`. */
export function tagSettingsText(settings: readonly TagSetting[]): string {
  assert(settings.length <= ADVANCED_LIMITS.settingsMax, 'Settings are bounded');
  const written = settings.map((setting) => `"${setting.tag}" ${String(setting.value)}`).join(', ');
  assert(written.length <= ADVANCED_LIMITS.settingsCharsMax, 'Settings text is bounded');
  return written;
}

export function isStretch(value: string): boolean {
  if (STRETCH_KEYWORDS.some((keyword) => keyword === value)) {
    return true;
  }
  const match = /^(\d{1,3}(?:\.\d+)?)%(?: (\d{1,3}(?:\.\d+)?)%)?$/.exec(value);
  if (match === null) {
    return false;
  }
  const low = Number(match[1]);
  const high = match[2] === undefined ? low : Number(match[2]);
  return low > 0 && low <= high && high <= 1000;
}

// ---------------------------------------------------------------------------
// Parsers: the reply's view and the request's edit
// ---------------------------------------------------------------------------

function uniqueList<T>(input: unknown, bounds: { readonly minimum: number; readonly max: number }, parse: (item: unknown) => T): readonly T[] {
  if (!Array.isArray(input) || input.length > bounds.max || input.length < bounds.minimum) {
    throw new Error('Expected a bounded list');
  }
  const values = input.map(parse);
  if (new Set(values.map((value) => JSON.stringify(value))).size !== values.length) {
    throw new Error('Each value once');
  }
  return values;
}

function fallbackName(input: unknown): string {
  const value = text(input);
  if (!isFallbackName(value)) {
    throw new Error('A fallback is a family name or a generic family');
  }
  return value;
}

function subsetName(input: unknown): string {
  const value = text(input);
  if (!isSubsetName(value)) {
    throw new Error('A subset is a short lowercase name');
  }
  return value;
}

function displayValue(input: unknown): FontDisplay {
  const found = FONT_DISPLAYS.find((each) => each === input);
  if (found === undefined) {
    throw new Error('Unknown font-display');
  }
  return found;
}

function formatValue(input: unknown): FontFileFormat {
  const found = FONT_FILE_FORMATS.find((each) => each === input);
  if (found === undefined) {
    throw new Error('Unknown font format');
  }
  return found;
}

function unicodeRangeValue(input: unknown): string {
  const value = text(input);
  if (!isUnicodeRange(value)) {
    throw new Error('A unicode range is U+hex or U+hex-hex');
  }
  return value;
}

function settingsValue(input: unknown): string {
  const value = text(input);
  if (parseTagSettings(value) === undefined) {
    throw new Error('Settings are "tag" value pairs');
  }
  return value;
}

function stretchValue(input: unknown): string {
  const value = text(input);
  if (!isStretch(value)) {
    throw new Error('A stretch is a keyword or a percentage');
  }
  return value;
}

function boolValue(input: unknown): boolean {
  if (typeof input !== 'boolean') {
    throw new Error('Expected true or false');
  }
  return input;
}

function axisRange(input: unknown): AxisRange {
  const value = record(input);
  const min = value['min'];
  const max = value['max'];
  if (typeof min !== 'number' || typeof max !== 'number') {
    throw new Error('An axis range is two numbers');
  }
  const range = { tag: text(value['tag']), min, max };
  if (axisRangeProblem(range) !== undefined) {
    throw new Error('An axis range is a four-letter tag and min <= max within bounds');
  }
  return range;
}

function axisRanges(input: unknown): readonly AxisRange[] {
  return uniqueList(input, { minimum: 1, max: ADVANCED_LIMITS.axisRangesMax }, axisRange);
}

const VALUE_PARSERS = {
  fallbacks: (input: unknown) => uniqueList(input, { minimum: 0, max: FONT_LIMITS.valuesMax }, fallbackName),
  optimizedFallbacks: boolValue,
  display: displayValue,
  subsets: (input: unknown) => uniqueList(input, { minimum: 1, max: FONT_LIMITS.valuesMax }, subsetName),
  formats: (input: unknown) => uniqueList(input, { minimum: 1, max: FONT_FILE_FORMATS.length }, formatValue),
  unicodeRange: (input: unknown) => uniqueList(input, { minimum: 1, max: ADVANCED_LIMITS.unicodeRangesMax }, unicodeRangeValue),
  featureSettings: settingsValue,
  variationSettings: settingsValue,
  stretch: stretchValue,
  variableAxis: axisRanges,
} as const satisfies { readonly [K in AdvancedKey]: (input: unknown) => unknown };

function settingOf<T>(input: unknown, parse: (value: unknown) => T): AdvancedSetting<T> {
  const value = record(input);
  const kind = value['kind'];
  if (kind === 'unset' || kind === 'code') {
    return { kind };
  }
  if (kind !== 'value') {
    throw new Error('A setting is unset, a value or code');
  }
  return { kind, value: parse(value['value']) };
}

export function parseFontAdvancedView(input: unknown): FontAdvancedView {
  const value = record(input);
  return {
    fallbacks: settingOf(value['fallbacks'], VALUE_PARSERS.fallbacks),
    optimizedFallbacks: settingOf(value['optimizedFallbacks'], VALUE_PARSERS.optimizedFallbacks),
    display: settingOf(value['display'], VALUE_PARSERS.display),
    subsets: settingOf(value['subsets'], VALUE_PARSERS.subsets),
    formats: settingOf(value['formats'], VALUE_PARSERS.formats),
    unicodeRange: settingOf(value['unicodeRange'], VALUE_PARSERS.unicodeRange),
    featureSettings: settingOf(value['featureSettings'], VALUE_PARSERS.featureSettings),
    variationSettings: settingOf(value['variationSettings'], VALUE_PARSERS.variationSettings),
    stretch: settingOf(value['stretch'], VALUE_PARSERS.stretch),
    variableAxis: settingOf(value['variableAxis'], VALUE_PARSERS.variableAxis),
  };
}

/** One advanced edit, checked the same way the reader checks what it reads. */
export function parseAdvancedEdit(input: unknown): AdvancedEdit {
  const value = record(input);
  const raw = value['value'];
  const key = ADVANCED_KEYS.find((each) => each === value['key']);
  if (key === undefined) {
    throw new Error('Unknown advanced setting');
  }
  switch (key) {
    case 'fallbacks':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.fallbacks(raw) };
    case 'optimizedFallbacks':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.optimizedFallbacks(raw) };
    case 'display':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.display(raw) };
    case 'subsets':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.subsets(raw) };
    case 'formats':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.formats(raw) };
    case 'unicodeRange':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.unicodeRange(raw) };
    case 'featureSettings':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.featureSettings(raw) };
    case 'variationSettings':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.variationSettings(raw) };
    case 'stretch':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.stretch(raw) };
    case 'variableAxis':
      return { key, value: raw === undefined ? undefined : VALUE_PARSERS.variableAxis(raw) };
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

/** An entry's code as the person edited it in the code view: bounded text, parsed by the host. */
export function entryCodeText(input: unknown): string {
  const value = text(input);
  if (value.trim().length === 0 || value.length > ADVANCED_LIMITS.entryCodeCharsMax) {
    throw new Error('Entry code is bounded, non-empty text');
  }
  return value;
}
