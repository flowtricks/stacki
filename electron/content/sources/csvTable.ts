// A CSV source's file read the way its generated loader reads it (csvLoaderSource.ts), so the CMS table lists exactly
// the entries the build makes: the same columns, the same field keys, the same ids (the address column's slug), the
// same empty cells left out. The descriptor on the collection's loader says how to read it (delimiter, header row,
// address column); the shared codec does the reading. Values are shown as the schema reads them: a number column's
// cell as a number, a true/false column's as a boolean, everything else as its text.
import fs from 'node:fs';

import { assert } from '../../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { toRecord } from '../../../shared/core/record';
import { err, ok, type Result } from '../../../shared/core/result';
import { cellValue, csvFieldTypeOfPattern } from '../../../shared/properties/cmsSources/csvFields';
import { parseSourceConfig, type SourceConfig } from '../../../shared/properties/cmsSources/sourceConfig';
import { decodeCsvBytes } from '../../../shared/properties/dataSources/csv/csvDecode';
import { csvEntries } from '../../../shared/properties/dataSources/csv/csvEntries';
import { csvFieldKeys } from '../../../shared/properties/dataSources/csv/csvFieldKeys';
import { parseCsv } from '../../../shared/properties/dataSources/csv/csvParse';
import { csvProblem } from '../../../shared/properties/dataSources/csv/csvProblems';
import type { CsvProblem, ParsedTable } from '../../../shared/properties/dataSources/csv/csvTypes';
import { cmsSourcePath } from '../../lib/contentPaths';

export type CsvSourceOptions = Extract<SourceConfig, { readonly kind: 'csv-file' }>;

/** A loader as the config reader describes it; only what a CSV source needs. */
interface LoaderFacts {
  readonly kind?: string;
  readonly file?: string;
}

/**
 * How a collection's loader reads its CSV, from the plain `source` descriptor Stacki's tableFile() and tableParser()
 * carry; undefined for any other loader. Whether the descriptor is trusted as Stacki's (the marker in the loader file)
 * is the registry's question (loaderRecognition.ts): this only says how the rows are read.
 */
export function csvSourceOptions(loader: unknown): CsvSourceOptions | undefined {
  const value = toRecord(loader);
  if (value === undefined || value['kind'] !== 'file' || value['parser'] !== true) {
    return undefined;
  }
  const config = parseSourceConfig(value['parserSource'] ?? value['source']);
  return config.ok && config.value.kind === 'csv-file' ? config.value : undefined;
}

/** The project-relative file a file() loader reads. */
export function loaderFile(loader: LoaderFacts | undefined): string {
  const file = typeof loader?.file === 'string' ? loader.file : '';
  return file.replace(/\\/g, '/').replace(/^\.\//, '');
}

export interface ReadTable {
  /** The file's text exactly as read, the witness of any write. */
  readonly text: string;
  readonly table: ParsedTable;
  readonly keys: readonly string[];
}

/** The file's table, read in the source's own dialect; a file too large for one string or not UTF-8 is its problem, in words. */
export function readCsvSource(projectPath: string, file: string, options: Pick<CsvSourceOptions, 'delimiter' | 'header'>): Result<ReadTable, CsvProblem> {
  const absolute = cmsSourcePath(projectPath, file);
  let bytes: Buffer;
  try {
    if (fs.statSync(absolute).size > PLATFORM_LIMITS.stringUnitsMax) {
      return err(csvProblem('bytes-over-limit', undefined));
    }
    bytes = fs.readFileSync(absolute);
  } catch {
    return err(csvProblem('edit-row-missing', undefined));
  }
  const text = decodeCsvBytes(bytes);
  if (!text.ok) {
    return text;
  }
  const parsed = parseCsv(text.value, { delimiter: options.delimiter, header: options.header });
  if (!parsed.ok) {
    return parsed;
  }
  const keys = csvFieldKeys(parsed.value.columns.map((column) => column.name));
  assert(keys.length === parsed.value.columns.length, 'Every column has a field key');
  return ok({ text: text.value, table: parsed.value, keys });
}

/** How a column's cells are shown, from the collection's JSON Schema: the loader helpers' patterns mark them. */
export type CellKind = 'number' | 'boolean' | 'text';

export function cellKinds(schema: unknown, keys: readonly string[]): ReadonlyMap<string, CellKind> {
  const properties = toRecord(toRecord(schema)?.['properties']) ?? {};
  const kinds = new Map<string, CellKind>();
  for (const key of keys) {
    const node = toRecord(properties[key]);
    const type = csvFieldTypeOfPattern(node?.['pattern']);
    kinds.set(key, type === 'number' ? 'number' : type === 'boolean' ? 'boolean' : 'text');
  }
  assert(kinds.size <= keys.length, 'One kind per field');
  return kinds;
}

/** One entry as the CMS lists it: the build's id and fields, and the row it is in, by its place among the rows. */
export interface CsvSourceEntry {
  readonly id: string;
  readonly row: number;
  readonly data: Readonly<Record<string, unknown>>;
}

/** The entries the build makes from the table, or the problem the build would fail with. */
export function csvSourceEntries(
  read: ReadTable,
  options: Pick<CsvSourceOptions, 'idColumn'>,
  kinds: ReadonlyMap<string, CellKind>,
): Result<readonly CsvSourceEntry[], CsvProblem> {
  const entries = csvEntries(read.table, options.idColumn);
  if (!entries.ok) {
    return entries;
  }
  const listed = entries.value.map((entry, row) => {
    const data: Record<string, unknown> = {};
    for (const [key, text] of Object.entries(entry.data)) {
      data[key] = cellValue(text, kinds.get(key) ?? 'text');
    }
    return { id: entry.id, row, data };
  });
  assert(listed.length === read.table.rows.length, 'One entry per row');
  return ok(listed);
}
