// The CSV step's decisions as pure values: the collection name a file suggests, where a new table goes, the field
// types the person ends up with, the page address column's gaps, and the spec the host plans from. The step
// component (CsvSourceStep.tsx) only draws these; every rule is here, so it is tested without a window.
import { assert } from '../../../../../shared/core/assert';
import { parseAstroCollectionName } from '../../../../../shared/properties/astroContent';
import type { CsvFieldType } from '../../../../../shared/properties/cmsSources/csvFields';
import { CSV_SOURCE_LIMITS, type CsvSourceSpec, type PreviewColumn, type TablePreview } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import type { TableDelimiter } from '../../../../../shared/properties/cmsSources/sourceConfig';
import { csvFieldKeys, csvSlugOf } from '../../../../../shared/properties/dataSources/csv/csvFieldKeys';
import type { CsvDelimiterChoice, CsvHeaderMode } from '../../../../../shared/properties/dataSources/csv/csvTypes';

/** Where a new table is written. */
export const NEW_TABLE_FOLDER = 'src/data';

/** The columns a new table starts with: an address column and a title. */
export const NEW_TABLE_COLUMNS: readonly string[] = ['slug', 'title'];

/** What the step holds while the person sets the source up. */
export type CsvStepState =
  | {
      readonly origin: 'existing';
      readonly file: string | undefined;
      readonly delimiter: CsvDelimiterChoice;
      readonly header: CsvHeaderMode;
      readonly idColumn: string | undefined;
      /** Types the person changed, by column name; every other column keeps its guess. */
      readonly types: Readonly<Record<string, CsvFieldType>>;
      readonly collection: string;
    }
  | {
      readonly origin: 'new';
      readonly name: string;
      readonly columns: readonly string[];
      readonly idColumn: string;
      readonly types: Readonly<Record<string, CsvFieldType>>;
    };

export const START_EXISTING: CsvStepState = {
  origin: 'existing',
  file: undefined,
  delimiter: 'detect',
  header: 'first-row',
  idColumn: undefined,
  types: {},
  collection: '',
};
export const START_NEW: CsvStepState = { origin: 'new', name: '', columns: NEW_TABLE_COLUMNS, idColumn: 'slug', types: {} };

/** The collection name a file or a typed name suggests: `team-members.csv` → `teamMembers`; undefined when none fits. */
export function collectionNameOf(label: string): string | undefined {
  const base =
    label
      .split('/')
      .pop()
      ?.replace(/\.(csv|tsv)$/i, '') ?? '';
  try {
    return parseAstroCollectionName(base);
  } catch {
    return undefined;
  }
}

/** The file a new table named `name` is written to. */
export function newTableFile(name: string): string | undefined {
  const slug = csvSlugOf(name);
  return slug === '' ? undefined : `${NEW_TABLE_FOLDER}/${slug}.csv`;
}

/** A column's field type: the person's choice, else the guess. */
export function typeOf(state: CsvStepState, column: Pick<PreviewColumn, 'name' | 'guess'>): CsvFieldType {
  return state.types[column.name] ?? column.guess;
}

/** The address column's problems in the preview: empty and repeated page addresses, by line. */
export function addressGaps(preview: Extract<TablePreview, { kind: 'table' }>, idColumn: string | undefined): PreviewColumn['address'] | undefined {
  const column = preview.columns.find((each) => each.name === idColumn);
  return column?.address;
}

/** Whether every row of the chosen address column gives its own page address. */
export function addressesClean(gaps: PreviewColumn['address'] | undefined): boolean {
  if (gaps === undefined) {
    return false;
  }
  return gaps.emptyCount === 0 && gaps.duplicateCount === 0;
}

/** The lines named in a tooltip: the first few, then how many more. */
export function linesText(lines: readonly number[], total: number, formatList: (items: readonly string[]) => string): string {
  const shown = lines.slice(0, 5).map(String);
  assert(shown.length <= total || total === 0, 'A gap lists no more lines than it has');
  return total > shown.length ? formatList([...shown, `+${total - shown.length}`]) : formatList(shown);
}

/** Why a new table's columns cannot be used yet, as a catalog key; undefined when they can. */
export function newColumnsProblem(columns: readonly string[]): 'cmsSources.csv.columnNameEmpty' | 'cmsSources.csv.columnNameTaken' | undefined {
  const names = columns.map((name) => name.trim());
  if (names.some((name) => name === '')) {
    return 'cmsSources.csv.columnNameEmpty';
  }
  if (new Set(names).size !== names.length) {
    return 'cmsSources.csv.columnNameTaken';
  }
  return undefined;
}

/** The spec the host plans from, or undefined while something is missing (the primary button stays off). */
export function specOf(state: CsvStepState, preview: TablePreview | undefined): CsvSourceSpec | undefined {
  if (state.origin === 'new') {
    return newSpec(state);
  }
  if (state.file === undefined || preview?.kind !== 'table' || state.idColumn === undefined) {
    return undefined;
  }
  if (!addressesClean(addressGaps(preview, state.idColumn))) {
    return undefined;
  }
  const collection = collectionNameOf(state.collection);
  if (collection === undefined) {
    return undefined;
  }
  const delimiter: TableDelimiter = preview.delimiter;
  return {
    collection,
    file: state.file,
    origin: { kind: 'existing' },
    delimiter,
    header: preview.header,
    idColumn: state.idColumn,
    fields: preview.columns.map((column) => ({ column: column.name, type: typeOf(state, column) })),
  };
}

function newSpec(state: Extract<CsvStepState, { origin: 'new' }>): CsvSourceSpec | undefined {
  const collection = collectionNameOf(state.name);
  const file = newTableFile(state.name);
  const columns = state.columns.map((name) => name.trim());
  if (collection === undefined || file === undefined || newColumnsProblem(columns) !== undefined) {
    return undefined;
  }
  if (columns.length === 0 || columns.length > CSV_SOURCE_LIMITS.columnsMax || !columns.includes(state.idColumn)) {
    return undefined;
  }
  // Two names that make the same field key would collide in the schema.
  if (new Set(csvFieldKeys(columns)).size !== columns.length) {
    return undefined;
  }
  return {
    collection,
    file,
    origin: { kind: 'new' },
    delimiter: 'comma',
    header: 'first-row',
    idColumn: state.idColumn,
    fields: columns.map((column) => ({ column, type: state.types[column] ?? 'text' })),
  };
}

/** A preview's suggested address column, unless the person chose one that is still a column. */
export function idColumnAfterPreview(chosen: string | undefined, preview: TablePreview): string | undefined {
  if (preview.kind !== 'table') {
    return undefined;
  }
  if (chosen !== undefined && preview.columns.some((column) => column.name === chosen)) {
    return chosen;
  }
  return preview.idSuggestion ?? preview.columns[0]?.name;
}
