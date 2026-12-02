// The text of `src/loaders/table-file.ts`, the file Stacki writes into a project so the built
// site reads CSV and TSV files the way Stacki does — with no dependency but Astro, and no Stacki.
//
// Astro facts this text relies on (docs/cms-sources-astro-facts.md, stage S0, Astro 5–7):
//   - file() swallows a parser error and builds an empty collection, so `tableFile` wraps it and
//     rethrows after load; spreading file()'s loader keeps Stacki's `kind: 'file'` recognition;
//   - empty cells are left out of each row, because `.optional()` refuses "" but accepts absent;
//   - every row carries `id` (the address column's slug), since file() skips a row with neither
//     `id` nor `slug`; the generated schema imports `z` from 'astro/zod'.
//
// It is a second implementation of the reading half of this codec (tokenizer, limits, column
// names, field keys, slugs, entries), written as plain strict TypeScript. It is not generated
// from the codec's modules because those import shared helpers a project does not have, and
// because the file must stay small and readable for the person who owns it. The two are held
// together by test/shared/properties/dataSources/csv/csvLoaderParity.test.ts, which runs both
// on the whole corpus and on seeded random text and requires the same columns, rows, entries and
// problems; and its size by CSV_LIMITS.loaderSourceBytesMax.
//
// Writing this into a project, recognising it later and updating it while unchanged belong to
// the stage that adds the CSV source (S2); this module only owns the text.
//
// The template avoids backticks and `${` so it can sit in String.raw unchanged.

/** Bumped whenever the text below changes in a way an existing project file should receive. */
export const CSV_LOADER_VERSION = 1;

export const CSV_LOADER_PATH = 'src/loaders/table-file.ts';

export const CSV_LOADER_SOURCE = String.raw`// stacki:source csv-file v1. Written by Stacki; safe to edit.
// Reads CSV and TSV files for Astro's file() loader. This file is yours: edit it freely.
// Stacki only updates it while it is unchanged. It needs nothing but Astro.

import { file } from 'astro/loaders';
import { z } from 'astro/zod';

export type TableDelimiter = 'comma' | 'semicolon' | 'tab' | 'pipe';
export type TableHeader = 'first-row' | 'none';

export interface TableReadOptions {
  readonly delimiter: TableDelimiter;
  readonly header?: TableHeader;
}

export interface TableParserOptions extends TableReadOptions {
  /** The column whose values become each entry's id (as a slug). */
  readonly idColumn: string;
}

export interface Table {
  readonly columns: readonly string[];
  readonly rows: readonly { readonly cells: readonly string[]; readonly line: number }[];
}

// The same limits Stacki enforces, so a file that opens in Stacki builds, and the other way round.
const LIMITS = { bytesMax: 8388608, rowsMax: 5000, columnsMax: 64, cellCharsMax: 10000, headerCharsMax: 128, blankLinesMax: 1000 };

const MESSAGES = {
  'bytes-over-limit': () => 'This file is larger than 8 MB.',
  'rows-over-limit': () => 'This file has more than 5,000 rows.',
  'columns-over-limit': (line: number) => 'Line ' + line + ' has more than 64 columns.',
  'cell-over-limit': (line: number) => 'A cell on line ' + line + ' is longer than 10,000 characters.',
  'header-over-limit': (line: number) => 'A column name on line ' + line + ' is longer than 128 characters.',
  'blank-lines-over-limit': () => 'This file has more than 1,000 empty lines.',
  'quote-unclosed': (line: number) => 'A quote opened on line ' + line + ' is never closed.',
  'id-column-missing': () => 'The column used for page addresses is not in this file.',
  'id-empty': (line: number) => 'The row on line ' + line + ' has no page address.',
  'id-duplicate': (line: number) => 'The row on line ' + line + ' has the same page address as an earlier row.',
};

export type TableProblemCode = keyof typeof MESSAGES;

export class TableFileError extends Error {
  readonly code: TableProblemCode;
  readonly line: number;

  constructor(code: TableProblemCode, line: number) {
    super(MESSAGES[code](line));
    this.name = 'TableFileError';
    this.code = code;
    this.line = line;
  }
}

const DELIMITERS: Record<TableDelimiter, number> = { comma: 44, semicolon: 59, tab: 9, pipe: 124 };
const QUOTE = 34;
const LF = 10;
const CR = 13;

interface Line {
  readonly cells: string[];
  readonly line: number;
  readonly blank: boolean;
}

/** The columns and rows of a CSV or TSV text. Throws TableFileError on a file it cannot read. */
export function readTable(text: string, options: TableReadOptions): Table {
  if (utf8Length(text) > LIMITS.bytesMax) {
    throw new TableFileError('bytes-over-limit', 0);
  }
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const header = options.header !== 'none';
  const lines = tokenize(body, DELIMITERS[options.delimiter], LIMITS.rowsMax + (header ? 1 : 0));
  const first = header ? lines.findIndex((line) => !line.blank) : -1;
  const headerLine = lines[first];
  let columns: string[];
  if (headerLine === undefined) {
    let widest = 0;
    for (const line of lines) {
      widest = line.blank ? widest : Math.max(widest, line.cells.length);
    }
    columns = Array.from({ length: widest }, (_, index) => 'Column ' + (index + 1));
  } else {
    for (const cell of headerLine.cells) {
      if (cell.trim().length > LIMITS.headerCharsMax) {
        throw new TableFileError('header-over-limit', headerLine.line);
      }
    }
    columns = columnNames(headerLine.cells);
  }
  const rows = lines.filter((line, index) => index !== first && !line.blank).map((line) => ({ cells: line.cells, line: line.line }));
  return { columns, rows };
}

function utf8Length(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && (text.charCodeAt(index + 1) & 0xfc00) === 0xdc00) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

// RFC 4180 with Excel's leniency: a quote opens a field only at its start, text after a closing
// quote is kept, LF, CRLF and CR all end a line, and a quote left open is an error.
function tokenize(text: string, delimiter: number, recordsMax: number): Line[] {
  const lines: Line[] = [];
  let position = 0;
  let line = 1;
  let filled = 0;
  let blanks = 0;
  while (position < text.length) {
    const start = line;
    const cells: string[] = [];
    let firstRaw = '';
    for (;;) {
      const fieldLine = line;
      const fieldStart = position;
      let value = '';
      if (text.charCodeAt(position) === QUOTE) {
        let segment = position + 1;
        let index = position + 1;
        let closed = false;
        for (; index < text.length; index += 1) {
          const code = text.charCodeAt(index);
          if (code === QUOTE) {
            if (text.charCodeAt(index + 1) === QUOTE) {
              value += text.slice(segment, index + 1);
              index += 1;
              segment = index + 1;
              continue;
            }
            value += text.slice(segment, index);
            closed = true;
            break;
          }
          if (code === LF || (code === CR && text.charCodeAt(index + 1) !== LF)) {
            line += 1;
          }
        }
        if (!closed) {
          throw new TableFileError('quote-unclosed', fieldLine);
        }
        index += 1;
        const tail = index;
        while (index < text.length && !isEnd(text.charCodeAt(index), delimiter)) {
          index += 1;
        }
        value += text.slice(tail, index);
        position = index;
      } else {
        let index = position;
        while (index < text.length && !isEnd(text.charCodeAt(index), delimiter)) {
          index += 1;
        }
        value = text.slice(position, index);
        position = index;
      }
      if (value.length > LIMITS.cellCharsMax) {
        throw new TableFileError('cell-over-limit', fieldLine);
      }
      if (cells.length === 0) {
        firstRaw = text.slice(fieldStart, position);
      }
      cells.push(value);
      if (cells.length > LIMITS.columnsMax) {
        throw new TableFileError('columns-over-limit', start);
      }
      if (text.charCodeAt(position) !== delimiter) {
        break;
      }
      position += 1;
    }
    const code = text.charCodeAt(position);
    if (code === LF || code === CR) {
      position += code === CR && text.charCodeAt(position + 1) === LF ? 2 : 1;
      line += 1;
    }
    const blank = cells.length === 1 && firstRaw === '';
    if (blank) {
      blanks += 1;
    } else {
      filled += 1;
    }
    if (filled > recordsMax) {
      throw new TableFileError('rows-over-limit', 0);
    }
    if (blanks > LIMITS.blankLinesMax) {
      throw new TableFileError('blank-lines-over-limit', 0);
    }
    lines.push({ cells, line: start, blank });
  }
  return lines;
}

function isEnd(code: number, delimiter: number): boolean {
  return code === delimiter || code === LF || code === CR;
}

// Trimmed header cells; an empty one is "Column n" and a repeat is "Name 2", never taking a name
// another header cell wrote.
function columnNames(headers: readonly string[]): string[] {
  const written = new Set(headers.map((header) => header.trim()).filter((name) => name !== ''));
  const taken = new Set<string>();
  return headers.map((header, index) => {
    const trimmed = header.trim();
    const wanted = trimmed === '' ? 'Column ' + (index + 1) : trimmed;
    const own = trimmed === wanted;
    let name = wanted;
    if (taken.has(name) || (!own && written.has(name))) {
      for (let suffix = 2; suffix <= LIMITS.columnsMax * 2 + 2; suffix += 1) {
        name = wanted + ' ' + suffix;
        if (!taken.has(name) && !written.has(name)) {
          break;
        }
      }
    }
    taken.add(name);
    return name;
  });
}

/** camelCase of a column name, the key its values are stored under. */
export function fieldKeyOf(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');
  const key = words.map((word, index) => (index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())).join('');
  if (key === '') {
    return 'column';
  }
  return /^\p{N}/u.test(key) ? 'column' + key : key;
}

export function fieldKeys(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const base = fieldKeyOf(name);
    let key = base;
    for (let suffix = 2; taken.has(key) && suffix <= LIMITS.columnsMax + 1; suffix += 1) {
      key = base + suffix;
    }
    taken.add(key);
    return key;
  });
}

export function slugOf(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** Entries for Astro: an id from the address column, and every non-empty cell under its field key. */
export function tableEntries(table: Table, idColumn: string): { id: string; data: Record<string, string> }[] {
  const idIndex = table.columns.indexOf(idColumn);
  if (idIndex === -1) {
    throw new TableFileError('id-column-missing', 0);
  }
  const keys = fieldKeys(table.columns);
  const seen = new Set<string>();
  return table.rows.map((row) => {
    const id = slugOf(row.cells[idIndex] ?? '');
    if (id === '') {
      throw new TableFileError('id-empty', row.line);
    }
    if (seen.has(id)) {
      throw new TableFileError('id-duplicate', row.line);
    }
    seen.add(id);
    const data: Record<string, string> = {};
    keys.forEach((key, index) => {
      const value = row.cells[index] ?? '';
      if (value !== '') {
        data[key] = value;
      }
    });
    return { id, data };
  });
}

/**
 * The collection loader: tableFile('src/data/team.csv', { delimiter: 'comma', idColumn: 'slug' }).
 * Astro's file() only logs a parser error and builds an empty collection; this rethrows it, so a
 * broken file fails the build instead of publishing a page with no rows.
 */
export function tableFile(fileName: string, options: TableParserOptions) {
  const parse = tableParser(options);
  let failure: unknown;
  const inner = file(fileName, {
    parser: (text: string) => {
      failure = undefined;
      try {
        return parse(text);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  });
  // The spread keeps file()'s own properties, so Stacki still reads this as a file collection.
  return {
    ...inner,
    source: sourceOf(options),
    load: async (context: Parameters<typeof inner.load>[0]) => {
      await inner.load(context);
      if (failure !== undefined) {
        throw failure;
      }
    },
  };
}

/** The parser alone, for file('src/data/team.csv', { parser: tableParser({ ... }) }). */
export function tableParser(options: TableParserOptions) {
  const parse = (text: string): Record<string, unknown>[] =>
    tableEntries(readTable(text, options), options.idColumn).map((entry) => ({ ...entry.data, id: entry.id }));
  return Object.assign(parse, { source: sourceOf(options) });
}

// Lets Stacki tell its own loader from any other when it reads content.config.ts. Plain data only.
function sourceOf(options: TableParserOptions) {
  return { stacki: 1, kind: 'csv-file', delimiter: options.delimiter, idColumn: options.idColumn, header: options.header ?? 'first-row' };
}

// Column types for the schema. Every cell is text; these read it as the value it stands for, and
// a cell that is not one fails the build with the column's name. Empty cells never reach them:
// the parser leaves them out, so a column with empty cells is written .optional().
export const csvNumber = z
  .string()
  .regex(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/, { message: 'Expected a number like 12 or 3.5' })
  .transform((value) => Number(value));
export const csvBoolean = z
  .string()
  .regex(/^(?:true|false|yes|no|1|0)$/i, { message: 'Expected true, false, yes, no, 1 or 0' })
  .transform((value) => csvBooleanValue(value) === true);
export const csvImage = z.string().regex(/^\S+\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]\S*)?$/i, { message: 'Expected an image path' });

/** A number only when it reads back as the same text: "007" and "1e3" stay text. */
export function csvNumberValue(value: string): number | undefined {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)) {
    return undefined;
  }
  const number = Number(value);
  return String(number) === value ? number : undefined;
}

/** true/false/yes/no in any case, and 1/0. Never JavaScript truthiness: "false" is false. */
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
`;
