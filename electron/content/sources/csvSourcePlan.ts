// The files adding or removing a CSV source writes, worked out before anything is written. The Review changes step
// shows exactly these (highlighted code), and Add writes exactly these: it plans again and refuses when the plan's
// revision moved (the project changed while the dialog was open), so what was reviewed is what lands.
//
// Adding writes the collection into the content config (made when there is none), the loader file Stacki owns
// (src/loaders/table-file.ts, written once and kept when the person edited it), and for a new table its CSV file in
// src/data/. Nothing else. Removing takes the collection out of the config, and the loader when nothing else uses it
// and it is still as Stacki wrote it. The person's data file is never deleted.
import { createHash } from 'node:crypto';

import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { kindSupport, type AstroVersion } from '../../../shared/properties/cmsSources/astroSupport';
import { changedLines } from '../../../shared/properties/cmsSources/changedLines';
import type { CsvSourceSpec, PlannedFile, PlanRefusal, SourcePlan } from '../../../shared/properties/cmsSources/csvSourceContract';
import { hasSourceMarker } from '../../../shared/properties/cmsSources/loaderRecognition';
import { SOURCE_LOADER_FILES } from '../../../shared/properties/cmsSources/sourceKinds';
import { csvEntries } from '../../../shared/properties/dataSources/csv/csvEntries';
import { csvFieldKeys } from '../../../shared/properties/dataSources/csv/csvFieldKeys';
import { CSV_LOADER_SOURCE } from '../../../shared/properties/dataSources/csv/csvLoaderSource';
import { newCsvText } from '../../../shared/properties/dataSources/csv/csvWrite';
import { CONTENT_CONFIG_PATH } from '../astroCollectionConfig';
import type { ContentCollection } from '../contentEntries';
import { addCsvCollection, newConfigText, removeCollection, type CsvDeclaration } from './csvConfigPatch';
import { csvSourceOptions, loaderFile, readCsvSource } from './csvTable';
import { isEarlierLoader, readProjectFile, realChanges, type FileChange } from './sourceSteps';

const LOADER = SOURCE_LOADER_FILES['csv-file'];
// Another generated loader that imports the CSV codec from the table-file loader (sourceKinds.ts recipes).
const LOADER_DEPENDENTS = [SOURCE_LOADER_FILES['sheet-link']] as const;

/** The project facts a plan reads: its Astro, its collections as the config reader saw them, and its config file. */
export interface PlanContext {
  readonly projectPath: string;
  readonly astro: AstroVersion | undefined;
  readonly collections: readonly ContentCollection[];
  /** The config's project-relative path, or undefined when the project has none. */
  readonly configPath: string | undefined;
}

export type Planned = Result<readonly FileChange[], { readonly reason: PlanRefusal; readonly subject: string | undefined }>;

export function planAddCsv(context: PlanContext, spec: CsvSourceSpec): Planned {
  const support = kindSupport('csv-file', context.astro);
  if (support.kind === 'unsupported') {
    return refused(support.reason, undefined);
  }
  if (!/^[a-z][A-Za-z0-9]*$/.test(spec.collection) || context.collections.some((each) => each.name === spec.collection)) {
    return refused('name-taken', spec.collection);
  }
  const reader = context.collections.find((each) => each.loader?.kind === 'file' && loaderFile(each.loader) === spec.file);
  if (reader !== undefined) {
    return refused('already-added', reader.name);
  }
  const table = tableChange(context.projectPath, spec);
  if (!table.ok) {
    return table;
  }
  const declaration: CsvDeclaration = {
    collection: spec.collection,
    file: spec.file,
    delimiter: spec.delimiter,
    header: spec.header,
    idColumn: spec.idColumn,
    fields: table.value.fields,
  };
  const config = configChange(context, declaration);
  if (!config.ok) {
    return config;
  }
  const loader = loaderChange(context.projectPath);
  if (!loader.ok) {
    return loader;
  }
  const changes = realChanges([config.value, loader.value, ...(table.value.change === undefined ? [] : [table.value.change])]);
  assert(changes.length >= 1, 'Adding a source changes the config at least');
  return ok(changes);
}

export function planRemove(context: PlanContext, collection: string): Planned {
  const found = context.collections.find((each) => each.name === collection);
  if (found === undefined || csvSourceOptions(found.loader) === undefined || context.configPath === undefined) {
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
  const loader = readProjectFile(context.projectPath, LOADER);
  const dependents = LOADER_DEPENDENTS.some((file) => readProjectFile(context.projectPath, file) !== undefined);
  // Only a loader nothing uses, still exactly as Stacki wrote it, goes; an edited one is the person's.
  if (removed.value.loaderUnused && !dependents && loader !== undefined && (loader === CSV_LOADER_SOURCE || isEarlierLoader(loader))) {
    changes.push({ file: LOADER, before: loader, after: undefined });
  }
  return ok(changes);
}

/** The plan as the review shows it: each file's text after, the lines it wrote, and a revision naming it all. */
export function shownPlan(spec: unknown, changes: readonly FileChange[], kept: readonly string[]): SourcePlan {
  const files: PlannedFile[] = changes.map((change) => {
    if (change.after === undefined) {
      return { path: change.file, action: 'remove', text: change.before ?? '', changed: [] };
    }
    return {
      path: change.file,
      action: change.before === undefined ? 'create' : 'change',
      text: change.after,
      changed: changedLines(change.before, change.after),
    };
  });
  for (const file of kept) {
    files.push({ path: file, action: 'keep', text: '', changed: [] });
  }
  return { kind: 'plan', revision: planRevision(spec, changes), files };
}

/** What a plan rests on: the request and every file's text before and after. Add refuses when it moved. */
export function planRevision(spec: unknown, changes: readonly FileChange[]): string {
  const hash = createHash('sha256').update(JSON.stringify(spec));
  for (const change of changes) {
    hash.update(`\0${change.file}\0${change.before ?? '\u0001'}\0${change.after ?? '\u0001'}`);
  }
  return hash.digest('hex');
}

/** Files a plan leaves as they are on purpose: an edited loader file, kept for the person. */
export function keptFiles(projectPath: string, changes: readonly FileChange[]): readonly string[] {
  const loader = readProjectFile(projectPath, LOADER);
  const touched = changes.some((change) => change.file === LOADER);
  return loader !== undefined && loader !== CSV_LOADER_SOURCE && !isEarlierLoader(loader) && !touched ? [LOADER] : [];
}

function refused(reason: PlanRefusal, subject: string | undefined): Planned {
  return err({ reason, subject });
}

// The CSV's side of an add: an existing file read and checked as the build will read it, or a new table's text.
function tableChange(
  projectPath: string,
  spec: CsvSourceSpec,
): Result<
  { readonly fields: CsvDeclaration['fields']; readonly change: FileChange | undefined },
  { readonly reason: PlanRefusal; readonly subject: string | undefined }
> {
  const columns = spec.fields.map((field) => field.column);
  const keys = csvFieldKeys(columns);
  const current = readProjectFile(projectPath, spec.file);
  if (spec.origin.kind === 'new') {
    if (current !== undefined) {
      return err({ reason: 'file-exists', subject: spec.file });
    }
    const text = newCsvText(
      { columns: spec.header === 'first-row' ? columns : undefined, rows: [] },
      { delimiter: spec.delimiter, lineEnding: 'lf', byteOrderMark: 'none', trailingNewline: 'present', quoting: 'minimal' },
    );
    // A new table's rows come one at a time, each with its address: every other column starts optional.
    const fields = spec.fields.map((field, index) => ({ key: keys[index] ?? field.column, type: field.type, optional: field.column !== spec.idColumn }));
    return ok({ fields, change: { file: spec.file, before: undefined, after: text } });
  }
  if (current === undefined) {
    return err({ reason: 'file-missing', subject: spec.file });
  }
  const read = readCsvSource(projectPath, spec.file, spec);
  if (!read.ok) {
    return err({ reason: 'file-unreadable', subject: spec.file });
  }
  const table = read.value.table;
  if (table.columns.length !== columns.length || table.columns.some((column, index) => column.name !== columns[index])) {
    return err({ reason: 'columns-changed', subject: spec.file });
  }
  if (!csvEntries(table, spec.idColumn).ok) {
    return err({ reason: 'address-problems', subject: spec.file });
  }
  const fields = spec.fields.map((field, index) => ({
    key: keys[index] ?? field.column,
    type: field.type,
    optional: field.column !== spec.idColumn && table.rows.some((row) => (row.cells[index] ?? '') === ''),
  }));
  return ok({ fields, change: undefined });
}

function configChange(
  context: PlanContext,
  declaration: CsvDeclaration,
): Result<FileChange, { readonly reason: PlanRefusal; readonly subject: string | undefined }> {
  const path = context.configPath ?? CONTENT_CONFIG_PATH;
  const before = context.configPath === undefined ? undefined : readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return ok({ file: path, before: undefined, after: newConfigText(declaration) });
  }
  const added = addCsvCollection(before, declaration, path);
  if (!added.ok) {
    return err({ reason: added.error === 'name-taken' ? 'name-taken' : 'config-code', subject: added.error === 'name-taken' ? declaration.collection : path });
  }
  return ok({ file: path, before, after: added.value });
}

// The loader file: written when absent, left alone when it is Stacki's (as written, or edited by the person), and a
// refusal when that path holds somebody else's file, which Stacki would not recognise as its loader.
function loaderChange(projectPath: string): Result<FileChange, { readonly reason: PlanRefusal; readonly subject: string | undefined }> {
  const current = readProjectFile(projectPath, LOADER);
  if (current === undefined) {
    return ok({ file: LOADER, before: undefined, after: CSV_LOADER_SOURCE });
  }
  if (!hasSourceMarker(current, 'csv-file')) {
    return err({ reason: 'loader-foreign', subject: LOADER });
  }
  return ok({ file: LOADER, before: current, after: isEarlierLoader(current) ? CSV_LOADER_SOURCE : current });
}
