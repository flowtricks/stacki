// The kinds of value an astro.config option takes, as the Config screen edits them, and the checks a value passes
// before anything is written. Each kind is a subset of what Astro's own schema accepts (derived from it by
// scripts/build/astroCatalogSource.mts), so a value this file accepts is one Astro accepts. A kind the screen
// cannot edit is `code`: shown as written, never rewritten.
import { toRecord } from '../../core/record';
import { CONFIG_OPTIONS_LIMITS } from './configOptionsLimits';
import { parseTextValue, type TextFormat } from './textFormats';

/** A value written plainly in astro.config: what the reader can see without running anything. */
export type ConfigLiteral = string | number | boolean | readonly ConfigLiteral[] | { readonly [key: string]: ConfigLiteral };

export type OptionType =
  | { readonly kind: 'boolean' }
  /** One of a few values; `true` and `false` may be among them (`build.sourcemap`). */
  | { readonly kind: 'choice'; readonly choices: readonly (string | boolean)[] }
  | { readonly kind: 'text' }
  | { readonly kind: 'number'; readonly min?: number; readonly max?: number; readonly integer?: true }
  /** A list of short texts. */
  | { readonly kind: 'list' }
  /** A list of whole numbers within `min`..`max`, each once (`image.breakpoints`: image widths in pixels). */
  | { readonly kind: 'numberList'; readonly min: number; readonly max: number }
  /** One text, or a list of them (`vite.build.cssTarget`): one item is written as text. */
  | { readonly kind: 'textOrList' }
  /** Text keys to text values (`vite.resolve.alias`, `i18n.fallback`). */
  | { readonly kind: 'map' }
  /**
   * A list of small objects whose values are texts of known fields, each optional (`image.remotePatterns`: protocol,
   * hostname, port, pathname). Each field names the format its text is checked against.
   */
  | { readonly kind: 'records'; readonly fields: readonly RecordField[] }
  /** What the screen does not edit: functions, objects of many shapes, unions. `shape` is the schema's type, for "More options". */
  | { readonly kind: 'code'; readonly shape: string };

export type OptionKind = OptionType['kind'];

/** One field of a `records` option's objects: its key and the format of its text. */
export interface RecordField {
  readonly key: string;
  readonly format: TextFormat;
}

/** One option as Astro's installed schema describes it (shared/properties/generated/astroConfigCatalog.ts). */
export interface SchemaOption {
  /** Its path in astro.config, dotted: `build.format`. */
  readonly path: string;
  readonly type: OptionType;
  /** Astro's own value when the config sets none; absent when Astro has none or it is not plain data. */
  readonly fallback?: ConfigLiteral;
  /** The Astro version that added it, from Astro's own documentation comments (`@version`). */
  readonly since?: string;
}

function isListOf(input: unknown): input is readonly unknown[] {
  return Array.isArray(input);
}

function plainRecord(input: unknown): Readonly<Record<string, unknown>> {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error('Expected an object of names and values');
  }
  return value;
}

function textList(input: unknown, format: TextFormat): readonly string[] {
  if (!isListOf(input)) {
    throw new Error('Expected a list');
  }
  if (input.length > CONFIG_OPTIONS_LIMITS.listItemsMax) {
    throw new Error('A list is too long');
  }
  const values = input.map((item) => parseTextValue(format, item));
  if (new Set(values).size !== values.length) {
    throw new Error('A list names each item once');
  }
  return values;
}

function numberValue(type: Extract<OptionType, { readonly kind: 'number' }>, input: unknown): number {
  if (typeof input !== 'number' || !Number.isFinite(input)) {
    throw new Error('Expected a number');
  }
  if (type.integer === true && !Number.isSafeInteger(input)) {
    throw new Error('Expected a whole number');
  }
  if (type.min !== undefined && input < type.min) {
    throw new Error('The number is too small');
  }
  if (type.max !== undefined && input > type.max) {
    throw new Error('The number is too large');
  }
  return input;
}

function mapValue(input: unknown, keyFormat: TextFormat, valueFormat: TextFormat): Readonly<Record<string, string>> {
  const entries = Object.entries(plainRecord(input));
  if (entries.length > CONFIG_OPTIONS_LIMITS.mapEntriesMax) {
    throw new Error('Too many entries');
  }
  const parsed = entries.map(([key, value]): [string, string] => {
    if (key.length === 0 || key.length > CONFIG_OPTIONS_LIMITS.keyCharsMax) {
      throw new Error('A key is short text');
    }
    return [parseTextValue(keyFormat, key), parseTextValue(valueFormat, value)];
  });
  return Object.fromEntries(parsed);
}

function numberList(input: unknown, type: Extract<OptionType, { readonly kind: 'numberList' }>): readonly number[] {
  if (!isListOf(input)) {
    throw new Error('Expected a list');
  }
  if (input.length > CONFIG_OPTIONS_LIMITS.listItemsMax) {
    throw new Error('A list is too long');
  }
  const values = input.map((item) => numberValue({ kind: 'number', min: type.min, max: type.max, integer: true }, item));
  if (new Set(values).size !== values.length) {
    throw new Error('A list names each item once');
  }
  return values;
}

/**
 * A list of objects holding only `fields`, each a text of its field's format, each object with at least one field and
 * each object once. The order of an object's keys follows `fields`, so what is written reads the same every time.
 */
function recordList(input: unknown, fields: readonly RecordField[]): readonly Readonly<Record<string, string>>[] {
  if (!isListOf(input)) {
    throw new Error('Expected a list');
  }
  if (input.length > CONFIG_OPTIONS_LIMITS.listItemsMax) {
    throw new Error('A list is too long');
  }
  const records = input.map((item) => {
    const entries = Object.entries(plainRecord(item));
    for (const [key] of entries) {
      if (!fields.some((field) => field.key === key)) {
        throw new Error(`Unknown field: ${key.slice(0, CONFIG_OPTIONS_LIMITS.keyCharsMax)}`);
      }
    }
    const parsed = fields.flatMap((field) => {
      const found = entries.find(([key]) => key === field.key);
      return found === undefined ? [] : [[field.key, parseTextValue(field.format, found[1])] as const];
    });
    if (parsed.length === 0) {
      throw new Error('Each item names at least one field');
    }
    return Object.fromEntries(parsed);
  });
  if (new Set(records.map((record) => JSON.stringify(record))).size !== records.length) {
    throw new Error('A list names each item once');
  }
  return records;
}

/** The formats one option's texts are checked against: its keys (a map) and its values. */
export interface OptionFormats {
  readonly key: TextFormat;
  readonly value: TextFormat;
}

/** A value of `type`, checked against its formats and the screen's bounds. Throws otherwise. */
export function parseTypedValue(type: OptionType, formats: OptionFormats, input: unknown): ConfigLiteral {
  switch (type.kind) {
    case 'boolean':
      if (typeof input !== 'boolean') {
        throw new Error('Expected on or off');
      }
      return input;
    case 'choice': {
      const found = type.choices.find((choice) => choice === input);
      if (found === undefined) {
        throw new Error('Not one of the choices');
      }
      return found;
    }
    case 'text':
      return parseTextValue(formats.value, input);
    case 'number':
      return numberValue(type, input);
    case 'list':
      return textList(input, formats.value);
    case 'numberList':
      return numberList(input, type);
    case 'textOrList':
      return typeof input === 'string' ? parseTextValue(formats.value, input) : textList(input, formats.value);
    case 'map':
      return mapValue(input, formats.key, formats.value);
    case 'records':
      return recordList(input, type.fields);
    case 'code':
      throw new Error('This option is changed as code');
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/** The schema's type in a few words, for an option without curated words ("More options"). */
export function typeShape(type: OptionType): string {
  switch (type.kind) {
    case 'boolean':
      return 'boolean';
    case 'choice':
      return type.choices.map((choice) => (typeof choice === 'string' ? `'${choice}'` : String(choice))).join(' | ');
    case 'text':
      return 'string';
    case 'number':
      return 'number';
    case 'list':
      return 'string[]';
    case 'numberList':
      return 'number[]';
    case 'textOrList':
      return 'string | string[]';
    case 'map':
      return 'Record<string, string>';
    case 'records':
      return `{ ${type.fields.map((field) => `${field.key}?: string`).join('; ')} }[]`;
    case 'code':
      return type.shape;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}
