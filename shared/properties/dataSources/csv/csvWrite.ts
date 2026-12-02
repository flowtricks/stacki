// Writing a table back as text, in the file's own conventions.
//
// A parsed table writes back byte for byte: every record is its fields' source text joined by
// the delimiter, plus its own line break, after the BOM if the file had one. A cell somebody
// changed gets new source text from `encodeCsvField`; every other cell keeps the text it had,
// quotes and all, which keeps a one-cell edit a one-line diff.
//
// New text is quoted only when it has to be (it holds the delimiter, a quote or a line break),
// unless the file quoted every field, in which case new fields are quoted too.

import { assert } from '../../../core/assert';
import { CSV_DELIMITER_CHARACTERS, CSV_LINE_ENDING_TEXT, type CsvDialect, type CsvRecord, type ParsedTable } from './csvTypes';

const BOM = '﻿';

export type CsvWriteDialect = Pick<CsvDialect, 'delimiter' | 'lineEnding' | 'byteOrderMark' | 'trailingNewline' | 'quoting'>;

export function writeCsv(table: Pick<ParsedTable, 'dialect' | 'records'>): string {
  return writeRecords(table.records, table.dialect);
}

export function writeRecords(records: readonly CsvRecord[], dialect: CsvWriteDialect): string {
  const delimiter = CSV_DELIMITER_CHARACTERS[dialect.delimiter];
  const parts: string[] = [dialect.byteOrderMark === 'utf8' ? BOM : ''];
  records.forEach((record, index) => {
    assert(record.fields.length > 0, 'writeRecords: a record has at least one field');
    if (index < records.length - 1) {
      assert(record.terminator !== '', 'writeRecords: only the last record may end without a line break');
    }
    parts.push(record.fields.map((field) => field.raw).join(delimiter), record.terminator);
  });
  return parts.join('');
}

/** The source text for a value: bare when it can be, quoted when it must be or the file quotes all. */
export function encodeCsvField(value: string, dialect: Pick<CsvDialect, 'delimiter' | 'quoting'>): string {
  const delimiter = CSV_DELIMITER_CHARACTERS[dialect.delimiter];
  // A leading U+FEFF would read back as a byte order mark if the value opened the file.
  const needsQuotes = dialect.quoting === 'all' || value.includes(delimiter) || /["\r\n]/.test(value) || value.startsWith(BOM);
  const encoded = needsQuotes ? `"${value.replaceAll('"', '""')}"` : value;
  assert(encoded.length >= value.length, 'encodeCsvField: encoding never loses characters');
  return encoded;
}

/**
 * Fields for a record whose values are new. A record of one empty value is written `""`, since an
 * empty line reads back as no row at all.
 */
export function encodeCsvRecord(values: readonly string[], dialect: Pick<CsvDialect, 'delimiter' | 'quoting'>): CsvRecord['fields'] {
  assert(values.length > 0, 'encodeCsvRecord: a record has at least one value');
  const fields = values.map((value) => ({ value, raw: encodeCsvField(value, dialect), quoted: false }));
  const only = fields[0];
  if (fields.length === 1 && only !== undefined && only.raw === '') {
    return [{ value: '', raw: '""', quoted: true }];
  }
  return fields.map((field) => ({ ...field, quoted: field.raw.startsWith('"') }));
}

/** A whole new file: a header row (when there are names) and rows, in the given conventions. */
export function newCsvText(
  content: { readonly columns: readonly string[] | undefined; readonly rows: readonly (readonly string[])[] },
  dialect: CsvWriteDialect,
): string {
  const lines = content.columns === undefined ? content.rows : [content.columns, ...content.rows];
  const ending = CSV_LINE_ENDING_TEXT[dialect.lineEnding];
  const records: CsvRecord[] = lines.map((values, index) => ({
    fields: encodeCsvRecord(values, dialect),
    terminator: index < lines.length - 1 || dialect.trailingNewline === 'present' ? ending : '',
    line: index + 1,
  }));
  assert(records.length === lines.length, 'newCsvText: one record per line');
  return writeRecords(records, dialect);
}
