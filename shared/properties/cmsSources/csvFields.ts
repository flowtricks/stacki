// A spreadsheet column's field type in a CSV source: what the person picks in the Add source dialog, the zod the
// generated schema writes for it, and how one cell's text becomes the value the CMS edits (and back). Every cell is
// text on disk and stays text: a type only decides the schema and the editor. Shared by Desktop main, Studio's
// server and the renderer.
//
// The number, true/false and image types are the loader file's own helpers (csvLoaderSource.ts: csvNumber,
// csvBoolean, csvImage). Stacki tells them apart in the JSON Schema its config reader makes by their regular
// expressions, which this file states once and the parity test pins against the loader text.
import { assert } from '../../core/assert';
import { csvBooleanValue, csvNumberValue, type CsvColumnType } from '../dataSources/csv/csvColumnTypes';

export const CSV_FIELD_TYPES = ['text', 'long-text', 'number', 'boolean', 'date', 'link', 'image'] as const;
export type CsvFieldType = (typeof CSV_FIELD_TYPES)[number];

/** The loader helpers a field type's schema uses; imported from the loader file next to `tableFile`. */
export type CsvSchemaHelper = 'csvNumber' | 'csvBoolean' | 'csvImage';

/** The zod expression each type writes, before `.optional()`, and the loader helper it needs. */
export const CSV_FIELD_SCHEMA = {
  text: { code: 'z.string()', helper: undefined },
  'long-text': { code: 'z.string()', helper: undefined },
  number: { code: 'csvNumber', helper: 'csvNumber' },
  boolean: { code: 'csvBoolean', helper: 'csvBoolean' },
  date: { code: 'z.coerce.date()', helper: undefined },
  link: { code: 'z.string().url()', helper: undefined },
  image: { code: 'csvImage', helper: 'csvImage' },
} as const satisfies Record<CsvFieldType, { readonly code: string; readonly helper: CsvSchemaHelper | undefined }>;

/** The regular expressions the loader's helpers check, as JSON Schema writes them (`pattern`). */
export const CSV_SCHEMA_PATTERNS = {
  number: String.raw`^-?(?:0|[1-9]\d*)(?:\.\d+)?$`,
  boolean: String.raw`^(?:true|false|yes|no|1|0)$`,
  image: String.raw`^\S+\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]\S*)?$`,
} as const satisfies Record<'number' | 'boolean' | 'image', string>;

export function isCsvFieldType(input: unknown): input is CsvFieldType {
  return typeof input === 'string' && CSV_FIELD_TYPES.some((type) => type === input);
}

/** The field type a codec guess starts as; the person can change it. */
export function fieldTypeOfGuess(guess: CsvColumnType): CsvFieldType {
  switch (guess) {
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    case 'image':
      return 'image';
    case 'link':
      return 'link';
    case 'long-text':
      return 'long-text';
    case 'text':
    case 'empty':
      return 'text';
    default: {
      const exhaustive: never = guess;
      return exhaustive;
    }
  }
}

/** The field type a schema node of a CSV source stands for, from the helper's pattern; undefined for any other. */
export function csvFieldTypeOfPattern(pattern: unknown): CsvFieldType | undefined {
  if (pattern === CSV_SCHEMA_PATTERNS.number) {
    return 'number';
  }
  if (pattern === CSV_SCHEMA_PATTERNS.boolean) {
    return 'boolean';
  }
  return pattern === CSV_SCHEMA_PATTERNS.image ? 'image' : undefined;
}

/**
 * A cell's text as the value the CMS edits: a number or true/false where the field is one and the text reads as
 * one, the text itself otherwise (the build then names the cell). An empty cell is no value.
 */
export function cellValue(text: string, kind: 'number' | 'boolean' | 'text'): string | number | boolean | undefined {
  if (text === '') {
    return undefined;
  }
  if (kind === 'number') {
    return csvNumberValue(text) ?? text;
  }
  if (kind === 'boolean') {
    return csvBooleanValue(text) ?? text;
  }
  return text;
}

/**
 * A value written to a cell as text. A true/false keeps the words the cell already used (yes/no, 1/0, any case), so
 * switching one value never rewrites a column's style. Absence is the empty cell.
 */
export function cellText(value: unknown, previous: string): string {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'boolean') {
    return booleanWord({ value, previous });
  }
  if (typeof value === 'number') {
    assert(Number.isFinite(value), 'A cell number is finite');
    return String(value);
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  // A list or a group has no cell form: the CMS offers no such field for a CSV source.
  throw new Error('This value does not fit in a spreadsheet cell.');
}

const BOOLEAN_WORDS = [
  ['true', 'false'],
  ['yes', 'no'],
  ['1', '0'],
] as const;

function booleanWord({ value, previous }: { readonly value: boolean; readonly previous: string }): string {
  const lower = previous.toLowerCase();
  const pair = BOOLEAN_WORDS.find((words) => words[0] === lower || words[1] === lower) ?? BOOLEAN_WORDS[0];
  const word = value ? pair[0] : pair[1];
  // The case the cell was written in: TRUE stays upper case, True keeps its capital.
  if (previous !== '' && previous === previous.toUpperCase() && previous !== previous.toLowerCase()) {
    return word.toUpperCase();
  }
  if (previous.length > 1 && previous.charAt(0) === previous.charAt(0).toUpperCase() && previous.slice(1) === previous.slice(1).toLowerCase()) {
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return word;
}
