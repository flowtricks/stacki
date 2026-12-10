// A project's Astro content collections, answering the calls the CMS panel's
// connected-CMS views make (cmsRemoteService.ts does the same for Sanity), so
// the panel draws them with the same table and item editor. Desktop calls it
// from its content handlers; Stacki Studio runs those same handlers on its
// server, inside the staging directory its CMS route commits from.
//
// Collections whose entries live in files — a glob loader's one file per entry,
// or a file loader's records in one data file — are listed; one built by a
// loader in the project's code is not, since anything written to it would be
// rebuilt away on the next sync. New entries and deletes are offered for glob
// collections, where an entry is a file of its own.
//
// An entry is named by `<collection>.<hash of its id>`: the remote views key
// their caches by document id across collections, and an Astro id can hold
// slashes and spaces a remote id may not.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../shared/core/assert';
import { toArray, toRecord } from '../../shared/core/record';
import { createProjectText } from '../documents/documentWrites';
import { cmsDirectoryPath, cmsSourcePath } from '../lib/contentPaths';
import {
  CMS_REMOTE_LIMITS,
  REMOTE_TEMPLATE_ID,
  remoteCell,
  type RemoteCell,
  type RemoteCollection,
  type RemoteDocument,
  type RemoteDocumentField,
  type RemoteDocumentList,
  type RemoteMove,
  type RemoteDocumentSummary,
  type RemoteWrite,
} from '../../shared/properties/cmsRemote';
import { REMOTE_SCHEMA_LIMITS, parseRemoteValue, type RemoteOption, type RemoteSchemaField, type RemoteValue } from '../../shared/properties/cmsRemoteSchema';
import { astroSchemaFields, labelize, referencedCollections } from './astroRemoteSchema';
import { createAstroCollection } from './astroCollectionConfig';
import { changeCollectionSettings, readCollectionSettings, renameEntryInSources } from './astroCollectionSettings';
import type { CollectionSettings, SettingsChange } from '../../shared/properties/collectionSettings';
import { addDataRecord, removeDataRecords } from './astroDataRecords';
import { entryImage, projectImage, withInferredReferences, type RecordCollection } from './astroRecordReferences';

export { projectImage };
import { globMatcher, listEntries, writeEntry, type ContentCollection, type Entry } from './contentEntries';
import type { ParserRunner } from './sources/buildCheck';
import { collectionSourceOf, isListedSource, withBuildChecks } from './sources/collectionSources';
import { applyRename, entryRenameLock, planRename } from './contentRefs';
import { DescribedError } from '../../shared/properties/describedError';
import { described, messageRef, type Described } from '../../shared/properties/i18n/messageRef';
import { ENTRY_SLUG_LIMITS, splitEntryId, type EntrySlug } from '../../shared/properties/entrySlug';
import { rowOrderIsPageOrder } from '../../shared/properties/cmsSources/astroSupport';
import type {
  CellInput,
  CsvGesture,
  CsvSourceSpec,
  SourcePlan,
  SourcePlanRequest,
  SourceStart,
  SourceStep,
  StepDirection,
  TablePreview,
  TablePreviewRequest,
} from '../../shared/properties/cmsSources/csvSourceContract';
import { installedAstroVersion } from './sources/astroInstalled';
import { csvSourceService } from './sources/csvSourceService';
import { sheetSourceService } from './sources/sheet/sheetSourceService';
import type { SheetEdit, SheetPreview, SheetRead, SheetRefreshed, SheetStatus } from '../../shared/properties/cmsSources/sheet/sheetSourceContract';
import type { SafeFetch } from '../lib/safeFetch/safeFetch';
import { planRestSource } from './sources/rest/restSourcePlan';
import { feedSourceService, type FeedNetwork, type FeedSourceService } from './sources/feed/feedSourceService';
import type { FeedEditRequest, FeedPreview, FeedReadRequest, FeedRefreshAnswer } from '../../shared/properties/cmsSources/feedSourceContract';
import { csvSourceOptions } from './sources/csvTable';
import type { CollectionSource } from '../../shared/properties/cmsSources/collectionSource';
import { ORDER_FIELD, nextOrderValue, orderFieldOf, orderValueOf, planOrderMove, sortByOrder } from './contentOrder';

export interface AstroRemoteService {
  readonly collections: () => Promise<RemoteCollection[]>;
  /** One collection's entries, each with the `columns` fields' values to show beside it. */
  readonly documents: (collection: string, columns?: readonly string[]) => Promise<RemoteDocumentList>;
  readonly document: (id: string) => Promise<RemoteDocument>;
  /** A collection's fields with no values, edited before a new entry is created. */
  readonly template: (collection: string) => Promise<RemoteDocument>;
  readonly write: (write: RemoteWrite) => Promise<RemoteDocument>;
  /** Renames an entry's id to `slug` in its folder, with every reference and getEntry() call to it. */
  readonly rename: (id: string, slug: string) => Promise<RemoteDocument>;
  readonly create: (collection: string) => Promise<RemoteDocumentSummary>;
  readonly remove: (ids: readonly string[]) => Promise<number>;
  /** Drags an entry of a collection ordered by a number field (contentOrder.ts) and answers the list in its new order. */
  readonly move: (move: RemoteMove) => Promise<RemoteDocumentList>;
  readonly createCollection: (name: string) => Promise<RemoteCollection>;
  /** A collection's settings (astroCollectionSettings.ts), and a change to them. */
  readonly settings: (name: string) => Promise<CollectionSettings>;
  readonly changeSettings: (name: string, change: SettingsChange) => Promise<CollectionSettings>;
  /** The Add source dialog's reads (cmsSources/csvSourceContract.ts). */
  readonly sourceStart: () => Promise<SourceStart>;
  readonly tablePreview: (request: TablePreviewRequest) => Promise<TablePreview>;
  readonly sourcePlan: (request: SourcePlanRequest) => Promise<SourcePlan>;
  /** Adds or removes a CSV source as its reviewed plan said; one undo step each. */
  readonly sourceAdd: (spec: CsvSourceSpec, revision: string) => Promise<SourceStep>;
  readonly sourceRemove: (collection: string, revision: string) => Promise<SourceStep>;
  /** One gesture on a CSV source's table: one write, one undo step. */
  readonly tableEdit: (collection: string, gesture: CsvGesture) => Promise<SourceStep>;
  readonly sourceRevert: (token: string, direction: StepDirection) => Promise<SourceStep>;
  /** A Google Sheet or CSV link source's preview and status, and its edits (sources/sheet/sheetSourceService.ts). */
  readonly sheetRead: (request: SheetRead) => Promise<SheetPreview | SheetStatus>;
  readonly sheetEdit: (request: SheetEdit) => Promise<SourceStep | SheetRefreshed>;
  /** A feed source's reads and changes (cmsSources/feedSourceContract.ts, sources/feed/feedSourceService.ts). */
  readonly feedRead: (request: FeedReadRequest) => Promise<FeedPreview>;
  readonly feedEdit: (request: FeedEditRequest) => Promise<SourceStep | FeedRefreshAnswer>;
}

/**
 * What the host supplies: the content config as its boundary parsed it, read
 * afresh on every call so a config edit shows at once, and what becomes of a
 * deleted entry's file (Desktop moves it to the Trash).
 */
export interface AstroRemoteHost {
  readonly readConfig: () => Promise<AstroContentConfig>;
  readonly trash: (file: string) => Promise<void>;
  /**
   * Runs a parsed file() collection's parser in the config reader, so the panel lists the rows the build makes
   * (sources/buildCheck.ts). Absent where the host cannot run the config: Stacki's own reading of the file stands.
   */
  readonly runParser?: ParserRunner;
  /**
   * The guarded fetch a sheet source's preview and Refresh use (Desktop main). Absent where the host does not fetch
   * sources (Studio, plan decision 7): the panel then says Refresh is in Stacki Desktop.
   */
  readonly sheetFetch?: SafeFetch | undefined;
  /** Asks the project's running dev server to sync these loaders' collections again (Desktop main). */
  readonly refreshDevServer?: (loaders: readonly string[]) => Promise<void>;
  /** Fetching feeds (Desktop only); absent, a feed source shows its saved posts and every fetch is refused in words. */
  readonly feedNetwork?: FeedNetwork | undefined;
}

export interface AstroContentConfig {
  readonly collections: readonly ContentCollection[];
  readonly error?: string | undefined;
}

type Collection = ContentCollection;

/** The field a Markdown entry's body is edited as, below its frontmatter. */
export const BODY_FIELD = 'body';
const ENTRY_NAMES_MAX = 100;
// A key the panel can write (parseRemoteFieldName): no system `_` keys.
const FIELD_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const EXTENSIONS = ['md', 'mdx', 'markdown', 'mdoc', 'json', 'yaml', 'yml', 'toml'] as const;

export function astroRemoteService(projectPath: string, host: AstroRemoteHost): AstroRemoteService {
  assert(path.isAbsolute(projectPath), 'A content service reads a project by its full path');
  const editable = async () => {
    const config = await host.readConfig();
    if (config.error !== undefined) {
      throw new Error(`The content config could not be read — ${config.error}`);
    }
    return withBuildChecks(
      projectPath,
      config.collections.filter((collection) => listed(projectPath, collection)),
      host.runParser,
    );
  };
  // Every change goes through here first: a read-only source (a web source, code, a file the build reads
  // differently) refuses it in words, whatever the panel offered.
  const writable = (collection: Collection) => {
    const source = collectionSourceOf(projectPath, collection, listEntries(projectPath, collection));
    if (source?.access.kind !== 'edit') {
      throw new DescribedError(described('cmsSources.backend.readOnly', { collection: collection.name }));
    }
    return collection;
  };
  const collectionNamed = async (name: string) => {
    const found = (await editable()).find((collection) => collection.name === name);
    if (found === undefined) {
      throw new Error(`${name} is not a content collection in this project.`);
    }
    return found;
  };
  const located = async (id: string) => {
    const collection = await collectionNamed(collectionOfId(id));
    const entry = listEntries(projectPath, collection).entries.find((candidate) => documentId(collection.name, candidate.id) === id);
    if (entry === undefined) {
      throw new Error('This entry is no longer in the project.');
    }
    return { collection, entry };
  };
  const sheets = sheetSourceService(projectPath, {
    collections: async () => (await host.readConfig()).collections,
    fetcher: host.sheetFetch,
    refreshDevServer: host.refreshDevServer,
    now: Date.now,
  });
  const sources = csvSourceService(projectPath, {
    collections: async () => (await host.readConfig()).collections,
    documentId,
  });
  const feeds = feedSourceService(projectPath, {
    collections: async () => (await host.readConfig()).collections,
    network: host.feedNetwork,
  });
  // A CSV source's rows change through its own gestures, which check page addresses and keep the file's layout.
  const csvSource = (collection: Collection) => csvSourceOptions(collection.loader) !== undefined;
  const document = async (id: string) => {
    const { collection, entry } = await located(id);
    const collections = await editable();
    const targets = await referenceTargets(projectPath, collection, collections);
    const records = recordsOf(projectPath, collections);
    const opened = documentOf(projectPath, { collection, entry, targets, records });
    // A read-only source's item opens with every field locked: shown as it reads, never offered for an edit the
    // source would refuse (a feed post's words are plain text, shown as text).
    const source = collectionSourceOf(projectPath, collection, listEntries(projectPath, collection));
    if (source?.access.kind !== 'read') {
      return opened;
    }
    return { ...opened, fields: opened.fields.map((field) => ({ ...field, readOnly: 'always' as const })) };
  };
  return {
    collections: async () => (await editable()).flatMap(collectionSummary(projectPath)),
    documents: async (name, columns = []) => listWithColumns(projectPath, { collection: await collectionNamed(name), columns }, editable),
    document,
    template: async (name) => templateOf(projectPath, await collectionNamed(name), await editable()),
    write: async (write) => {
      const { collection, entry } = await located(write.id);
      writable(collection);
      if (csvSource(collection)) {
        const step = sources.edit(collection, { kind: 'cells', cells: [{ row: write.id, field: write.field, value: cellInput(write.value) }] });
        assert(step.undo.length > 0, 'A written cell is a step');
        // A new address is a new id: the entry is read again under the id its row now gives it.
        const moved = listEntries(projectPath, collection).entries.find((each) => each.locator[0] === entry.locator[0]);
        return document(documentId(collection.name, moved?.id ?? entry.id));
      }
      writeField(projectPath, { collection, entry, write });
      return document(write.id);
    },
    rename: async (id, slug) => {
      const { collection, entry } = await located(id);
      writable(collection);
      const to = renamedId(collection, entry, slug);
      if (to !== entry.id) {
        const collections = (await editable()).map(renameable);
        applyRename(projectPath, planRename(projectPath, collections, { collection: collection.name, from: entry.id, to }));
        renameEntryInSources(projectPath, { collection: collection.name, from: entry.id, to });
      }
      return document(documentId(collection.name, to));
    },
    create: async (name) => {
      const collection = writable(await collectionNamed(name));
      if (!csvSource(collection)) {
        return lastInOrder(projectPath, collection, await createEntry(projectPath, collection));
      }
      const step = sources.edit(collection, { kind: 'add-row', values: [] });
      const made = listEntries(projectPath, collection).entries.find((entry) => entry.id === step.row);
      assert(made !== undefined, 'A row a gesture added is listed');
      return summaryOf(projectPath, collection.name, made);
    },
    remove: async (ids) => {
      const found = await Promise.all(ids.map(located));
      for (const each of found) {
        writable(each.collection);
      }
      const csv = found.filter((each) => csvSource(each.collection));
      for (const name of new Set(csv.map((each) => each.collection.name))) {
        const rows = csv.filter((each) => each.collection.name === name);
        const collection = rows[0]?.collection;
        assert(collection !== undefined, 'A group of rows has its collection');
        sources.edit(collection, { kind: 'remove-rows', rows: rows.map((each) => documentId(name, each.entry.id)) });
      }
      const rest = found.filter((each) => !csvSource(each.collection));
      return csv.length + (rest.length === 0 ? 0 : await removeEntries(projectPath, host, rest));
    },
    move: async (move) => {
      const collection = writable(await collectionNamed(move.collection));
      const field = orderFieldIn(collection);
      if (field === undefined) {
        throw new Error(`${collection.name} has no number field named “${ORDER_FIELD}” to keep its order in.`);
      }
      moveEntry(projectPath, { collection, field, move });
      return listWithColumns(projectPath, { collection, columns: [] }, editable);
    },
    settings: async (name) => readCollectionSettings(projectPath, name),
    changeSettings: (name, change) => changeCollectionSettings(projectPath, host, { name, change }),
    sourceStart: () => sources.start(),
    tablePreview: async (request) => sources.preview(request),
    sourcePlan: async (request) => {
      switch (request.kind) {
        case 'add-sheet':
        case 'replace-sheet-link':
          return sheets.plan(request);
        case 'add-rest':
        case 'edit-rest':
        case 'remove-rest':
          // A REST API source plans by names only; adding it writes on Desktop's own channel (restSourceHandlers.ts).
          return planRestSource(projectPath, request, async () => (await host.readConfig()).collections);
        case 'add-feed':
        case 'replace-feed':
          return feeds.plan(request);
        case 'add-csv':
          return sources.plan(request);
        case 'remove':
          // Removing a source is the plan of the kind it is.
          if (await sheets.owns(request.collection)) {
            return sheets.plan(request);
          }
          if (await feeds.owns(request.collection)) {
            return feeds.plan(request);
          }
          return sources.plan(request);
        default: {
          const exhaustive: never = request;
          return exhaustive;
        }
      }
    },
    sourceAdd: (spec, revision) => sources.add(spec, revision),
    sourceRemove: async (name, revision) => {
      // Removing a source is the change of the kind it is.
      if (await sheets.owns(name)) {
        return sheets.remove(name, revision);
      }
      if (await feeds.owns(name)) {
        return feeds.remove(name, revision);
      }
      return sources.remove(name, revision);
    },
    sheetRead: (request) => (request.kind === 'preview' ? sheets.preview(request.preview) : sheets.status(request.collection)),
    sheetEdit: (request) => sheets.edit(request),
    tableEdit: async (name, gesture) => {
      const collection = writable(await collectionNamed(name));
      if (!csvSource(collection)) {
        throw new DescribedError(described('cmsSources.refusal.notASource', { subject: name }));
      }
      return sources.edit(collection, gesture);
    },
    sourceRevert: async (token, direction) => sources.revert(token, direction),
    feedRead: (request) => feeds.preview(request.preview),
    feedEdit: (request) => feedEdit(feeds, request),
    createCollection: async (name) => {
      const config = await host.readConfig();
      if (config.collections.some((collection) => collection.name === name)) {
        throw new Error(`A collection named “${name}” already exists.`);
      }
      createAstroCollection(projectPath, name);
      return { name, count: 0, icon: undefined };
    },
  };
}

// A value the item editor writes, as a spreadsheet cell can hold it.
function cellInput(value: RemoteValue | undefined): CellInput {
  if (value === undefined || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  throw new DescribedError(described('cmsSources.table.fieldGone'));
}

/** An entry's remote id: its collection, then a short hash of its Astro id. */
export function documentId(collection: string, entryId: string): string {
  const hash = createHash('sha256').update(entryId).digest('hex').slice(0, 16);
  const id = `${collection}.${hash}`;
  assert(id.length <= 128, 'A document id fits the remote id bound');
  assert(id.endsWith(hash), 'A document id ends with its hash');
  return id;
}

function collectionOfId(id: string): string {
  const dot = id.lastIndexOf('.');
  if (dot <= 0 || !/^[a-f0-9]{16}$/.test(id.slice(dot + 1))) {
    throw new Error('This is not a content collection entry.');
  }
  return id.slice(0, dot);
}

// A collection the panel lists: a name the remote views can carry, and a loader the source registry recognises.
// Collections built by code (custom loaders) are listed too, read-only (facts G6); one with no loader is not.
function listed(projectPath: string, collection: Collection): boolean {
  if (!/^[A-Za-z_][\w.-]{0,127}$/.test(collection.name)) {
    return false;
  }
  return isListedSource(projectPath, collection);
}

function collectionSummary(projectPath: string) {
  return (collection: Collection): RemoteCollection[] => {
    const listed = listEntries(projectPath, collection);
    const sourceKind = collectionSourceOf(projectPath, collection, listed)?.kind;
    const summary = {
      name: collection.name,
      count: Math.min(listed.entries.length, Number.MAX_SAFE_INTEGER),
      // No Sanity icon: the panel draws the source kind's icon for content collections.
      icon: undefined,
    };
    return [sourceKind === undefined ? summary : { ...summary, sourceKind }];
  };
}

function documentList(projectPath: string, collection: Collection, cellsOf: (entry: Entry) => RemoteDocumentSummary['cells'] | undefined): RemoteDocumentList {
  const listed = listEntries(projectPath, collection);
  const source = collectionSourceOf(projectPath, collection, listed);
  // A collection whose file could not be read says why, rather than listing nothing. A read-only source with no
  // rows here (code builds them, a parser throws) is a listing of its own: the table says why in its tooltip.
  if (listed.entries.length === 0 && listed.reason !== undefined && source?.access.kind !== 'read') {
    throw new Error(listed.reason);
  }
  const field = orderFieldIn(collection);
  // A collection past the bound shows its first entries; the panel lists no more than that.
  const ordered = listedOrder(projectPath, { collection, field, entries: listed.entries });
  const entries = ordered.slice(0, CMS_REMOTE_LIMITS.documentsMax);
  // The list's picture is the entry's first image field, as Sanity's list shows its first image.
  const image = firstImageField(collection);
  const documents = entries.map((entry) => {
    const cells = cellsOf(entry);
    const summary = summaryOf(projectPath, collection.name, entry, image);
    return cells === undefined ? summary : { ...summary, cells };
  });
  assert(documents.length <= CMS_REMOTE_LIMITS.documentsMax, 'A list stays within its bound');
  return source === undefined ? { documents, orderable: false } : { documents, orderable: orderableSource(projectPath, { collection, field, source }), source };
}

// Whether the list may be dragged. Astro 6 and 7 sort getCollection() by id, so a row order alone would not show on
// the page (rowOrderIsPageOrder in cmsSources/astroSupport.ts): an editable CSV source on Astro 5 keeps its rows in page
// order, and any other editable collection is ordered by its number field (contentOrder.ts), which the site sorts by.
function orderableSource(
  projectPath: string,
  context: { readonly collection: Collection; readonly field: string | undefined; readonly source: CollectionSource },
): boolean {
  const { collection, field, source } = context;
  if (source.access.kind !== 'edit') {
    return false;
  }
  if (csvSourceOptions(collection.loader) !== undefined) {
    return source.kind === 'csv-file' && rowOrderIsPageOrder(installedAstroVersion(projectPath));
  }
  return field !== undefined;
}

// The field an editable collection is ordered by (contentOrder.ts). A CSV source has none: its rows keep their own
// order, which its gestures move (csvSourceService.ts).
function orderFieldIn(collection: Collection): string | undefined {
  if (csvSourceOptions(collection.loader) !== undefined) {
    return undefined;
  }
  return orderFieldOf(astroSchemaFields(collection.schema, new Map()));
}

// The entries as the list shows them: by their order field where the collection has one, else newest first for a
// folder of files and in their file's order for a data file.
function listedOrder(
  projectPath: string,
  context: { readonly collection: Collection; readonly field: string | undefined; readonly entries: readonly Entry[] },
): readonly Entry[] {
  const { collection, field, entries } = context;
  if (field !== undefined) {
    return sortByOrder(entries, (entry) => orderValueOf(entry.data, field));
  }
  return collection.loader?.kind === 'glob' ? newestFirst(projectPath, entries) : entries;
}

// A new entry in a collection ordered by a number field lists last: it takes one past the highest value, so it never
// ties with another entry and the next drag can move it without numbering the whole collection again.
function lastInOrder(projectPath: string, collection: Collection, made: RemoteDocumentSummary): RemoteDocumentSummary {
  const field = orderFieldIn(collection);
  if (field === undefined) {
    return made;
  }
  const entries = listEntries(projectPath, collection).entries;
  const entry = entries.find((candidate) => documentId(collection.name, candidate.id) === made.id);
  assert(entry !== undefined, 'A created entry is listed');
  const others = entries.filter((candidate) => candidate !== entry).map((candidate) => orderValueOf(candidate.data, field));
  writeEntry(projectPath, entry, [{ path: [field], value: nextOrderValue(others) }]);
  const written = listEntries(projectPath, collection).entries.find((candidate) => candidate.id === entry.id);
  assert(written !== undefined, 'A written entry is still listed');
  assert(orderValueOf(written.data, field) !== undefined, 'A new entry holds its order value');
  return summaryOf(projectPath, collection.name, written);
}

// Writes the order values a drag plans, entry by entry. The plan is made from the files as they are now, so a list
// the panel read before another change still lands where it was dropped among the entries that remain.
function moveEntry(projectPath: string, context: { readonly collection: Collection; readonly field: string; readonly move: RemoteMove }): void {
  const { collection, field, move } = context;
  const entries = sortByOrder(listEntries(projectPath, collection).entries, (entry) => orderValueOf(entry.data, field));
  const byId = new Map(entries.map((entry) => [documentId(collection.name, entry.id), entry]));
  const items = entries.map((entry) => ({ id: documentId(collection.name, entry.id), value: orderValueOf(entry.data, field) }));
  for (const change of planOrderMove(items, move)) {
    const entry = byId.get(change.id);
    assert(entry !== undefined, 'A planned change names a listed entry');
    writeEntry(projectPath, entry, [{ path: [field], value: change.value }]);
  }
}

async function listWithColumns(
  projectPath: string,
  asked: { readonly collection: Collection; readonly columns: readonly string[] },
  editable: () => Promise<readonly Collection[]>,
): Promise<RemoteDocumentList> {
  const cells = await columnCells(projectPath, asked, await editable());
  return documentList(projectPath, asked.collection, cells);
}

// The columns' values for each entry: a reference by its record's name, as its field offers it.
async function columnCells(
  projectPath: string,
  asked: { readonly collection: Collection; readonly columns: readonly string[] },
  collections: readonly Collection[],
): Promise<(entry: Entry) => RemoteDocumentSummary['cells'] | undefined> {
  const { collection, columns } = asked;
  if (columns.length === 0) {
    return () => undefined;
  }
  const targets = await referenceTargets(projectPath, collection, collections);
  const records = recordsOf(projectPath, collections);
  const own = records.find((each) => each.name === collection.name);
  assert(own !== undefined, 'A list’s own collection is among those read');
  const fields = withInferredReferences(astroSchemaFields(collection.schema, targets), own, records);
  const titles = new Map(columns.map((name) => [name, optionTitles(fields, name)] as const));
  return (entry) => {
    const data = toRecord(entry.data) ?? {};
    const cells: Record<string, RemoteCell> = {};
    for (const name of columns) {
      const named = titles.get(name) ?? new Map<string, string>();
      const raw = data[name];
      const shown = Array.isArray(raw)
        ? raw.map((item: unknown) => (typeof item === 'string' ? (named.get(item) ?? item) : item))
        : typeof raw === 'string'
          ? (named.get(raw) ?? raw)
          : raw;
      const cell = remoteCell(plain(shown, 0));
      if (cell !== undefined) {
        cells[name] = cell;
      }
    }
    return cells;
  };
}

// A choice field's values by the titles its options give them; none for any other field.
function optionTitles(fields: readonly RemoteSchemaField[], name: string): ReadonlyMap<string, string> {
  const type = fields.find((field) => field.name === name)?.type;
  const member = type?.kind === 'array' ? type.of[0] : type;
  const options = member?.kind === 'string' ? member.options : [];
  return new Map(options.map((option) => [option.value, option.title]));
}

function summaryOf(projectPath: string, collection: string, entry: Entry, imageField?: string): RemoteDocumentSummary {
  const title = preview(entry.title);
  const imageFile = entryImage(projectPath, entry, imageField);
  return {
    ...(imageFile === undefined ? {} : { imageFile }),
    id: documentId(collection, entry.id),
    title,
    subtitle: entry.id === entry.title ? undefined : preview(entry.id),
    imageURL: undefined,
    status: 'published',
    updatedAt: modified(projectPath, entry.file),
  };
}

function documentOf(
  projectPath: string,
  context: {
    readonly collection: Collection;
    readonly entry: Entry;
    readonly targets: ReadonlyMap<string, readonly RemoteOption[]>;
    readonly records: readonly RecordCollection[];
  },
): RemoteDocument {
  const { collection, entry, targets, records } = context;
  const data = toRecord(entry.data) ?? {};
  const schema = collection.schema === undefined ? undefined : toRecord(collection.schema);
  const own = records.find((each) => each.name === collection.name);
  assert(own !== undefined, 'A document’s own collection is among those read');
  const declared = withInferredReferences(schema === undefined ? inferredFields(data) : astroSchemaFields(schema, targets), own, records);
  const fields: RemoteDocumentField[] = declared.flatMap((field) => {
    const value = representable(data[field.name]);
    return value.ok ? [{ ...field, value: value.value }] : [];
  });
  const body = bodyField(entry, declared);
  const editedAt = modified(projectPath, entry.file);
  const slug = entrySlugOf(collection, { entry, entries: own.entries });
  assert(fields.length <= CMS_REMOTE_LIMITS.fieldsMax, 'A document has bounded fields');
  return {
    id: documentId(collection.name, entry.id),
    type: collection.name,
    status: 'published',
    fields: body === undefined ? fields : [...fields, body],
    assets: [],
    editedAt,
    publishedAt: undefined,
    editURL: undefined,
    file: entry.file,
    slug,
  };
}

// An entry with no schema is edited by what it holds: each scalar key, and lists of them.
function inferredFields(data: Readonly<Record<string, unknown>>): RemoteSchemaField[] {
  return Object.entries(data).flatMap(([name, value]): RemoteSchemaField[] => {
    const kind = scalarKind(value) ?? scalarKind(toArray(value)?.[0]);
    if (kind === undefined || !FIELD_NAME.test(name)) {
      return [];
    }
    const scalar = { kind, options: [] } as const;
    const type = Array.isArray(value) ? { kind: 'array' as const, of: [scalar] } : scalar;
    return [{ name, title: labelize(name), description: '', required: false, rules: [], type }];
  });
}

function scalarKind(value: unknown): 'string' | 'number' | 'boolean' | undefined {
  if (typeof value === 'string') {
    return 'string';
  }
  if (typeof value === 'number') {
    return 'number';
  }
  return typeof value === 'boolean' ? 'boolean' : undefined;
}

function bodyField(entry: Pick<Entry, 'hasBody' | 'body'>, declared: readonly RemoteSchemaField[]): RemoteDocumentField | undefined {
  if (entry.hasBody !== true || declared.some((field) => field.name === BODY_FIELD)) {
    return undefined;
  }
  return {
    name: BODY_FIELD,
    title: described('cmsBackend.body.title').message,
    titleRef: messageRef('cmsBackend.body.title'),
    description: described('cmsBackend.body.description').message,
    descriptionRef: messageRef('cmsBackend.body.description'),
    required: false,
    rules: [],
    type: { kind: 'text', options: [], format: 'markdown' },
    value: entry.body === undefined || entry.body.length === 0 ? undefined : entry.body,
  };
}

// Glob entries are files of their own, to the Trash; records come out of their data file.
async function removeEntries(
  projectPath: string,
  host: AstroRemoteHost,
  found: readonly { readonly collection: Collection; readonly entry: Entry }[],
): Promise<number> {
  const files = found.filter((each) => each.collection.loader?.kind === 'glob');
  const records = found.filter((each) => each.collection.loader?.kind !== 'glob');
  for (const { entry } of files) {
    assert(entry.locator.length === 0, 'A glob entry is a whole file');
    await host.trash(cmsSourcePath(projectPath, entry.file));
  }
  removeDataRecords(
    projectPath,
    records.map((each) => each.entry),
  );
  return found.length;
}

// A collection's fields with no values: a new entry before it is written. A
// Markdown collection's entries have a body, so its template has one too.
async function templateOf(projectPath: string, collection: Collection, collections: readonly Collection[]): Promise<RemoteDocument> {
  const targets = await referenceTargets(projectPath, collection, collections);
  const records = recordsOf(projectPath, collections);
  const own = records.find((each) => each.name === collection.name);
  assert(own !== undefined, 'A template’s own collection is among those read');
  const schema = collection.schema === undefined ? undefined : toRecord(collection.schema);
  const declared = withInferredReferences(schema === undefined ? [] : astroSchemaFields(schema, targets), own, records);
  const fields = declared.map((field) => ({ ...field, value: undefined }));
  const markdown = own.entries.some((entry) => entry.hasBody === true) || markdownGlob(collection);
  const body = markdown ? bodyField({ hasBody: true }, declared) : undefined;
  assert(fields.length <= CMS_REMOTE_LIMITS.fieldsMax, 'A template has bounded fields');
  return {
    id: REMOTE_TEMPLATE_ID,
    type: collection.name,
    status: 'draft',
    fields: body === undefined ? fields : [...fields, body],
    assets: [],
    editedAt: undefined,
    publishedAt: undefined,
    editURL: undefined,
    slug: entrySlugOf(collection, { entry: undefined, entries: own.entries }),
  };
}

// The id's last segment as the Slug field edits it, and the slugs beside it in
// its folder; a new entry (no `entry`) is made at the collection's root.
function entrySlugOf(collection: Collection, context: { readonly entry: Entry | undefined; readonly entries: readonly Entry[] }): EntrySlug {
  const { entry, entries } = context;
  const own = entry === undefined ? { folder: '', value: '' } : splitEntryId(entry.id);
  const taken = entries
    .filter((other) => other.id !== entry?.id)
    .map((other) => splitEntryId(other.id))
    .filter((other) => other.folder === own.folder)
    .map((other) => other.value)
    .slice(0, ENTRY_SLUG_LIMITS.takenMax);
  const lock = entry === undefined ? collectionRenameLock(collection) : entryRenameLock(renameable(collection), entry);
  assert(taken.length <= ENTRY_SLUG_LIMITS.takenMax, 'Taken slugs are bounded');
  assert(own.folder === '' || own.folder.endsWith('/'), 'A folder ends with its slash');
  return {
    ...own,
    taken,
    rename:
      lock === undefined
        ? { kind: 'editable' }
        : {
            kind: 'locked',
            reason: lock.message.slice(0, ENTRY_SLUG_LIMITS.reasonCharsMax),
            ...(lock.messageRef === undefined ? {} : { reasonRef: lock.messageRef }),
          },
  };
}

// Why a new entry of the collection could not be given its slug, before it exists.
function collectionRenameLock(collection: Collection): Described | undefined {
  if (collection.loader?.parser) {
    return described('cmsBackend.entry.parsed', { collection: collection.name });
  }
  if (collection.loader?.generateId) {
    return described('cmsBackend.entry.generated', { collection: collection.name });
  }
  return undefined;
}

// The id an entry is renamed to: the slug, in the folder the entry is in already.
function renamedId(collection: Collection, entry: Entry, slug: string): string {
  const lock = entryRenameLock(renameable(collection), entry);
  if (lock !== undefined) {
    throw new DescribedError(lock);
  }
  const { folder } = splitEntryId(entry.id);
  const to = `${folder}${slug}`;
  assert(splitEntryId(to).folder === folder, 'A rename keeps the entry’s folder');
  return to;
}

// A collection as the rename planner reads it: every collection has a loader kind there.
function renameable(collection: Collection): Collection & { readonly loader: { readonly kind: string } } {
  return { ...collection, loader: { ...collection.loader, kind: collection.loader?.kind ?? 'none' } };
}

// A glob collection whose files are Markdown (or MDX, Markdoc): its entries have a body.
function markdownGlob(collection: Collection): boolean {
  const loader = collection.loader;
  if (loader?.kind !== 'glob') {
    return false;
  }
  const patterns = typeof loader.pattern === 'string' ? [loader.pattern] : (loader.pattern ?? []);
  const extension = EXTENSIONS.find((candidate) => patterns.some((pattern) => pattern.includes(candidate)));
  return extension === undefined || ['md', 'mdx', 'markdown', 'mdoc'].includes(extension);
}

// A stored value as JSON the panel can hold: dates as ISO text, the rest checked
// against the remote value bounds. A value past them is left out, not cut.
function representable(input: unknown): { readonly ok: true; readonly value: RemoteValue | undefined } | { readonly ok: false } {
  try {
    return { ok: true, value: parseRemoteValue(plain(input, 0)) };
  } catch {
    return { ok: false };
  }
}

function plain(input: unknown, depth: number): unknown {
  if (depth > REMOTE_SCHEMA_LIMITS.valueDepthMax) {
    throw new Error('The value is nested too deeply.');
  }
  if (input instanceof Date) {
    const iso = input.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  const items = toArray(input);
  if (items !== undefined) {
    return items.map((item) => plain(item, depth + 1));
  }
  const value = toRecord(input);
  if (value === undefined) {
    return input;
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item, depth + 1)]));
}

async function referenceTargets(
  projectPath: string,
  collection: Collection,
  collections: readonly Collection[],
): Promise<ReadonlyMap<string, readonly RemoteOption[]>> {
  const targets = new Map<string, readonly RemoteOption[]>();
  for (const name of referencedCollections(collection.schema)) {
    const target = collections.find((candidate) => candidate.name === name);
    const entries = target === undefined ? [] : listEntries(projectPath, target).entries;
    // Past the bound a reference is typed rather than chosen from a list too long to use.
    if (target !== undefined && entries.length <= REMOTE_SCHEMA_LIMITS.optionsMax) {
      const image = firstImageField(target);
      targets.set(
        name,
        entries.map((entry) => {
          const imageFile = entryImage(projectPath, entry, image);
          return {
            title: preview(entry.title),
            value: entry.id,
            ...(imageFile === undefined ? {} : { imageFile }),
          };
        }),
      );
    }
  }
  assert(targets.size <= REMOTE_SCHEMA_LIMITS.valueNodesMax, 'Targets are bounded');
  return targets;
}

function writeField(projectPath: string, context: { readonly collection: Collection; readonly entry: Entry; readonly write: RemoteWrite }): void {
  const { collection, entry, write } = context;
  const schemaBody = astroSchemaFields(collection.schema, new Map()).some((field) => field.name === BODY_FIELD);
  if (write.field === BODY_FIELD && entry.hasBody === true && !schemaBody) {
    if (write.value !== undefined && typeof write.value !== 'string') {
      throw new Error('An entry’s body is text.');
    }
    writeEntry(projectPath, entry, [], { body: write.value ?? '' });
    return;
  }
  writeEntry(projectPath, entry, [{ path: [write.field], value: withoutEditorKeys(write.value, 0) }]);
}

// The list editor tells items apart with `_key` and `_type`, as Sanity does. A content
// collection has neither (a field's key never starts with an underscore), and a strict
// schema would refuse them, so they are dropped from what reaches the file.
function withoutEditorKeys(input: RemoteValue | undefined, depth: number): RemoteValue | undefined {
  assert(depth <= REMOTE_SCHEMA_LIMITS.valueDepthMax, 'A written value is bounded in depth');
  if (input === undefined || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    const items: readonly RemoteValue[] = input;
    return items.map((item) => withoutEditorKeys(item, depth + 1)).filter((item): item is RemoteValue => item !== undefined);
  }
  const kept: Record<string, RemoteValue> = {};
  for (const [key, item] of Object.entries(input)) {
    const value = key === '_key' || key === '_type' ? undefined : withoutEditorKeys(item, depth + 1);
    if (value !== undefined) {
      kept[key] = value;
    }
  }
  return kept;
}

async function createEntry(projectPath: string, collection: Collection): Promise<RemoteDocumentSummary> {
  const loader = collection.loader;
  if (loader?.kind === 'file') {
    return createRecord(projectPath, collection, String(loader.file ?? ''));
  }
  if (loader?.kind !== 'glob') {
    throw new Error(`${collection.name} is built by code; its entries cannot be added here.`);
  }
  const patterns = typeof loader.pattern === 'string' ? [loader.pattern] : (loader.pattern ?? []);
  const extension = EXTENSIONS.find((candidate) => patterns.some((pattern) => pattern.includes(candidate))) ?? 'md';
  const base = cmsDirectoryPath(projectPath, String(loader.base ?? ''));
  const name = freeName(base, extension);
  if (!globMatcher(patterns)(name)) {
    throw new Error(`Stacki can’t tell where new ${collection.name} entries go.`);
  }
  const titled = astroSchemaFields(collection.schema, new Map()).some((field) => field.name === 'title');
  // A new collection's folder may not exist yet: Studio carries files, not empty folders.
  fs.mkdirSync(base, { recursive: true });
  createProjectText(path.join(base, name), starter(extension, { titled }));
  const entryId = name.replace(/\.[^./]+$/, '');
  const made = listEntries(projectPath, collection).entries.find((entry) => entry.id === entryId);
  assert(made !== undefined, 'A created entry is listed');
  return summaryOf(projectPath, collection.name, made);
}

// Every collection's records, for the references the config leaves undeclared.
function recordsOf(projectPath: string, collections: readonly Collection[]): readonly RecordCollection[] {
  return collections.map((each) => ({
    name: each.name,
    entries: listEntries(projectPath, each).entries,
    imageOf: imageOf(projectPath, firstImageField(each)),
  }));
}

// A record's picture in a collection whose image field is `imageField`.
function imageOf(projectPath: string, imageField: string | undefined): ((entry: Entry) => string | undefined) | undefined {
  return imageField === undefined ? undefined : (entry) => entryImage(projectPath, entry, imageField);
}

/** The collection's first image field: its entries' picture in lists and choices. */
export function firstImageField(collection: Collection): string | undefined {
  return astroSchemaFields(collection.schema, new Map()).find((field) => field.type.kind === 'string' && field.type.asset === 'image')?.name;
}

// A record in the collection's data file, listed afterwards as any other.
function createRecord(projectPath: string, collection: Collection, file: string): RemoteDocumentSummary {
  const entries = listEntries(projectPath, collection).entries;
  const fields = astroSchemaFields(collection.schema, new Map());
  const added = addDataRecord(projectPath, {
    file: file.replace(/^\.\//, ''),
    entries,
    fields,
  });
  const made = listEntries(projectPath, collection).entries.find((entry) => entry.id === added.id);
  if (made === undefined) {
    throw new Error(`The new record was written but ${collection.name} does not list it.`);
  }
  return summaryOf(projectPath, collection.name, made);
}

function freeName(base: string, extension: string): string {
  for (let index = 1; index <= ENTRY_NAMES_MAX; index += 1) {
    const name = index === 1 ? `untitled.${extension}` : `untitled-${index}.${extension}`;
    if (!fs.existsSync(path.join(base, name))) {
      return name;
    }
  }
  throw new Error('Rename some untitled entries before adding another.');
}

function starter(extension: string, options: { readonly titled: boolean }): string {
  const title = options.titled ? 'Untitled' : undefined;
  switch (extension) {
    case 'json':
      return title === undefined ? '{}\n' : `{\n  "title": "${title}"\n}\n`;
    case 'yaml':
    case 'yml':
      return title === undefined ? '{}\n' : `title: ${title}\n`;
    case 'toml':
      return title === undefined ? '' : `title = "${title}"\n`;
    default:
      // i18n-ignore: File contents written to the user's project, not interface text.
      return title === undefined ? '---\n---\n' : `---\ntitle: ${title}\n---\n`;
  }
}

// Files listed newest first, so an entry just added is on top. A file's name
// is no order (`untitled-2.md` sorts before `untitled.md`), so its creation
// time is; a file system that keeps none reports zero, and the last change
// stands in. A checkout gives every file the same time: then by name.
function newestFirst(projectPath: string, entries: readonly Entry[]): readonly Entry[] {
  const created = new Map(entries.map((entry) => [entry, createdMs(projectPath, entry.file)]));
  const sorted = [...entries].sort((left, right) => (created.get(right) ?? 0) - (created.get(left) ?? 0) || left.file.localeCompare(right.file));
  assert(sorted.length === entries.length, 'Ordering keeps every entry');
  return sorted;
}

function createdMs(projectPath: string, file: string): number {
  const stat = fs.statSync(cmsSourcePath(projectPath, file));
  const time = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs;
  assert(Number.isFinite(time), 'A file time is a number');
  return time;
}

function modified(projectPath: string, file: string): string {
  const time = fs.statSync(cmsSourcePath(projectPath, file)).mtime.toISOString();
  assert(!Number.isNaN(Date.parse(time)), 'A file time is a real date');
  return time;
}

function preview(value: string): string {
  return value.slice(0, CMS_REMOTE_LIMITS.previewCharsMax);
}

function feedEdit(feeds: FeedSourceService, request: FeedEditRequest): Promise<SourceStep | FeedRefreshAnswer> {
  switch (request.kind) {
    case 'add':
      return feeds.add(request.spec, request.revision);
    case 'replace':
      return feeds.replace(request.collection, request.url, request.revision);
    case 'refresh':
      return feeds.refresh(request.collection);
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}
