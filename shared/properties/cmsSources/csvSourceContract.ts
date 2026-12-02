// What crosses between the CMS panel and the host (Desktop main, Studio's server) to add a spreadsheet file as a CMS
// source, review the code it writes, edit its rows and columns, and undo any of it. Every shape here travels inside
// the content collections' existing calls (`content:remoteRead`, `content:remoteEdit`, astroContent.ts), so no new
// channel is needed and Studio's CMS route carries them as it carries every other content edit.
//
// Each request and each answer has a parser with stated bounds: the request is parsed by the host before anything
// reads the project, the answer by the panel before anything is drawn (docs/contracts.md).
import { assert } from '../../core/assert';
import { pathText, record, text } from '../../core/boundary';
import { CSV_PROBLEM_CODES, type CsvDelimiterChoice, type CsvHeaderMode, type CsvProblemCode } from '../dataSources/csv/csvTypes';
import type { SourceSupport } from './astroSupport';
import type { SheetPlanRequest } from './sheet/sheetSourceContract';
import { parseFeedSourceSpec, parseHttpsFeedLink, type FeedSourceSpec } from './feedSourceContract';
import { isCsvFieldType, type CsvFieldType } from './csvFields';
import type { TableDelimiter } from './sourceConfig';
import { isRestPlanKind, parseRestPlanRequest, type RestPlanRequest } from './rest/restSourceContract';

export const CSV_SOURCE_LIMITS = {
  /** Rows the Add source preview shows; the file's own limit (5,000) holds for the rest. */
  previewRowsMax: 20,
  /** Characters of one preview cell; the rest is cut, never the file. */
  previewCellCharsMax: 200,
  /** Line numbers listed per address problem; the count says how many more. */
  addressLinesMax: 50,
  /** Spreadsheet files the picker lists. */
  tableFilesMax: 200,
  /** Folders deep the picker walks under each place it looks. */
  tableFolderDepthMax: 6,
  columnsMax: 64,
  columnNameCharsMax: 128,
  filePathCharsMax: 512,
  /**
   * Files one planned change shows: the config, the loader, a new data file; a REST source also shows its snapshot,
   * `.env.example` and its masked `.env` line (rest/restSourceContract.ts).
   */
  plannedFilesMax: 6,
  plannedTextCharsMax: 2_000_000,
  changedRangesMax: 64,
  /** Cells one table gesture writes (one paste, one bulk set). Matches the codec's edit batch. */
  gestureCellsMax: 10_000,
  gestureRowsMax: 5_000,
  cellCharsMax: 10_000,
  tokenCharsMax: 64,
  revisionCharsMax: 128,
  notesMax: 50,
} as const satisfies Record<string, number>;

const TABLE_DELIMITERS: readonly TableDelimiter[] = ['comma', 'semicolon', 'tab', 'pipe'];

/** One column as the person set it up: its name in the file and the field type the schema gives it. */
export interface CsvSourceField {
  readonly column: string;
  readonly type: CsvFieldType;
}

/** Where the rows come from: a file already in the project, or a new empty table Stacki writes. */
export type CsvSourceOrigin = { readonly kind: 'existing' } | { readonly kind: 'new' };

/** Everything the Add source dialog decided. The host reads the file again; nothing here is trusted as its content. */
export interface CsvSourceSpec {
  readonly collection: string;
  /** Project-relative, as Astro's file() takes it: `src/data/team.csv`. */
  readonly file: string;
  readonly origin: CsvSourceOrigin;
  readonly delimiter: TableDelimiter;
  readonly header: CsvHeaderMode;
  /** The column whose values become page addresses. */
  readonly idColumn: string;
  /** Every column, in the file's order. */
  readonly fields: readonly CsvSourceField[];
}

/** How the project's content config can take a new source. `code`: it is written in a way Stacki will not change. */
export type ContentConfigState =
  { readonly kind: 'missing'; readonly path: string } | { readonly kind: 'ready'; readonly path: string } | { readonly kind: 'code'; readonly path: string };

/** What the dialog opens with: whether sources work here, the config, and the spreadsheet files there are. */
export interface SourceStart {
  readonly support: SourceSupport;
  /** Whether a row's place in the file is its place on the page (Astro 5 only). */
  readonly rowOrder: boolean;
  readonly config: ContentConfigState;
  readonly files: readonly TableFileChoice[];
}

export interface TableFileChoice {
  readonly path: string;
  /** The collection already reading it, so the picker can say it is added. */
  readonly collection: string | undefined;
}

export interface TablePreviewRequest {
  readonly file: string;
  readonly delimiter: CsvDelimiterChoice;
  readonly header: CsvHeaderMode;
}

export interface PreviewColumn {
  readonly name: string;
  /** The field key the schema and every binding use (csvFieldKeys). */
  readonly key: string;
  readonly guess: CsvFieldType;
  readonly optional: boolean;
  /** Lines whose cell in this column gives no page address, and lines repeating an earlier one. */
  readonly address: AddressGaps;
}

export interface AddressGaps {
  readonly emptyLines: readonly number[];
  readonly emptyCount: number;
  readonly duplicateLines: readonly number[];
  readonly duplicateCount: number;
}

export interface PreviewNote {
  readonly code: string;
  readonly line: number;
}

export type TablePreview =
  | {
      readonly kind: 'table';
      readonly delimiter: TableDelimiter;
      readonly header: CsvHeaderMode;
      readonly rowCount: number;
      readonly columns: readonly PreviewColumn[];
      readonly rows: readonly (readonly string[])[];
      /** The address column a person most likely wants: `slug`, `id`, else the first column with unique text. */
      readonly idSuggestion: string | undefined;
      /** Preview cells a spreadsheet app might run as a formula, by preview row and column. */
      readonly formulaCells: readonly { readonly row: number; readonly column: number }[];
      readonly notes: readonly PreviewNote[];
    }
  | { readonly kind: 'problem'; readonly code: CsvProblemCode; readonly line: number | undefined; readonly field: number | undefined }
  /** The file is gone (moved or deleted since the list was read). */
  | { readonly kind: 'missing' };

/** A planned change: add a CSV source, or remove a source; and each web kind's own plans (sheet/sheetSourceContract.ts,
 * rest/restSourceContract.ts, and the feed's below). */
export type SourcePlanRequest = CsvPlanRequest | SheetPlanRequest | RestPlanRequest | FeedPlanRequest;
export type CsvPlanRequest = { readonly kind: 'add-csv'; readonly spec: CsvSourceSpec } | { readonly kind: 'remove'; readonly collection: string };
/** Add a feed source, or replace its link (a feed is removed as any source is, by `remove`). */
export type FeedPlanRequest =
  { readonly kind: 'add-feed'; readonly spec: FeedSourceSpec } | { readonly kind: 'replace-feed'; readonly collection: string; readonly url: string };

/** One file as the change leaves it. `keep`: it stays as it is (an edited loader file the person owns). */
export interface PlannedFile {
  readonly path: string;
  readonly action: 'create' | 'change' | 'keep' | 'remove';
  /** The file's text after the change (before it, for `remove`). */
  readonly text: string;
  /** 1-based, inclusive line ranges of `text` the change wrote: the review highlights them. */
  readonly changed: readonly { readonly from: number; readonly to: number }[];
}

const FILE_ACTIONS: readonly PlannedFile['action'][] = ['create', 'change', 'keep', 'remove'];

export const PLAN_REFUSALS = [
  'needs-astro-5',
  'astro-missing',
  'config-code',
  'name-taken',
  'already-added',
  'file-missing',
  'file-exists',
  'file-unreadable',
  'not-a-source',
  'id-column-missing',
  'address-problems',
  'columns-changed',
  'loader-foreign',
  'changed',
] as const;
/** Why a planned change cannot be made; each has one plain sentence in the catalog (`cmsSources.refusal.*`). */
export type PlanRefusal = (typeof PLAN_REFUSALS)[number];

export type SourcePlan =
  | { readonly kind: 'plan'; readonly revision: string; readonly files: readonly PlannedFile[] }
  /** `subject`: the file or collection the refusal is about, when it names one. */
  | { readonly kind: 'refused'; readonly reason: PlanRefusal; readonly subject: string | undefined };

/** A value typed into a cell: text, a number, true/false, or nothing (the empty cell). */
export type CellInput = string | number | boolean | undefined;

/** One gesture on a CSV source's table; each is one write and one undo step. Rows are named by document id. */
export type CsvGesture =
  | { readonly kind: 'cells'; readonly cells: readonly { readonly row: string; readonly field: string; readonly value: CellInput }[] }
  | { readonly kind: 'add-row'; readonly values: readonly { readonly field: string; readonly value: CellInput }[] }
  | { readonly kind: 'remove-rows'; readonly rows: readonly string[] }
  /** Before `before`, or last when it is undefined. Only where row order is page order. */
  | { readonly kind: 'move-row'; readonly row: string; readonly before: string | undefined }
  /** Beside a column the panel shows (the file's order is the host's to know), or last. */
  | { readonly kind: 'add-column'; readonly name: string; readonly type: CsvFieldType; readonly beside: ColumnSide | undefined }
  | { readonly kind: 'rename-column'; readonly field: string; readonly name: string }
  | { readonly kind: 'remove-column'; readonly field: string }
  /** One place left or right in the file. */
  | { readonly kind: 'move-column'; readonly field: string; readonly direction: 'left' | 'right' };

export interface ColumnSide {
  readonly field: string;
  readonly side: 'left' | 'right';
}

/** A written step: the token its undo and redo are asked by; `row` is the id of a row a gesture added. */
export interface SourceStep {
  readonly undo: string;
  readonly row: string | undefined;
  readonly collection: string | undefined;
}

export type StepDirection = 'undo' | 'redo';

// --- requests, parsed by the host ------------------------------------------------------------

export function parseTablePreviewRequest(input: unknown): TablePreviewRequest {
  const value = record(input);
  const delimiter = value['delimiter'];
  if (delimiter !== 'detect' && !TABLE_DELIMITERS.some((each) => each === delimiter)) {
    throw new Error('Unknown delimiter.');
  }
  return {
    file: parseTablePath(value['file']),
    delimiter: delimiter === 'detect' ? 'detect' : parseDelimiter(delimiter),
    header: parseHeader(value['header']),
  };
}

export function parseSourcePlanRequest(input: unknown): CsvPlanRequest | RestPlanRequest | FeedPlanRequest {
  const value = record(input);
  if (value['kind'] === 'remove') {
    return { kind: 'remove', collection: parseCollectionText(value['collection']) };
  }
  if (value['kind'] === 'add-csv') {
    return { kind: 'add-csv', spec: parseCsvSourceSpec(value['spec']) };
  }
  if (isRestPlanKind(value['kind'])) {
    return parseRestPlanRequest(value);
  }
  if (value['kind'] === 'add-feed') {
    return { kind: 'add-feed', spec: parseFeedSourceSpec(value['spec']) };
  }
  if (value['kind'] === 'replace-feed') {
    return { kind: 'replace-feed', collection: parseCollectionText(value['collection']), url: parseHttpsFeedLink(value['url']) };
  }
  throw new Error('Unknown source plan.');
}

export function parseCsvSourceSpec(input: unknown): CsvSourceSpec {
  const value = record(input);
  const origin = record(value['origin'])['kind'];
  if (origin !== 'existing' && origin !== 'new') {
    throw new Error('Unknown table origin.');
  }
  const fields = boundedList(value['fields'], CSV_SOURCE_LIMITS.columnsMax).map((each) => {
    const field = record(each);
    const type = field['type'];
    if (!isCsvFieldType(type)) {
      throw new Error('Unknown field type.');
    }
    return { column: parseColumnName(field['column']), type };
  });
  if (fields.length === 0) {
    throw new Error('A table needs at least one column.');
  }
  const idColumn = parseColumnName(value['idColumn']);
  if (!fields.some((field) => field.column === idColumn)) {
    throw new Error('The address column is not one of the columns.');
  }
  if (new Set(fields.map((field) => field.column)).size !== fields.length) {
    throw new Error('Two columns share a name.');
  }
  const spec: CsvSourceSpec = {
    collection: parseCollectionText(value['collection']),
    file: parseTablePath(value['file']),
    origin: { kind: origin },
    delimiter: parseDelimiter(value['delimiter']),
    header: parseHeader(value['header']),
    idColumn,
    fields,
  };
  assert(spec.fields.length <= CSV_SOURCE_LIMITS.columnsMax, 'A spec has bounded columns');
  return spec;
}

export function parseCsvGesture(input: unknown): CsvGesture {
  const value = record(input);
  switch (value['kind']) {
    case 'cells':
      return {
        kind: 'cells',
        cells: boundedList(value['cells'], CSV_SOURCE_LIMITS.gestureCellsMax).map((each) => {
          const cell = record(each);
          return { row: parseRowId(cell['row']), field: parseFieldKey(cell['field']), value: parseCellInput(cell['value']) };
        }),
      };
    case 'add-row':
      return {
        kind: 'add-row',
        values: boundedList(value['values'], CSV_SOURCE_LIMITS.columnsMax).map((each) => {
          const cell = record(each);
          return { field: parseFieldKey(cell['field']), value: parseCellInput(cell['value']) };
        }),
      };
    case 'remove-rows': {
      const rows = boundedList(value['rows'], CSV_SOURCE_LIMITS.gestureRowsMax).map(parseRowId);
      if (rows.length === 0) {
        throw new Error('Name the rows to remove.');
      }
      return { kind: 'remove-rows', rows };
    }
    case 'move-row':
      return { kind: 'move-row', row: parseRowId(value['row']), before: value['before'] === undefined ? undefined : parseRowId(value['before']) };
    case 'add-column': {
      const type = value['type'];
      if (!isCsvFieldType(type)) {
        throw new Error('Unknown field type.');
      }
      return { kind: 'add-column', name: parseColumnName(value['name']), type, beside: value['beside'] === undefined ? undefined : parseSide(value['beside']) };
    }
    case 'rename-column':
      return { kind: 'rename-column', field: parseFieldKey(value['field']), name: parseColumnName(value['name']) };
    case 'remove-column':
      return { kind: 'remove-column', field: parseFieldKey(value['field']) };
    case 'move-column':
      return { kind: 'move-column', field: parseFieldKey(value['field']), direction: parseDirection(value['direction']) };
    default:
      throw new Error('Unknown table change.');
  }
}

export function parseStepToken(input: unknown): string {
  const token = text(input);
  if (!/^[0-9a-f-]{8,64}$/.test(token)) {
    throw new Error('Invalid undo token.');
  }
  return token;
}

export function parseStepDirection(input: unknown): StepDirection {
  if (input !== 'undo' && input !== 'redo') {
    throw new Error('Expected undo or redo.');
  }
  return input;
}

export function parseRevision(input: unknown): string {
  const revision = text(input);
  if (!/^[0-9a-f]{16,128}$/.test(revision)) {
    throw new Error('Invalid revision.');
  }
  return revision;
}

// --- answers, parsed by the panel ------------------------------------------------------------

export function parseSourceStart(input: unknown): SourceStart {
  const value = record(input);
  const files = boundedList(value['files'], CSV_SOURCE_LIMITS.tableFilesMax).map((each) => {
    const file = record(each);
    const collection = file['collection'];
    return { path: parseTablePath(file['path']), collection: collection === undefined ? undefined : parseCollectionText(collection) };
  });
  const rowOrder = value['rowOrder'];
  if (typeof rowOrder !== 'boolean') {
    throw new Error('Expected the row order rule.');
  }
  return { support: parseSupport(value['support']), rowOrder, config: parseConfigState(value['config']), files };
}

export function parseTablePreview(input: unknown): TablePreview {
  const value = record(input);
  if (value['kind'] === 'missing') {
    return { kind: 'missing' };
  }
  if (value['kind'] === 'problem') {
    const code = CSV_PROBLEM_CODES.find((each) => each === value['code']);
    if (code === undefined) {
      throw new Error('Unknown table problem.');
    }
    return { kind: 'problem', code, line: optionalLine(value['line']), field: optionalLine(value['field']) };
  }
  if (value['kind'] !== 'table') {
    throw new Error('Expected a table preview.');
  }
  const columns = boundedList(value['columns'], CSV_SOURCE_LIMITS.columnsMax).map(parsePreviewColumn);
  const rows = boundedList(value['rows'], CSV_SOURCE_LIMITS.previewRowsMax).map((row) =>
    boundedList(row, CSV_SOURCE_LIMITS.columnsMax).map((cell) => boundedText(cell, CSV_SOURCE_LIMITS.previewCellCharsMax)),
  );
  const formulaCells = boundedList(value['formulaCells'], CSV_SOURCE_LIMITS.previewRowsMax * CSV_SOURCE_LIMITS.columnsMax).map((each) => {
    const cell = record(each);
    return { row: count(cell['row']), column: count(cell['column']) };
  });
  const notes = boundedList(value['notes'], CSV_SOURCE_LIMITS.notesMax).map((each) => {
    const note = record(each);
    return { code: boundedText(note['code'], 40), line: count(note['line']) };
  });
  const idSuggestion = value['idSuggestion'];
  return {
    kind: 'table',
    delimiter: parseDelimiter(value['delimiter']),
    header: parseHeader(value['header']),
    rowCount: count(value['rowCount']),
    columns,
    rows,
    idSuggestion: idSuggestion === undefined ? undefined : parseColumnName(idSuggestion),
    formulaCells,
    notes,
  };
}

export function parseSourcePlan(input: unknown): SourcePlan {
  const value = record(input);
  if (value['kind'] === 'refused') {
    const reason = PLAN_REFUSALS.find((each) => each === value['reason']);
    if (reason === undefined) {
      throw new Error('Unknown refusal.');
    }
    const subject = value['subject'];
    return { kind: 'refused', reason, subject: subject === undefined ? undefined : parseTablePathLoose(subject) };
  }
  if (value['kind'] !== 'plan') {
    throw new Error('Expected a plan.');
  }
  const files = boundedList(value['files'], CSV_SOURCE_LIMITS.plannedFilesMax).map((each): PlannedFile => {
    const file = record(each);
    const action = FILE_ACTIONS.find((known) => known === file['action']);
    if (action === undefined) {
      throw new Error('Unknown file action.');
    }
    const changed = boundedList(file['changed'], CSV_SOURCE_LIMITS.changedRangesMax).map((range) => {
      const lines = record(range);
      const from = count(lines['from']);
      const to = count(lines['to']);
      if (from < 1 || to < from) {
        throw new Error('Invalid line range.');
      }
      return { from, to };
    });
    return { path: parseTablePathLoose(file['path']), action, text: boundedText(file['text'], CSV_SOURCE_LIMITS.plannedTextCharsMax), changed };
  });
  return { kind: 'plan', revision: parseRevision(value['revision']), files };
}

export function parseSourceStep(input: unknown): SourceStep {
  const value = record(input);
  const row = value['row'];
  const collection = value['collection'];
  return {
    undo: parseStepToken(value['undo']),
    row: row === undefined ? undefined : parseRowId(row),
    collection: collection === undefined ? undefined : parseCollectionText(collection),
  };
}

// --- pieces ----------------------------------------------------------------------------------

/** A spreadsheet file's project-relative path: forward slashes, inside the project, ending .csv or .tsv. */
export function parseTablePath(input: unknown): string {
  const path = parseTablePathLoose(input);
  if (!/\.(csv|tsv)$/i.test(path)) {
    throw new Error('Choose a .csv or .tsv file.');
  }
  return path;
}

function parseTablePathLoose(input: unknown): string {
  const path = pathText(input);
  if (path.length === 0 || path.length > CSV_SOURCE_LIMITS.filePathCharsMax) {
    throw new Error('Invalid file path.');
  }
  if (path.startsWith('/') || path.includes('\\') || path.split('/').some((part) => part === '..' || part === '' || part === '.')) {
    throw new Error('A file path stays inside the project.');
  }
  return path;
}

export function parseCollectionText(input: unknown): string {
  const name = text(input);
  if (!/^[A-Za-z_][\w.-]{0,127}$/.test(name)) {
    throw new Error('Invalid collection name.');
  }
  return name;
}

export function parseColumnName(input: unknown): string {
  const name = text(input).trim();
  if (name.length === 0 || name.length > CSV_SOURCE_LIMITS.columnNameCharsMax) {
    throw new Error('A column name has 1 to 128 characters.');
  }
  return name;
}

function parseFieldKey(input: unknown): string {
  const key = text(input);
  if (!/^[\p{L}\p{N}_$]{1,256}$/u.test(key)) {
    throw new Error('Invalid field.');
  }
  return key;
}

function parseRowId(input: unknown): string {
  const id = text(input);
  if (!/^[\w][\w.-]{0,127}$/.test(id)) {
    throw new Error('Invalid row.');
  }
  return id;
}

function parseCellInput(input: unknown): CellInput {
  if (input === undefined || input === null) {
    return undefined;
  }
  if (typeof input === 'string') {
    return boundedText(input, CSV_SOURCE_LIMITS.cellCharsMax);
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('A number cell is finite.');
    }
    return input;
  }
  if (typeof input === 'boolean') {
    return input;
  }
  throw new Error('A cell holds text, a number or true/false.');
}

function parseSide(input: unknown): ColumnSide {
  const value = record(input);
  return { field: parseFieldKey(value['field']), side: parseDirection(value['side']) };
}

function parseDirection(input: unknown): 'left' | 'right' {
  if (input !== 'left' && input !== 'right') {
    throw new Error('Expected left or right.');
  }
  return input;
}

export function parseDelimiter(input: unknown): TableDelimiter {
  const delimiter = TABLE_DELIMITERS.find((each) => each === input);
  if (delimiter === undefined) {
    throw new Error('Unknown delimiter.');
  }
  return delimiter;
}

export function parseHeader(input: unknown): CsvHeaderMode {
  if (input !== 'first-row' && input !== 'none') {
    throw new Error('Unknown header mode.');
  }
  return input;
}

function parseSupport(input: unknown): SourceSupport {
  const value = record(input);
  if (value['kind'] === 'supported') {
    return { kind: 'supported' };
  }
  const reason = value['reason'];
  if (value['kind'] !== 'unsupported' || (reason !== 'needs-astro-5' && reason !== 'astro-missing')) {
    throw new Error('Unknown source support.');
  }
  return { kind: 'unsupported', reason };
}

function parseConfigState(input: unknown): ContentConfigState {
  const value = record(input);
  const path = parseTablePathLoose(value['path']);
  const kind = value['kind'];
  if (kind !== 'missing' && kind !== 'ready' && kind !== 'code') {
    throw new Error('Unknown config state.');
  }
  return { kind, path };
}

function parsePreviewColumn(input: unknown): PreviewColumn {
  const value = record(input);
  const guess = value['guess'];
  if (!isCsvFieldType(guess)) {
    throw new Error('Unknown column type.');
  }
  const optional = value['optional'];
  if (typeof optional !== 'boolean') {
    throw new Error('Expected whether the column is optional.');
  }
  const address = record(value['address']);
  return {
    name: parseColumnName(value['name']),
    key: parseFieldKey(value['key']),
    guess,
    optional,
    address: {
      emptyLines: boundedList(address['emptyLines'], CSV_SOURCE_LIMITS.addressLinesMax).map(count),
      emptyCount: count(address['emptyCount']),
      duplicateLines: boundedList(address['duplicateLines'], CSV_SOURCE_LIMITS.addressLinesMax).map(count),
      duplicateCount: count(address['duplicateCount']),
    },
  };
}

export function boundedList(input: unknown, max: number): readonly unknown[] {
  if (!Array.isArray(input)) {
    throw new Error('Expected a list.');
  }
  if (input.length > max) {
    throw new Error('List exceeds its limit.');
  }
  const items: readonly unknown[] = input;
  return items;
}

function boundedText(input: unknown, max: number): string {
  const value = text(input);
  if (value.length > max) {
    throw new Error('Text exceeds its limit.');
  }
  return value;
}

export function count(input: unknown): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0) {
    throw new Error('Expected a whole number.');
  }
  return input;
}

function optionalLine(input: unknown): number | undefined {
  return input === undefined ? undefined : count(input);
}
