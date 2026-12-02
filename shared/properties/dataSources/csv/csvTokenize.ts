// The tokenizer: text in, records of fields out, each field with its exact source text.
//
// RFC 4180, with the leniency real exports need:
//   - a field that starts with `"` is quoted: delimiters and line breaks inside it are data, and
//     `""` is one quote. A quote is only an opening quote at the very start of a field;
//   - line breaks are LF, CRLF or a lone CR (old Mac exports), freely mixed;
//   - text after a closing quote (`"abc"def`) is kept as part of the value, as Excel does, and
//     reported as a notice; a quote inside a bare field (`5'10"`) is kept as a character;
//   - a quote still open at the end of the file is the one structural error: everything after it
//     would otherwise silently become one cell;
//   - `#` means nothing: a line starting with it is data.
//
// The source-text guarantee: the `raw` of a record's fields joined by the delimiter, followed by
// its terminator, is exactly the slice of text the record came from. csvWrite.ts relies on it to
// write untouched lines back byte for byte.

import { assert } from '../../../core/assert';
import { err, ok, type Result } from '../../../core/result';
import { csvProblem } from './csvProblems';
import type { CsvField, CsvNotice, CsvPosition, CsvProblem, CsvRecord, CsvTerminator } from './csvTypes';

const QUOTE = 0x22;
const LF = 0x0a;
const CR = 0x0d;

export interface TokenizeLimits {
  readonly columnsMax: number;
  readonly cellCharsMax: number;
  /** Records that are not empty lines. */
  readonly recordsMax: number;
  readonly blankLinesMax: number;
}

/**
 * `complete` reads a whole file and fails on any problem. `sample` reads a prefix to guess a
 * delimiter: it stops quietly at the first problem or at `recordsMax`, and drops a record that
 * the cut left unfinished.
 */
export type TokenizeEnding = 'complete' | 'sample';

export interface Tokenized {
  readonly records: readonly CsvRecord[];
  readonly notices: readonly CsvNotice[];
}

/** An empty line: one bare field with no text. A quoted empty field (`""`) is not blank. */
export function isBlankRecord(record: CsvRecord): boolean {
  const first = record.fields[0];
  if (record.fields.length === 1 && first !== undefined) {
    return first.raw === '';
  }
  return false;
}

export function tokenizeCsv(
  text: string,
  options: { readonly delimiter: string; readonly limits: TokenizeLimits; readonly ending: TokenizeEnding },
): Result<Tokenized, CsvProblem> {
  assert(options.delimiter.length === 1, 'tokenizeCsv: a delimiter is one character');
  assert(options.delimiter !== '"', 'tokenizeCsv: the quote cannot be the delimiter');
  const source: Source = { text, delimiter: options.delimiter.charCodeAt(0) };
  const records: CsvRecord[] = [];
  const notices: CsvNotice[] = [];
  let cursor: Cursor = { position: 0, line: 1 };
  let filled = 0;
  let blank = 0;
  // Every record consumes at least one character, so there are at most `text.length` of them.
  for (let passes = 0; cursor.position < text.length; passes += 1) {
    assert(passes <= text.length, 'tokenizeCsv: every record consumes text');
    const read = readRecord(source, cursor, options.limits);
    if (!read.ok) {
      return options.ending === 'sample' ? ok({ records, notices }) : read;
    }
    assert(read.value.cursor.position > cursor.position, 'tokenizeCsv: a record consumed text');
    cursor = read.value.cursor;
    notices.push(...read.value.notices);
    if (isBlankRecord(read.value.record)) {
      blank += 1;
    } else {
      filled += 1;
    }
    if (filled > options.limits.recordsMax) {
      return options.ending === 'sample' ? ok({ records, notices }) : err(csvProblem('rows-over-limit', undefined));
    }
    if (blank > options.limits.blankLinesMax) {
      return options.ending === 'sample' ? ok({ records, notices }) : err(csvProblem('blank-lines-over-limit', undefined));
    }
    records.push(read.value.record);
  }
  assert(cursor.position === text.length, 'tokenizeCsv: the whole text is read');
  return ok({ records, notices });
}

interface Source {
  readonly text: string;
  readonly delimiter: number;
}

/** Where reading stands: the next character, and the 1-based line it is on. */
interface Cursor {
  readonly position: number;
  readonly line: number;
}

interface FieldRead {
  readonly field: CsvField;
  readonly cursor: Cursor;
  readonly notice: CsvNotice | undefined;
}

// One record: fields until a line break or the end of the text.
function readRecord(
  source: Source,
  start: Cursor,
  limits: TokenizeLimits,
): Result<{ readonly record: CsvRecord; readonly cursor: Cursor; readonly notices: readonly CsvNotice[] }, CsvProblem> {
  const fields: CsvField[] = [];
  const notices: CsvNotice[] = [];
  let cursor = start;
  // A record has at most columnsMax fields; one more is the failure.
  for (let index = 0; index <= limits.columnsMax; index += 1) {
    const at = { line: cursor.line, field: index + 1 };
    const read = source.text.charCodeAt(cursor.position) === QUOTE ? readQuoted(source, cursor, at) : readBare(source, cursor, at);
    if (!read.ok) {
      return read;
    }
    if (read.value.field.value.length > limits.cellCharsMax) {
      return err(csvProblem('cell-over-limit', at));
    }
    fields.push(read.value.field);
    if (read.value.notice !== undefined) {
      notices.push(read.value.notice);
    }
    if (fields.length > limits.columnsMax) {
      return err(csvProblem('columns-over-limit', { line: start.line, field: fields.length }));
    }
    cursor = read.value.cursor;
    if (source.text.charCodeAt(cursor.position) === source.delimiter) {
      cursor = { position: cursor.position + 1, line: cursor.line };
    } else {
      const ended = readTerminator(source, cursor);
      return ok({ record: { fields, terminator: ended.terminator, line: start.line }, cursor: ended.cursor, notices });
    }
  }
  return err(csvProblem('columns-over-limit', { line: start.line, field: limits.columnsMax + 1 }));
}

// The line break at the cursor and the cursor past it, or '' at the end of the text.
function readTerminator(source: Source, cursor: Cursor): { readonly terminator: CsvTerminator; readonly cursor: Cursor } {
  const code = source.text.charCodeAt(cursor.position);
  const line = cursor.line + 1;
  if (code === LF) {
    return { terminator: '\n', cursor: { position: cursor.position + 1, line } };
  }
  if (code === CR) {
    if (source.text.charCodeAt(cursor.position + 1) === LF) {
      return { terminator: '\r\n', cursor: { position: cursor.position + 2, line } };
    }
    return { terminator: '\r', cursor: { position: cursor.position + 1, line } };
  }
  assert(cursor.position >= source.text.length, 'readTerminator: a field ends at a delimiter, a line break or the end');
  return { terminator: '', cursor };
}

function isFieldEnd(source: Source, code: number): boolean {
  if (code === source.delimiter) {
    return true;
  }
  return code === LF || code === CR;
}

// A bare field: everything up to the delimiter, a line break or the end of the text.
function readBare(source: Source, cursor: Cursor, at: CsvPosition): Result<FieldRead, CsvProblem> {
  const { text } = source;
  let quoteSeen = false;
  let index = cursor.position;
  for (; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (isFieldEnd(source, code)) {
      break;
    }
    if (code === QUOTE) {
      quoteSeen = true;
    }
  }
  const raw = text.slice(cursor.position, index);
  assert(index >= cursor.position, 'readBare: reading moves forward');
  return ok({
    field: { value: raw, raw, quoted: false },
    cursor: { position: index, line: cursor.line },
    notice: quoteSeen ? { code: 'quote-in-field', at } : undefined,
  });
}

// A quoted field, from its opening quote to its closing one, plus any text a careless exporter
// left between the closing quote and the delimiter.
function readQuoted(source: Source, cursor: Cursor, at: CsvPosition): Result<FieldRead, CsvProblem> {
  const { text } = source;
  const start = cursor.position;
  assert(text.charCodeAt(start) === QUOTE, 'readQuoted: starts at a quote');
  const parts: string[] = [];
  let line = cursor.line;
  let segment = start + 1;
  let index = start + 1;
  let closed = false;
  for (; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === QUOTE) {
      if (text.charCodeAt(index + 1) === QUOTE) {
        parts.push(text.slice(segment, index + 1)); // Keeps one of the two quotes.
        index += 1;
        segment = index + 1;
        continue;
      }
      parts.push(text.slice(segment, index));
      closed = true;
      break;
    }
    if (code === LF) {
      line += 1;
    } else if (code === CR && text.charCodeAt(index + 1) !== LF) {
      line += 1;
    }
  }
  if (!closed) {
    return err(csvProblem('quote-unclosed', at));
  }
  index += 1; // Past the closing quote.
  const trailingStart = index;
  for (; index < text.length; index += 1) {
    if (isFieldEnd(source, text.charCodeAt(index))) {
      break;
    }
  }
  const stray = index > trailingStart;
  if (stray) {
    parts.push(text.slice(trailingStart, index));
  }
  return ok({
    field: { value: parts.join(''), raw: text.slice(start, index), quoted: true },
    cursor: { position: index, line },
    notice: stray ? { code: 'quote-stray', at } : undefined,
  });
}
