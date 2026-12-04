// What one configured font family supports, so the card's Advanced fields offer only that: the character sets it
// ships, its variable axes (each with its real lowest, highest and default value), the OpenType features its files
// contain, and the characters they map. Each part is known or unknown on its own: a provider's list may say which
// character sets a family has while no file of it is at hand, and a font file says its axes and features while no
// list names it. Unknown is never "none": the card shows the field with "Couldn't check" instead of hiding it.
// The host answers from the font's own files (uploaded, a package's, Astro's cache, a sample the person agreed to
// download) read in the separate reading process, and from the provider's list; every reply is parsed here.
import { assert } from '../../core/assert';
import { isAxisTag } from './fontAdvanced';
import { cssVariable } from './fontsContract';
import { NETWORK_CATALOGS, type NetworkCatalog } from './fontProviderRegistry';

export const CAPABILITY_LIMITS = {
  /** OpenType feature tags one font lists; real fonts list a few dozen. */
  featuresMax: 512,
  /** Variable axes; real fonts have a handful. */
  axesMax: 32,
  /** Merged runs of mapped characters kept from a font's character map. */
  spansMax: 8_192,
  /** Character sets one family lists. */
  subsetsMax: 64,
  /** The highest Unicode code point. */
  codePointMax: 0x10ffff,
  /** Fontsource's description of one family's variable axes, as downloaded. */
  axesReplyBytesMax: 64 * 1024,
} as const satisfies Record<string, number>;

export type Known<T> = { readonly kind: 'known'; readonly value: T } | { readonly kind: 'unknown' };

export interface AxisCapability {
  readonly tag: string;
  readonly min: number;
  readonly max: number;
  readonly default: number;
}

/** A run of mapped characters, first and last code point inclusive. */
export interface CharacterSpan {
  readonly first: number;
  readonly last: number;
}

export interface FontCapabilities {
  /** The character sets the provider serves the family in. */
  readonly subsets: Known<readonly string[]>;
  /** The family's variable axes; known and empty for a static font. */
  readonly axes: Known<readonly AxisCapability[]>;
  /** OpenType feature tags its files contain (GSUB and GPOS). */
  readonly features: Known<readonly string[]>;
  /** The characters its files map, as merged runs. */
  readonly characters: Known<readonly CharacterSpan[]>;
}

export const UNKNOWN_CAPABILITIES: FontCapabilities = {
  subsets: { kind: 'unknown' },
  axes: { kind: 'unknown' },
  features: { kind: 'unknown' },
  characters: { kind: 'unknown' },
};

export interface FontCapabilitiesRequest {
  readonly cssVariable: string;
  /** The services the person agreed to contact; their lists and samples may be used, no other. */
  readonly online: readonly NetworkCatalog[];
}

function isObject(input: unknown): input is object {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

export function parseFontCapabilitiesRequest(input: unknown): FontCapabilitiesRequest {
  if (!isObject(input)) {
    throw new Error('A capabilities request is an object');
  }
  const online = field(input, 'online');
  if (!Array.isArray(online) || online.length > NETWORK_CATALOGS.length) {
    throw new Error('A capabilities request names the services agreed to');
  }
  const listed: readonly unknown[] = online;
  const services = listed.map((each) => {
    const found = NETWORK_CATALOGS.find((service) => service === each);
    if (found === undefined) {
      throw new Error('A capabilities request names known services');
    }
    return found;
  });
  return { cssVariable: cssVariable(field(input, 'cssVariable')), online: [...new Set(services)] };
}

function knownOf<T>(input: unknown, parse: (value: unknown) => T): Known<T> {
  if (!isObject(input)) {
    throw new Error('A capability is an object');
  }
  const kind = field(input, 'kind');
  if (kind === 'unknown') {
    return { kind };
  }
  if (kind !== 'known') {
    throw new Error('A capability is known or unknown');
  }
  return { kind, value: parse(field(input, 'value')) };
}

function boundedList<T>(input: unknown, max: number, parse: (value: unknown) => T): readonly T[] {
  if (!Array.isArray(input) || input.length > max) {
    throw new Error('A capability list is bounded');
  }
  const listed: readonly unknown[] = input;
  return listed.map(parse);
}

function finite(input: unknown): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || Math.abs(input) > 100_000) {
    throw new Error('An axis value is a finite number');
  }
  return input;
}

export function parseAxisCapability(input: unknown): AxisCapability {
  if (!isObject(input)) {
    throw new Error('An axis is an object');
  }
  const tag = field(input, 'tag');
  if (typeof tag !== 'string' || !isAxisTag(tag)) {
    throw new Error('An axis has a four-letter tag');
  }
  const min = finite(field(input, 'min'));
  const max = finite(field(input, 'max'));
  const fallback = finite(field(input, 'default'));
  if (min > max || fallback < min || fallback > max) {
    throw new Error('An axis default lies in its range');
  }
  return { tag, min, max, default: fallback };
}

function featureTag(input: unknown): string {
  if (typeof input !== 'string' || !/^[A-Za-z0-9 ]{4}$/.test(input)) {
    throw new Error('A feature is a four-character tag');
  }
  return input;
}

function subsetName(input: unknown): string {
  if (typeof input !== 'string' || !/^[a-z][a-z0-9-]{0,40}$/.test(input)) {
    throw new Error('A character set is a short lowercase name');
  }
  return input;
}

function span(input: unknown): CharacterSpan {
  if (!isObject(input)) {
    throw new Error('A character run is an object');
  }
  const first = field(input, 'first');
  const last = field(input, 'last');
  if (typeof first !== 'number' || typeof last !== 'number' || !Number.isSafeInteger(first) || !Number.isSafeInteger(last)) {
    throw new Error('A character run is whole code points');
  }
  if (first < 0 || first > last || last > CAPABILITY_LIMITS.codePointMax) {
    throw new Error('A character run lies in Unicode, low to high');
  }
  return { first, last };
}

export function parseFontCapabilities(input: unknown): FontCapabilities {
  if (!isObject(input)) {
    throw new Error('Capabilities are an object');
  }
  return {
    subsets: knownOf(field(input, 'subsets'), (value) => boundedList(value, CAPABILITY_LIMITS.subsetsMax, subsetName)),
    axes: knownOf(field(input, 'axes'), (value) => boundedList(value, CAPABILITY_LIMITS.axesMax, parseAxisCapability)),
    features: knownOf(field(input, 'features'), (value) => boundedList(value, CAPABILITY_LIMITS.featuresMax, featureTag)),
    characters: knownOf(field(input, 'characters'), (value) => boundedList(value, CAPABILITY_LIMITS.spansMax, span)),
  };
}

/** Runs of characters merged into the fewest sorted runs; adjacent runs join. Bounded by `spansMax`. */
export function mergedSpans(spans: readonly CharacterSpan[]): readonly CharacterSpan[] {
  const sorted = [...spans].sort((first, second) => first.first - second.first);
  const merged: CharacterSpan[] = [];
  for (const each of sorted) {
    const last = merged.at(-1);
    if (last !== undefined && each.first <= last.last + 1) {
      merged[merged.length - 1] = { first: last.first, last: Math.max(last.last, each.last) };
    } else if (merged.length < CAPABILITY_LIMITS.spansMax) {
      merged.push(each);
    }
  }
  assert(merged.length <= CAPABILITY_LIMITS.spansMax, 'Merged runs are bounded');
  return merged;
}

/** How many of the characters from `first` to `last` the runs map. */
export function mappedIn(spans: readonly CharacterSpan[], first: number, last: number): number {
  assert(first <= last, 'A range runs low to high');
  let count = 0;
  for (const each of spans) {
    const low = Math.max(first, each.first);
    const high = Math.min(last, each.last);
    if (low <= high) {
      count += high - low + 1;
    }
  }
  return count;
}

/**
 * Fontsource's description of a family's variable axes (`GET https://api.fontsource.org/v1/variable/{id}`):
 * `{ family, axes: { wght: { default: "400", min: "100", max: "900", step: "1" } } }`, numbers as strings. A static
 * family answers 404. Refused (undefined) when it is not that shape.
 */
export function parseFontsourceAxes(input: unknown): readonly AxisCapability[] | undefined {
  const axes = isObject(input) ? field(input, 'axes') : undefined;
  if (!isObject(axes)) {
    return undefined;
  }
  const entries = Object.entries(axes);
  if (entries.length > CAPABILITY_LIMITS.axesMax) {
    return undefined;
  }
  const parsed: AxisCapability[] = [];
  for (const [tag, value] of entries) {
    if (!isObject(value)) {
      return undefined;
    }
    const numbers = ['min', 'max', 'default'].map((key) => {
      const raw = field(value, key);
      return typeof raw === 'string' && /^-?\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : typeof raw === 'number' ? raw : Number.NaN;
    });
    try {
      parsed.push(parseAxisCapability({ tag, min: numbers[0], max: numbers[1], default: numbers[2] }));
    } catch {
      return undefined;
    }
  }
  return parsed;
}

export function isNetworkCatalog(value: string): value is NetworkCatalog {
  return NETWORK_CATALOGS.some((each) => each === value);
}
