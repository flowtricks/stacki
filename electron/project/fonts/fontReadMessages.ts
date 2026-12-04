// The messages between the Fonts service and its reading process (fontReader.ts, fontReadProcess.ts), parsed on
// both sides: a process that misbehaves can send anything, and what it sends is never trusted unchecked.
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { FONT_STYLES } from '../../../shared/properties/fonts/fontsContract';
import { FONT_FORMATS } from '../../../shared/properties/fonts/fontFormat';
import type { FontAxis } from '../../../shared/properties/fonts/fontsContract';
import { parseFontCapabilities } from '../../../shared/properties/fonts/fontCapabilities';
import type { FontMetadata, MetadataRead } from './fontMetadata';

export interface ReadRequest {
  readonly id: number;
  readonly bytes: Uint8Array;
}

export interface ReadReply {
  readonly id: number;
  readonly read: MetadataRead;
}

function field(input: object, key: string): unknown {
  return Reflect.get(input, key);
}

export function parseReadRequest(input: unknown): ReadRequest | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const id = field(input, 'id');
  const bytes = field(input, 'bytes');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || !(bytes instanceof Uint8Array) || bytes.length > FONT_LIMITS.fileBytesMax) {
    return undefined;
  }
  return { id, bytes };
}

function maybeText(input: unknown, max: number): string | undefined | false {
  if (input === undefined) {
    return undefined;
  }
  return typeof input === 'string' && input.length <= max ? input : false;
}

function axes(input: unknown): readonly FontAxis[] | undefined {
  if (!Array.isArray(input) || input.length > FONT_LIMITS.axesMax) {
    return undefined;
  }
  const values: readonly unknown[] = input;
  const parsed: FontAxis[] = [];
  for (const value of values) {
    if (typeof value !== 'object' || value === null) {
      return undefined;
    }
    const tag = field(value, 'tag');
    const min = field(value, 'min');
    const max = field(value, 'max');
    if (typeof tag !== 'string' || tag.length !== 4 || typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max)) {
      return undefined;
    }
    parsed.push({ tag, min, max });
  }
  return parsed;
}

/** The defaults, features and character runs a reply carries, each checked; undefined when any is odd. */
function parseExtra(metadata: object): Pick<FontMetadata, 'axisDefaults' | 'features' | 'characters'> | undefined {
  try {
    const capabilities = parseFontCapabilities({
      subsets: { kind: 'unknown' },
      axes: { kind: 'unknown' },
      features: { kind: 'known', value: field(metadata, 'features') },
      characters: { kind: 'known', value: field(metadata, 'characters') },
    });
    const defaults = field(metadata, 'axisDefaults');
    if (!Array.isArray(defaults) || defaults.length > FONT_LIMITS.axesMax) {
      return undefined;
    }
    const listed: readonly unknown[] = defaults;
    const axisDefaults = listed.map((each) => {
      const tag = typeof each === 'object' && each !== null ? field(each, 'tag') : undefined;
      const value = typeof each === 'object' && each !== null ? field(each, 'value') : undefined;
      if (typeof tag !== 'string' || tag.length !== 4 || typeof value !== 'number' || !Number.isFinite(value)) {
        throw new Error('An axis default is a tag and a number');
      }
      return { tag, value };
    });
    if (capabilities.features.kind !== 'known' || capabilities.characters.kind !== 'known') {
      return undefined;
    }
    return { axisDefaults, features: capabilities.features.value, characters: capabilities.characters.value };
  } catch {
    return undefined;
  }
}

function parseRead(input: unknown): MetadataRead | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const kind = field(input, 'kind');
  if (kind === 'collection' || kind === 'not-font' || kind === 'damaged') {
    return { kind };
  }
  const metadata = field(input, 'metadata');
  if (kind !== 'font' || typeof metadata !== 'object' || metadata === null) {
    return undefined;
  }
  const format = FONT_FORMATS.find((each) => each === field(metadata, 'format'));
  const style = FONT_STYLES.find((each) => each === field(metadata, 'style'));
  const family = maybeText(field(metadata, 'family'), FONT_LIMITS.nameCharsMax);
  const license = maybeText(field(metadata, 'license'), FONT_LIMITS.licenseCharsMax);
  const weight = field(metadata, 'weight');
  const read = axes(field(metadata, 'axes'));
  const weightOk = weight === undefined || (typeof weight === 'number' && Number.isSafeInteger(weight) && weight >= 1 && weight <= 1000);
  if (format === undefined || style === undefined || family === false || license === false || !weightOk || read === undefined) {
    return undefined;
  }
  const extra = parseExtra(metadata);
  if (extra === undefined) {
    return undefined;
  }
  return { kind: 'font', metadata: { format, style, family, license, weight: typeof weight === 'number' ? weight : undefined, axes: read, ...extra } };
}

export function parseReadReply(input: unknown): ReadReply | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const id = field(input, 'id');
  const read = parseRead(field(input, 'read'));
  return typeof id === 'number' && Number.isSafeInteger(id) && read !== undefined ? { id, read } : undefined;
}
