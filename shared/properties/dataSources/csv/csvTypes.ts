// The shapes the CSV/TSV codec reads and writes. Shared by Desktop main, the Studio server and
// the renderer: nothing here touches the disk or the network.
//
// A parsed table keeps two views of the same file. `columns` and `rows` are the values a person
// edits. `records` are the exact source text of every line, field by field, so a write can put
// back every byte nobody changed (csvWrite.ts). Both are derived from one tokenizer pass and are
// never edited independently: an edit rebuilds the records and parses them again (csvEdit.ts).

export const CSV_DELIMITERS = ['comma', 'semicolon', 'tab', 'pipe'] as const;
export type CsvDelimiter = (typeof CSV_DELIMITERS)[number];

/** The character each delimiter name stands for. */
export const CSV_DELIMITER_CHARACTERS = {
  comma: ',',
  semicolon: ';',
  tab: '\t',
  pipe: '|',
} as const satisfies Record<CsvDelimiter, string>;

export type CsvLineEnding = 'lf' | 'crlf' | 'cr';

/** The text that ends a record: a line break, or nothing for the file's last line. */
export type CsvTerminator = '' | '\n' | '\r\n' | '\r';

export const CSV_LINE_ENDING_TEXT = {
  lf: '\n',
  crlf: '\r\n',
  cr: '\r',
} as const satisfies Record<CsvLineEnding, CsvTerminator>;

/** Whether the first record names the columns. */
export type CsvHeaderMode = 'first-row' | 'none';

/** How the parser picks the delimiter: told, or guessed from the first rows. */
export type CsvDelimiterChoice = CsvDelimiter | 'detect';

export interface CsvParseOptions {
  readonly delimiter: CsvDelimiterChoice;
  readonly header: CsvHeaderMode;
}

/**
 * The file's own conventions. A write keeps all of them, so saving a file Excel or Numbers
 * wrote does not turn it into a file only Stacki would write.
 */
export interface CsvDialect {
  readonly delimiter: CsvDelimiter;
  /** The first line ending in the file; new rows use it. LF when the file has none. */
  readonly lineEnding: CsvLineEnding;
  readonly byteOrderMark: 'utf8' | 'none';
  readonly trailingNewline: 'present' | 'absent';
  /** `all` when every field in the file is quoted (some exporters do this); new cells follow. */
  readonly quoting: 'minimal' | 'all';
  readonly header: CsvHeaderMode;
}

/** One field exactly as written, and the value it stands for. */
export interface CsvField {
  readonly value: string;
  /** The source text, quotes and doubled quotes included. Joining these back is the file. */
  readonly raw: string;
  readonly quoted: boolean;
}

export interface CsvRecord {
  readonly fields: readonly CsvField[];
  readonly terminator: CsvTerminator;
  /** 1-based line the record starts on. A quoted line break makes a record span lines. */
  readonly line: number;
}

export interface CsvColumn {
  /** Unique, non-empty, trimmed: the key a row's value is read by. */
  readonly name: string;
  /** The header cell as written, or undefined in a file without a header row. */
  readonly header: string | undefined;
}

export interface CsvRow {
  /** One value per field the line has; a ragged row has more or fewer than there are columns. */
  readonly cells: readonly string[];
  /** Index into `records`. */
  readonly record: number;
  readonly line: number;
}

/** Where in the file something is: 1-based line, and 1-based field within its record. */
export interface CsvPosition {
  readonly line: number;
  readonly field: number;
}

export const CSV_PROBLEM_CODES = [
  'bytes-over-limit',
  'rows-over-limit',
  'columns-over-limit',
  'cell-over-limit',
  'header-over-limit',
  'blank-lines-over-limit',
  'quote-unclosed',
  'encoding-invalid',
  'encoding-utf16',
  'edit-row-missing',
  'edit-column-missing',
  'edit-cells-count',
  'edit-column-name-empty',
  'edit-column-name-taken',
  'edit-last-column',
  'edit-no-header',
  'edits-over-limit',
  'id-column-missing',
  'id-empty',
  'id-duplicate',
] as const;
export type CsvProblemCode = (typeof CSV_PROBLEM_CODES)[number];

/** Why a file cannot be read or an edit cannot be made. The message is plain enough to show. */
export interface CsvProblem {
  readonly code: CsvProblemCode;
  readonly message: string;
  readonly at: CsvPosition | undefined;
}

export const CSV_NOTICE_CODES = ['row-short', 'row-long', 'quote-stray', 'quote-in-field', 'header-renamed', 'line-endings-mixed'] as const;
export type CsvNoticeCode = (typeof CSV_NOTICE_CODES)[number];

/** Something the file does that a strict reader would refuse; the table is still read. */
export interface CsvNotice {
  readonly code: CsvNoticeCode;
  readonly at: CsvPosition;
}

export interface ParsedTable {
  readonly dialect: CsvDialect;
  readonly columns: readonly CsvColumn[];
  readonly rows: readonly CsvRow[];
  readonly records: readonly CsvRecord[];
  /** Index into `records` of the header row, when the file has one. */
  readonly headerRecord: number | undefined;
  readonly notices: readonly CsvNotice[];
}
