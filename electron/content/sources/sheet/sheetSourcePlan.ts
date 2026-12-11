// The files adding, re-linking or removing a sheet source writes, worked out before anything is written (the same
// review-then-write flow as the CSV source, csvSourcePlan.ts): the Review changes step shows exactly these, and the
// write plans again and refuses when the plan's revision moved.
//
// Adding writes the collection into the content config (made when there is none), the two loader files Stacki owns
// (src/loaders/table-file.ts holds the CSV codec and the column helpers, src/loaders/sheet-link.ts fetches; each
// written once and kept when the person edited it), and, when the person keeps it on, the saved copy of the rows
// (src/data/<name>.snapshot.csv). Replacing the link changes only the link in the config (and the saved copy's rows).
// Removing takes the collection out of the config, and each loader file nothing uses any more that is still exactly
// as Stacki wrote it. The saved copy is never deleted: it is the person's data.
import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import { toRecord } from '../../../../shared/core/record';
import { kindSupport } from '../../../../shared/properties/cmsSources/astroSupport';
import type { PlanRefusal } from '../../../../shared/properties/cmsSources/csvSourceContract';
import { hasSourceMarker } from '../../../../shared/properties/cmsSources/loaderRecognition';
import { SHEET_LOADER_SOURCE } from '../../../../shared/properties/cmsSources/sheet/sheetLoaderSource';
import type { SheetLink } from '../../../../shared/properties/cmsSources/sheet/sheetLink';
import type { SheetSourceSpec } from '../../../../shared/properties/cmsSources/sheet/sheetSourceContract';
import { SOURCE_LOADER_FILES, type GeneratedSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import { csvEntries } from '../../../../shared/properties/dataSources/csv/csvEntries';
import { csvFieldKeys } from '../../../../shared/properties/dataSources/csv/csvFieldKeys';
import { CSV_LOADER_SOURCE } from '../../../../shared/properties/dataSources/csv/csvLoaderSource';
import { parseCsv } from '../../../../shared/properties/dataSources/csv/csvParse';
import type { ParsedTable } from '../../../../shared/properties/dataSources/csv/csvTypes';
import { CONTENT_CONFIG_PATH } from '../../astroCollectionConfig';
import { addLoaderCollection, newLoaderConfigText, removeCollection, type LoaderDeclaration } from '../csvConfigPatch';
import type { PlanContext, Planned } from '../csvSourcePlan';
import { isEarlierLoader, readProjectFile, realChanges, type FileChange } from '../sourceSteps';
import type { FetchedSheet } from './sheetFetch';
import { sheetLoaderCall, replaceSheetUrl } from './sheetConfigPatch';
import { sheetSourceOptions } from './sheetListing';

const CSV_LOADER = SOURCE_LOADER_FILES['csv-file'];
const SHEET_LOADER = SOURCE_LOADER_FILES['sheet-link'];

/** Where a source's saved copy goes: beside the site's other data, named by its collection. */
export function snapshotPathOf(collection: string): string {
  assert(/^[a-z][A-Za-z0-9]*$/.test(collection), 'A saved copy is named by a plain collection name');
  return `src/data/${collection}.snapshot.csv`;
}

export function planAddSheet(context: PlanContext, spec: SheetSourceSpec, link: SheetLink, fetched: FetchedSheet): Planned {
  const support = kindSupport('sheet-link', context.astro);
  if (support.kind === 'unsupported') {
    return refused(support.reason, undefined);
  }
  if (!/^[a-z][A-Za-z0-9]*$/.test(spec.collection) || context.collections.some((each) => each.name === spec.collection)) {
    return refused('name-taken', spec.collection);
  }
  const table = sheetTable(fetched.text, spec);
  if (!table.ok) {
    return table;
  }
  const columns = spec.fields.map((field) => field.column);
  const keys = csvFieldKeys(columns);
  const snapshot = spec.snapshot === 'save' ? snapshotPathOf(spec.collection) : undefined;
  const declaration: LoaderDeclaration = {
    collection: spec.collection,
    call: sheetLoaderCall({ url: link.exportUrl, idColumn: spec.idColumn, delimiter: spec.delimiter, header: spec.header, snapshot }),
    // A sheet changes after it is added: every column but the address may be empty in a later fetch, so none is required.
    fields: spec.fields.map((field, index) => ({ key: keys[index] ?? field.column, type: field.type, optional: field.column !== spec.idColumn })),
  };
  const config = configChange(context, declaration);
  if (!config.ok) {
    return config;
  }
  const loaders = [
    loaderChange(context.projectPath, CSV_LOADER, CSV_LOADER_SOURCE, 'csv-file'),
    loaderChange(context.projectPath, SHEET_LOADER, SHEET_LOADER_SOURCE, 'sheet-link'),
  ];
  const changes: FileChange[] = [config.value];
  for (const loader of loaders) {
    if (!loader.ok) {
      return loader;
    }
    changes.push(loader.value);
  }
  if (snapshot !== undefined) {
    const current = readProjectFile(context.projectPath, snapshot);
    if (current !== undefined && current !== fetched.text) {
      return refused('file-exists', snapshot);
    }
    changes.push({ file: snapshot, before: current, after: fetched.text });
  }
  const real = realChanges(changes);
  assert(real.length >= 1, 'Adding a source changes the config at least');
  return ok(real);
}

export function planReplaceSheetLink(context: PlanContext, collection: string, link: SheetLink, fetched: FetchedSheet): Planned {
  const found = context.collections.find((each) => each.name === collection);
  const options = found === undefined ? undefined : sheetSourceOptions(context.projectPath, found);
  if (found === undefined || options === undefined || context.configPath === undefined) {
    return refused('not-a-source', collection);
  }
  const table = sheetTable(fetched.text, { delimiter: options.delimiter, header: options.header, idColumn: options.idColumn, fields: undefined });
  if (!table.ok) {
    return table;
  }
  // The new link must give the same columns: the schema, and every page bound to it, name them.
  const keys = csvFieldKeys(table.value.columns.map((column) => column.name));
  const schemaKeys = Object.keys(toRecord(toRecord(found.schema)?.['properties']) ?? {});
  if (schemaKeys.length > 0 && (keys.length !== schemaKeys.length || keys.some((key) => !schemaKeys.includes(key)))) {
    return refused('columns-changed', link.kind === 'csv-link' ? link.host : undefined);
  }
  const before = readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return refused('not-a-source', collection);
  }
  const replaced = replaceSheetUrl(before, collection, link.exportUrl);
  if (!replaced.ok) {
    return refused('config-code', context.configPath);
  }
  const changes: FileChange[] = [{ file: context.configPath, before, after: replaced.value }];
  if (options.snapshot !== undefined) {
    changes.push({ file: options.snapshot, before: readProjectFile(context.projectPath, options.snapshot), after: fetched.text });
  }
  return ok(realChanges(changes));
}

export function planRemoveSheet(context: PlanContext, collection: string): Planned {
  const found = context.collections.find((each) => each.name === collection);
  const options = found === undefined ? undefined : sheetSourceOptions(context.projectPath, found);
  if (options === undefined || context.configPath === undefined) {
    return refused('not-a-source', collection);
  }
  const before = readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return refused('not-a-source', collection);
  }
  const removed = removeCollection(before, collection);
  if (!removed.ok) {
    return refused('config-code', context.configPath);
  }
  const changes: FileChange[] = [{ file: context.configPath, before, after: removed.value.text }];
  // Only a loader nothing imports any more, still exactly as Stacki wrote it, goes; an edited one is the person's.
  const sheetLoader = readProjectFile(context.projectPath, SHEET_LOADER);
  const sheetGoes = removed.value.unusedLoaders.includes(SHEET_LOADER) && sheetLoader === SHEET_LOADER_SOURCE;
  if (sheetGoes) {
    changes.push({ file: SHEET_LOADER, before: sheetLoader, after: undefined });
  }
  // The CSV loader holds the sheet loader's codec: it goes only when the config no longer uses it and no sheet
  // loader is left to import it.
  const csvLoader = readProjectFile(context.projectPath, CSV_LOADER);
  const sheetStays = sheetLoader !== undefined && !sheetGoes;
  if (removed.value.loaderUnused && !sheetStays && csvLoader !== undefined && (csvLoader === CSV_LOADER_SOURCE || isEarlierLoader(csvLoader))) {
    changes.push({ file: CSV_LOADER, before: csvLoader, after: undefined });
  }
  return ok(changes);
}

function refused(reason: PlanRefusal, subject: string | undefined): Planned {
  return err({ reason, subject });
}

// The fetched CSV read as the loader will read it, its columns those the person set up, every row with its own address.
function sheetTable(
  text: string,
  spec: Pick<SheetSourceSpec, 'delimiter' | 'header' | 'idColumn'> & { readonly fields: SheetSourceSpec['fields'] | undefined },
): Result<ParsedTable, { readonly reason: PlanRefusal; readonly subject: string | undefined }> {
  const parsed = parseCsv(text, { delimiter: spec.delimiter, header: spec.header });
  if (!parsed.ok) {
    return err({ reason: 'file-unreadable', subject: undefined });
  }
  const columns = parsed.value.columns.map((column) => column.name);
  if (spec.fields !== undefined && (columns.length !== spec.fields.length || spec.fields.some((field, index) => field.column !== columns[index]))) {
    return err({ reason: 'columns-changed', subject: undefined });
  }
  if (!columns.includes(spec.idColumn)) {
    return err({ reason: 'id-column-missing', subject: undefined });
  }
  if (!csvEntries(parsed.value, spec.idColumn).ok) {
    return err({ reason: 'address-problems', subject: undefined });
  }
  return ok(parsed.value);
}

function configChange(
  context: PlanContext,
  declaration: LoaderDeclaration,
): Result<FileChange, { readonly reason: PlanRefusal; readonly subject: string | undefined }> {
  const path = context.configPath ?? CONTENT_CONFIG_PATH;
  const before = context.configPath === undefined ? undefined : readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return ok({ file: path, before: undefined, after: newLoaderConfigText(declaration) });
  }
  const added = addLoaderCollection(before, declaration, path);
  if (!added.ok) {
    return err({ reason: added.error === 'name-taken' ? 'name-taken' : 'config-code', subject: added.error === 'name-taken' ? declaration.collection : path });
  }
  return ok({ file: path, before, after: added.value });
}

// A loader file: written when absent, left alone when it is Stacki's (as written, or edited by the person), and a
// refusal when that path holds somebody else's file, which Stacki would not recognise as its loader.
function loaderChange(
  projectPath: string,
  file: string,
  text: string,
  kind: GeneratedSourceKind,
): Result<FileChange, { readonly reason: PlanRefusal; readonly subject: string | undefined }> {
  const current = readProjectFile(projectPath, file);
  if (current === undefined) {
    return ok({ file, before: undefined, after: text });
  }
  if (!hasSourceMarker(current, kind)) {
    return err({ reason: 'loader-foreign', subject: file });
  }
  return ok({ file, before: current, after: isEarlierLoader(current) ? text : current });
}
