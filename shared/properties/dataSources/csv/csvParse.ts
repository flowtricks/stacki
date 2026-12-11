// Reading a CSV or TSV file into a table: the codec's entry point.
//
//   parseCsv(text, { delimiter: 'detect', header: 'first-row' })
//
// Expected failures (an unclosed quote, a file too large for one string) come back as a CsvProblem with
// where it is; nothing here throws for a file's content. What a strict reader would refuse but a
// person's file commonly does (ragged rows, a stray quote, renamed headers, mixed line endings)
// is read and reported as notices, never dropped.

import { assert } from '../../../core/assert';
import { PLATFORM_LIMITS } from '../../../core/limits';
import { ok, type Result } from '../../../core/result';
import { namedColumns, placeColumns } from './csvColumns';
import { detectCsvDelimiter } from './csvDelimiter';
import { isBlankRecord, tokenizeCsv } from './csvTokenize';
import {
  CSV_DELIMITER_CHARACTERS,
  type CsvColumn,
  type CsvDialect,
  type CsvLineEnding,
  type CsvNotice,
  type CsvParseOptions,
  type CsvProblem,
  type CsvRecord,
  type CsvRow,
  type ParsedTable,
} from './csvTypes';

const BOM = '﻿';

export function parseCsv(text: string, options: CsvParseOptions): Result<ParsedTable, CsvProblem> {
  const byteOrderMark = text.startsWith(BOM) ? 'utf8' : 'none';
  const body = byteOrderMark === 'utf8' ? text.slice(BOM.length) : text;
  const delimiter = options.delimiter === 'detect' ? detectCsvDelimiter(body) : options.delimiter;
  const tokenized = tokenizeCsv(body, { delimiter: CSV_DELIMITER_CHARACTERS[delimiter], recordsMax: PLATFORM_LIMITS.arrayLengthMax, ending: 'complete' });
  if (!tokenized.ok) {
    return tokenized;
  }
  const { records } = tokenized.value;
  const headerRecord = options.header === 'first-row' ? records.findIndex((record) => !isBlankRecord(record)) : -1;
  const header = headerRecord === -1 ? undefined : records[headerRecord];
  const columns = header === undefined ? placeColumns(widestRecord(records)) : namedColumns(header.fields.map((field) => field.value));
  const rows = dataRows(records, headerRecord);
  const table: ParsedTable = {
    dialect: dialectOf(records, { delimiter, byteOrderMark, header: options.header }),
    columns,
    rows,
    records,
    headerRecord: headerRecord === -1 ? undefined : headerRecord,
    notices: [...tokenized.value.notices, ...headerNotices(columns, header), ...raggedNotices(rows, columns.length), ...lineEndingNotices(records)],
  };
  return ok(table);
}

/** UTF-8 bytes the text encodes to, counted without encoding it. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && isLowSurrogate(text.charCodeAt(index + 1))) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3; // A lone surrogate encodes as U+FFFD, three bytes.
    }
  }
  return bytes;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function widestRecord(records: readonly CsvRecord[]): number {
  let widest = 0;
  for (const record of records) {
    if (!isBlankRecord(record)) {
      widest = Math.max(widest, record.fields.length);
    }
  }
  return widest;
}

function dataRows(records: readonly CsvRecord[], headerRecord: number): readonly CsvRow[] {
  const rows: CsvRow[] = [];
  records.forEach((record, index) => {
    if (index === headerRecord) {
      return;
    }
    if (isBlankRecord(record)) {
      return;
    }
    rows.push({ cells: record.fields.map((field) => field.value), record: index, line: record.line });
  });
  return rows;
}

function dialectOf(records: readonly CsvRecord[], known: Pick<CsvDialect, 'delimiter' | 'byteOrderMark' | 'header'>): CsvDialect {
  const ending = records.find((record) => record.terminator !== '')?.terminator;
  const lineEnding: CsvLineEnding = ending === '\r\n' ? 'crlf' : ending === '\r' ? 'cr' : 'lf';
  const last = records.at(-1);
  const fields = records.flatMap((record) => (isBlankRecord(record) ? [] : record.fields));
  const quotedAll = fields.length > 0 && fields.every((field) => field.quoted);
  return {
    ...known,
    lineEnding,
    trailingNewline: last !== undefined && last.terminator !== '' ? 'present' : 'absent',
    quoting: quotedAll ? 'all' : 'minimal',
  };
}

function headerNotices(columns: readonly CsvColumn[], header: CsvRecord | undefined): readonly CsvNotice[] {
  if (header === undefined) {
    return [];
  }
  assert(columns.length === header.fields.length, 'headerNotices: one column per header cell');
  const notices: CsvNotice[] = [];
  columns.forEach((column, index) => {
    if (column.name !== column.header?.trim()) {
      notices.push({ code: 'header-renamed', at: { line: header.line, field: index + 1 } });
    }
  });
  return notices;
}

function raggedNotices(rows: readonly CsvRow[], columnCount: number): readonly CsvNotice[] {
  const notices: CsvNotice[] = [];
  for (const row of rows) {
    if (row.cells.length < columnCount) {
      notices.push({ code: 'row-short', at: { line: row.line, field: row.cells.length + 1 } });
    } else if (row.cells.length > columnCount) {
      notices.push({ code: 'row-long', at: { line: row.line, field: columnCount + 1 } });
    }
  }
  return notices;
}

function lineEndingNotices(records: readonly CsvRecord[]): readonly CsvNotice[] {
  const first = records.find((record) => record.terminator !== '');
  if (first === undefined) {
    return [];
  }
  const other = records.find((record) => record.terminator !== '' && record.terminator !== first.terminator);
  return other === undefined ? [] : [{ code: 'line-endings-mixed', at: { line: other.line, field: 1 } }];
}
