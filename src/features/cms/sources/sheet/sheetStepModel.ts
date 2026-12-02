// The sheet link step's decisions as pure values: what the step holds, the collection name a link suggests, the saved
// copy's path, the field types the person ends up with, and the spec the host plans from. The step component
// (SheetSourceStep.tsx) only draws these, so every rule is tested without a window.
import { assert } from '../../../../../shared/core/assert';
import type { CsvFieldType } from '../../../../../shared/properties/cmsSources/csvFields';
import type { PreviewColumn, TablePreview } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { parseSheetLink } from '../../../../../shared/properties/cmsSources/sheet/sheetLink';
import type { SheetLinkSummary, SheetSourceSpec, SnapshotChoice } from '../../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import type { CsvDelimiterChoice, CsvHeaderMode } from '../../../../../shared/properties/dataSources/csv/csvTypes';
import { addressesClean, addressGaps, collectionNameOf } from '../csv/csvStepModel';

/** What the step holds while the person sets the source up. */
export interface SheetStepState {
  /** The link as typed. */
  readonly link: string;
  /** The link the shown preview was fetched from; the preview belongs to it only. */
  readonly loadedLink: string | undefined;
  readonly delimiter: CsvDelimiterChoice;
  readonly header: CsvHeaderMode;
  readonly idColumn: string | undefined;
  /** Types the person changed, by column name; every other column keeps its guess. */
  readonly types: Readonly<Record<string, CsvFieldType>>;
  readonly collection: string;
  readonly snapshot: SnapshotChoice;
}

export const SHEET_START: SheetStepState = {
  link: '',
  loadedLink: undefined,
  delimiter: 'detect',
  header: 'first-row',
  idColumn: undefined,
  types: {},
  collection: '',
  // On by default: a clean build (CI) has no Astro cache, so without a saved copy a sheet that is down fails it.
  snapshot: 'save',
};

/** Whether the typed link can be fetched at all: the toast names why not before anything is sent. */
export function linkReady(link: string): boolean {
  return parseSheetLink(link).ok;
}

/** The name a link suggests: a CSV file's name (`team-members.csv` → `teamMembers`); none for a Google sheet. */
export function collectionNameOfLink(link: SheetLinkSummary): string | undefined {
  if (link.kind !== 'csv-link') {
    return undefined;
  }
  const file = new URL(link.exportUrl).pathname.split('/').pop() ?? '';
  return collectionNameOf(decodeURIComponent(file).replace(/\.(csv|tsv|txt)$/i, ''));
}

/** Where the saved copy goes for a collection name, shown in its tooltip; undefined while the name is not usable. */
export function snapshotFileOf(collection: string): string | undefined {
  const name = collectionNameOf(collection);
  return name === undefined ? undefined : `src/data/${name}.snapshot.csv`;
}

/** A column's field type: the person's choice, else the guess. */
export function sheetTypeOf(state: SheetStepState, column: Pick<PreviewColumn, 'name' | 'guess'>): CsvFieldType {
  return state.types[column.name] ?? column.guess;
}

/** The state after a new preview: a chosen address column that is still a column stays, else the suggestion. */
export function afterPreview(state: SheetStepState, preview: TablePreview, link: SheetLinkSummary): SheetStepState {
  if (preview.kind !== 'table') {
    return { ...state, idColumn: undefined };
  }
  const kept = state.idColumn !== undefined && preview.columns.some((column) => column.name === state.idColumn);
  const idColumn = kept ? state.idColumn : (preview.idSuggestion ?? preview.columns[0]?.name);
  const collection = state.collection === '' ? (collectionNameOfLink(link) ?? '') : state.collection;
  return { ...state, idColumn, collection };
}

/** The spec the host plans from, or undefined while something is missing (the primary button stays off). */
export function sheetSpecOf(state: SheetStepState, preview: TablePreview | undefined): SheetSourceSpec | undefined {
  if (state.loadedLink === undefined || state.loadedLink !== state.link.trim() || preview?.kind !== 'table' || state.idColumn === undefined) {
    return undefined;
  }
  if (!addressesClean(addressGaps(preview, state.idColumn))) {
    return undefined;
  }
  const collection = collectionNameOf(state.collection);
  if (collection === undefined) {
    return undefined;
  }
  const spec: SheetSourceSpec = {
    collection,
    link: state.loadedLink,
    delimiter: preview.delimiter,
    header: preview.header,
    idColumn: state.idColumn,
    fields: preview.columns.map((column) => ({ column: column.name, type: sheetTypeOf(state, column) })),
    snapshot: state.snapshot,
  };
  assert(
    spec.fields.some((field) => field.column === spec.idColumn),
    'The address column is one of the columns',
  );
  return spec;
}
