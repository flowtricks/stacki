// Guessing what a column holds, so the CMS can offer the right field — never so the data changes.
//
// Every CSV value is text, and stays text on disk. A guess only picks the field a column starts
// as; the person can change it. The guesses are deliberately strict, because a wrong "number"
// is lossy: `007` is a code, `1e3` is a model name, `1.50` is a price written with its cents.
// A column is a number only when every value is a plain decimal that reads back as the same
// text (String(Number(v)) === v), so converting it and writing it out again changes nothing.
//
// Column → field (the data-source plan's mapping):
//
//   number     every value is a plain decimal that round-trips         → Number
//   boolean    every value is true/false/yes/no (any case), or 1/0     → Switch
//              mixed with those words; a column of only 1 and 0 is a number
//   date       every value is an ISO date (2026-12-01), optionally     → Date
//              with a time
//   image      every value is an http(s) link ending in an image file  → Image (link)
//   link       every value is an http(s) link                         → Link
//   long-text  values average more than longTextCharsMin characters   → Long text
//   text       anything else                                          → Text
//   empty      no values at all                                       → Text
//
// A column with any empty value is optional.

import { assert } from '../../../core/assert';
import { CSV_LIMITS } from './csvLimits';

export const CSV_COLUMN_TYPES = ['number', 'boolean', 'date', 'image', 'link', 'long-text', 'text', 'empty'] as const;
export type CsvColumnType = (typeof CSV_COLUMN_TYPES)[number];

export interface CsvColumnGuess {
  readonly type: CsvColumnType;
  readonly optional: boolean;
}

/** The field kind and zod expression the generated schema uses for each column type. */
export const CSV_COLUMN_FIELDS = {
  number: { field: 'number', schema: 'csvNumber' },
  boolean: { field: 'switch', schema: 'csvBoolean' },
  date: { field: 'date', schema: 'z.coerce.date()' },
  image: { field: 'image', schema: 'z.string().url()' },
  link: { field: 'link', schema: 'z.string().url()' },
  'long-text': { field: 'long-text', schema: 'z.string()' },
  text: { field: 'text', schema: 'z.string()' },
  empty: { field: 'text', schema: 'z.string()' },
} as const satisfies Record<CsvColumnType, { readonly field: string; readonly schema: string }>;

const PLAIN_DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const IMAGE_PATH = /\.(?:avif|gif|jpe?g|png|svg|webp)$/i;

/** The type a column's values suggest. Reads at most typeSampleValuesMax non-empty values. */
export function guessCsvColumnType(values: readonly string[]): CsvColumnGuess {
  const optional = values.some((value) => value.trim() === '');
  const sample: string[] = [];
  for (const value of values) {
    if (sample.length >= CSV_LIMITS.typeSampleValuesMax) {
      break;
    }
    if (value.trim() !== '') {
      sample.push(value);
    }
  }
  assert(sample.length <= CSV_LIMITS.typeSampleValuesMax, 'guessCsvColumnType: the sample is bounded');
  return { type: typeOfSample(sample), optional };
}

function typeOfSample(sample: readonly string[]): CsvColumnType {
  if (sample.length === 0) {
    return 'empty';
  }
  if (sample.every((value) => csvNumberValue(value) !== undefined)) {
    return 'number';
  }
  if (sample.every((value) => csvBooleanValue(value) !== undefined)) {
    return 'boolean';
  }
  if (sample.every(isIsoDate)) {
    return 'date';
  }
  if (sample.every(isWebLink)) {
    return sample.every((value) => IMAGE_PATH.test(new URL(value).pathname)) ? 'image' : 'link';
  }
  const characters = sample.reduce((total, value) => total + value.length, 0);
  return Math.floor(characters / sample.length) > CSV_LIMITS.longTextCharsMin ? 'long-text' : 'text';
}

/** The number a value is, only when writing that number back gives the same text. */
export function csvNumberValue(value: string): number | undefined {
  if (!PLAIN_DECIMAL.test(value)) {
    return undefined;
  }
  const number = Number(value);
  return String(number) === value ? number : undefined;
}

/** true/false/yes/no in any case, and 1/0. Anything else, including "", is no boolean. */
export function csvBooleanValue(value: string): boolean | undefined {
  const word = value.toLowerCase(); // Not trimmed: " 1" is text, as it is for numbers.
  if (word === 'true' || word === 'yes' || word === '1') {
    return true;
  }
  if (word === 'false' || word === 'no' || word === '0') {
    return false;
  }
  return undefined;
}

function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  // Rejects 2026-02-30: the calendar has to agree with the digits.
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isWebLink(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) {
    return false;
  }
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}
