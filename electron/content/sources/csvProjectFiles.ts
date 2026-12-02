// What the Add source dialog reads before anything is written: whether this project can take a source at all, how its
// content config stands, the spreadsheet files it has, and a preview of one of them read through the shared codec
// exactly as the generated loader will read it (the same columns, field keys, page addresses and problems).
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

import { assert } from '../../../shared/core/assert';
import { rowOrderIsPageOrder, kindSupport } from '../../../shared/properties/cmsSources/astroSupport';
import { fieldTypeOfGuess } from '../../../shared/properties/cmsSources/csvFields';
import {
  CSV_SOURCE_LIMITS,
  type AddressGaps,
  type ContentConfigState,
  type PreviewColumn,
  type SourceStart,
  type TableFileChoice,
  type TablePreview,
  type TablePreviewRequest,
} from '../../../shared/properties/cmsSources/csvSourceContract';
import { guessCsvColumnType } from '../../../shared/properties/dataSources/csv/csvColumnTypes';
import { decodeCsvBytes } from '../../../shared/properties/dataSources/csv/csvDecode';
import { csvFieldKeys, csvSlugOf } from '../../../shared/properties/dataSources/csv/csvFieldKeys';
import { looksLikeCsvFormula } from '../../../shared/properties/dataSources/csv/csvFormulaCells';
import { CSV_LIMITS } from '../../../shared/properties/dataSources/csv/csvLimits';
import { parseCsv } from '../../../shared/properties/dataSources/csv/csvParse';
import { csvProblem } from '../../../shared/properties/dataSources/csv/csvProblems';
import type { CsvProblem, ParsedTable } from '../../../shared/properties/dataSources/csv/csvTypes';
import { collectionsObject } from '../astroSchemaSyntax';
import { CONTENT_CONFIG_PATH } from '../astroCollectionConfig';
import type { ContentCollection } from '../contentEntries';
import { configPathOf } from '../contentConfig';
import { installedAstroVersion } from './astroInstalled';
import { syntaxErrorsIn } from './csvConfigPatch';
import { loaderFile } from './csvTable';
import { readProjectFile } from './sourceSteps';

/** The places a spreadsheet file is looked for: the site's source, its public files, and the usual data folders. */
export const TABLE_FILE_PLACES = ['src', 'public', 'assets', 'data'] as const;

export function sourceStart(projectPath: string, collections: readonly ContentCollection[]): SourceStart {
  const astro = installedAstroVersion(projectPath);
  const readers = new Map(collections.filter((each) => each.loader?.kind === 'file').map((each) => [loaderFile(each.loader), each.name]));
  const files = tableFiles(projectPath).map((file): TableFileChoice => ({ path: file, collection: readers.get(file) }));
  return { support: kindSupport('csv-file', astro), rowOrder: rowOrderIsPageOrder(astro), config: configState(projectPath), files };
}

/** How the content config stands for a new source: none yet, one Stacki can extend, or one written as code. */
export function configState(projectPath: string): ContentConfigState {
  const found = configPathOf(projectPath);
  if (found === undefined) {
    return { kind: 'missing', path: CONTENT_CONFIG_PATH };
  }
  const text = readProjectFile(projectPath, found.rel) ?? '';
  return { kind: configExtendable(text) ? 'ready' : 'code', path: found.rel };
}

/** Whether the config engine can add a collection: it parses, and `collections` is a plain object Stacki can list in. */
export function configExtendable(text: string): boolean {
  if (syntaxErrorsIn(text, 'content.config.ts')) {
    return false;
  }
  return collectionsObject(ts.createSourceFile('content.config.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)) !== undefined;
}

/** Every .csv and .tsv file in the places looked at, in name order, within the picker's bounds. */
export function tableFiles(projectPath: string): readonly string[] {
  assert(path.isAbsolute(projectPath), 'Table files are listed in a project by its full path');
  const found: string[] = [];
  const pending: { readonly folder: string; readonly depth: number }[] = TABLE_FILE_PLACES.map((folder) => ({ folder, depth: 0 }));
  // Each folder is read once; the walk stops at the picker's file bound or its depth bound, whichever is first.
  for (let visited = 0; pending.length > 0 && visited < 10_000 && found.length < CSV_SOURCE_LIMITS.tableFilesMax; visited += 1) {
    const next = pending.shift();
    assert(next !== undefined, 'A pending folder is there');
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(projectPath, next.folder), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const relative = `${next.folder}/${entry.name}`;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') {
        continue;
      }
      if (entry.isDirectory() && next.depth < CSV_SOURCE_LIMITS.tableFolderDepthMax) {
        pending.push({ folder: relative, depth: next.depth + 1 });
      } else if (entry.isFile() && /\.(csv|tsv)$/i.test(entry.name) && found.length < CSV_SOURCE_LIMITS.tableFilesMax) {
        found.push(relative);
      }
    }
  }
  return found.sort((left, right) => left.localeCompare(right));
}

/** A file as the dialog previews it: the first rows, each column's guess and page address gaps, or why it can't be read. */
export function tablePreview(projectPath: string, request: TablePreviewRequest): TablePreview {
  const read = readTable(projectPath, request);
  if (read.ok === 'missing') {
    return { kind: 'missing' };
  }
  if (!read.ok) {
    return { kind: 'problem', code: read.problem.code, line: read.problem.at?.line, field: read.problem.at?.field };
  }
  return previewOfTable(read.table);
}

/** A read table as the dialog previews it; the sheet link step previews a fetched sheet the same way. */
export function previewOfTable(table: ParsedTable): Extract<TablePreview, { readonly kind: 'table' }> {
  const keys = csvFieldKeys(table.columns.map((column) => column.name));
  const columns = table.columns.map((column, index): PreviewColumn => {
    const values = table.rows.map((row) => row.cells[index] ?? '');
    const guess = guessCsvColumnType(values);
    return {
      name: column.name,
      key: keys[index] ?? column.name,
      guess: fieldTypeOfGuess(guess.type),
      optional: guess.optional,
      address: addressGaps(table, index),
    };
  });
  const shown = table.rows.slice(0, CSV_SOURCE_LIMITS.previewRowsMax);
  const rows = shown.map((row) => table.columns.map((_, index) => (row.cells[index] ?? '').slice(0, CSV_SOURCE_LIMITS.previewCellCharsMax)));
  const formulaCells = shown.flatMap((row, rowIndex) =>
    table.columns.flatMap((_, column) => (looksLikeCsvFormula(row.cells[column] ?? '') ? [{ row: rowIndex, column }] : [])),
  );
  return {
    kind: 'table',
    delimiter: table.dialect.delimiter,
    header: table.dialect.header,
    rowCount: table.rows.length,
    columns,
    rows,
    idSuggestion: suggestedAddress(columns),
    formulaCells,
    notes: table.notices.slice(0, CSV_SOURCE_LIMITS.notesMax).map((notice) => ({ code: notice.code, line: notice.at.line })),
  };
}

function readTable(
  projectPath: string,
  request: TablePreviewRequest,
): { readonly ok: true; readonly table: ParsedTable } | { readonly ok: false; readonly problem: CsvProblem } | { readonly ok: 'missing' } {
  const absolute = path.resolve(projectPath, request.file);
  assert(absolute.startsWith(`${path.resolve(projectPath)}${path.sep}`), 'A previewed file is inside the project');
  let bytes: Buffer;
  try {
    if (fs.statSync(absolute).size > CSV_LIMITS.bytesMax) {
      return { ok: false, problem: csvProblem('bytes-over-limit', undefined) };
    }
    bytes = fs.readFileSync(absolute);
  } catch {
    return { ok: 'missing' };
  }
  const text = decodeCsvBytes(bytes);
  if (!text.ok) {
    return { ok: false, problem: text.error };
  }
  const parsed = parseCsv(text.value, { delimiter: request.delimiter, header: request.header });
  return parsed.ok ? { ok: true, table: parsed.value } : { ok: false, problem: parsed.error };
}

/** The lines whose cell in a column gives no page address, and the lines that repeat an earlier one. */
export function addressGaps(table: Pick<ParsedTable, 'rows'>, column: number): AddressGaps {
  const seen = new Set<string>();
  const empty: number[] = [];
  const duplicate: number[] = [];
  for (const row of table.rows) {
    const slug = csvSlugOf(row.cells[column] ?? '');
    if (slug === '') {
      empty.push(row.line);
    } else if (seen.has(slug)) {
      duplicate.push(row.line);
    }
    seen.add(slug);
  }
  return {
    emptyLines: empty.slice(0, CSV_SOURCE_LIMITS.addressLinesMax),
    emptyCount: empty.length,
    duplicateLines: duplicate.slice(0, CSV_SOURCE_LIMITS.addressLinesMax),
    duplicateCount: duplicate.length,
  };
}

// `slug`, then `id`, then the first text column whose every row has its own address.
function suggestedAddress(columns: readonly PreviewColumn[]): string | undefined {
  const clean = (column: PreviewColumn) => column.address.emptyCount === 0 && column.address.duplicateCount === 0;
  const named = ['slug', 'id']
    .map((name) => columns.find((column) => column.name.toLowerCase() === name && clean(column)))
    .find((column) => column !== undefined);
  return (named ?? columns.find((column) => column.guess === 'text' && clean(column)))?.name;
}
