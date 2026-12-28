// The content collections' IPC: the project's content config, its entries,
// validation, renames across references, and sample data for the canvas.
import path from 'node:path';
import { englishText, messageRef } from '../../shared/properties/i18n/messageRef';

import { data as wireData, definedFields, record } from '../../shared/core/boundary';
import { assert } from '../../shared/core/assert';
import { parseValidationResult, parseContentConfig, parseSampleEntry, parseSampleValue } from '../app/mainValidation';
import { resolveImport } from '../content/cmsRefs';
import { readContentConfig, runCollectionParser, validateEntry } from '../content/contentConfig';
import type { SafeFetch } from '../lib/safeFetch/safeFetch';
import { createContentSyncs, type ContentSyncOutcome } from '../content/contentSyncs';
import { listEntriesSliced, writeEntry, countEntriesSliced, coveredPathsSliced } from '../content/contentEntries';
import { createSliceClock } from '../lib/slicedWork';
import { planRename, applyRename } from '../content/contentRefs';
import { astroRemoteService, firstImageField, type AstroRemoteService } from '../content/astroRemoteService';
import { entryImage } from '../content/astroRecordReferences';
import type { AstroRemoteEdit, AstroRemoteEditAnswer, AstroRemoteRead, AstroRemoteReadAnswer } from '../../shared/properties/astroContent';
import type { RemoteResult } from '../../shared/properties/cmsRemote';
import { wireRemoteDocument } from '../../shared/properties/cmsRemoteTypeWire';
import { DescribedError } from '../../shared/properties/describedError';
import { described } from '../../shared/properties/i18n/messageRef';
import { errorMessage, toPosix } from '../lib/mainHelpers';
import { collectionOf } from './cmsFiles';
import type { MainHost } from './mainHost';
import type { FeedNetwork } from '../content/sources/feed/feedSourceService';

/** What the content handlers ask of the running preview. */
export interface ContentPreview {
  /** Restart the dev server at this URL if its content config is newer than it (DevServers). */
  readonly restartForNewContentConfig: (devUrl: string) => Promise<boolean>;
  /** The dev server previewing this project, if one runs: a sheet source's Refresh asks it to sync again. */
  readonly devUrlOf?: (projectPath: string) => string | undefined;
  /** Fetching feeds for a project's feed sources: Desktop only. Studio's server passes none and shows saved posts. */
  readonly feedNetwork?: ((projectPath: string) => FeedNetwork) | undefined;
  /** The guarded fetch a sheet source's preview and Refresh use: Desktop only. Studio's server passes none, so it never
   *  reaches the web and shows each sheet's saved rows (plan decision 7). */
  readonly sheetFetch?: SafeFetch | undefined;
  /** Whether the project's packages are installing now (Desktop's install on open); Studio never installs. */
  readonly dependenciesInstalling?: ((projectPath: string) => boolean) | undefined;
}

export function registerContentHandlers(host: Pick<MainHost, 'ipcMain' | 'noteAppWrite' | 'send' | 'shell'>, preview: ContentPreview): void {
  registerContentConfigHandlers(host);
  registerContentRenameHandlers(host, preview);
  registerContentRemoteHandlers(host, preview);
}

// The CMS panel's reads and edits of content collections, answered as a
// connected CMS's are (astroRemoteService.ts): an expected failure — a config
// that will not load, an entry deleted meanwhile — is an answer the panel
// shows, not a crash.
function registerContentRemoteHandlers(
  { ipcMain, noteAppWrite, send, shell }: Pick<MainHost, 'ipcMain' | 'noteAppWrite' | 'send' | 'shell'>,
  preview: ContentPreview,
): void {
  const service = (projectPath: string) =>
    astroRemoteService(projectPath, {
      readConfig: async () => parseContentConfig(await readContentConfig(projectPath)),
      trash: (file) => shell.trashItem(file),
      runParser: (collection, text) => runCollectionParser(projectPath, { collection, text }),
      sheetFetch: preview.sheetFetch,
      refreshDevServer: (loaders) => refreshDevLoaders(preview.devUrlOf?.(projectPath), loaders),
      feedNetwork: preview.feedNetwork?.(projectPath),
    });
  ipcMain.handle('content:remoteRead', async (_event, { projectPath, request }) => {
    // While the project's packages install the config cannot be read; the panel says so calmly, and reads again
    // when the install ends (handlers/dependencyHandlers.ts sends cms:changed).
    if (preview.dependenciesInstalling?.(projectPath) === true) {
      return { ok: false as const, ...described('cmsBackend.content.installing') };
    }
    return answered(() => readRemote(service(projectPath), request));
  });
  ipcMain.handle('content:remoteEdit', async (_event, { projectPath, request }) => {
    const result = await answered(() => editRemote(service(projectPath), request));
    noteAppWrite();
    send('cms:changed', {});
    return result;
  });
}

function readRemote(service: AstroRemoteService, request: AstroRemoteRead): Promise<AstroRemoteReadAnswer> {
  switch (request.operation) {
    case 'collections':
      return service.collections();
    case 'documents':
      return service.documents(request.collection, request.columns);
    case 'document':
      return service.document(request.id).then(wireRemoteDocument);
    case 'template':
      return service.template(request.collection).then(wireRemoteDocument);
    case 'settings':
      return service.settings(request.collection);
    case 'sourceStart':
      return service.sourceStart();
    case 'tablePreview':
      return service.tablePreview(request.preview);
    case 'sourcePlan':
      return service.sourcePlan(request.plan);
    case 'sheetRead':
      return service.sheetRead(request.request);
    case 'feed':
      return service.feedRead(request.request);
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

function editRemote(service: AstroRemoteService, request: AstroRemoteEdit): Promise<AstroRemoteEditAnswer> {
  switch (request.operation) {
    case 'write':
      return service.write(request.write).then(wireRemoteDocument);
    case 'rename':
      return service.rename(request.id, request.slug).then(wireRemoteDocument);
    case 'create':
      return service.create(request.collection);
    case 'delete':
      return service.remove(request.ids);
    case 'move':
      return service.move(request.move);
    case 'createCollection':
      return service.createCollection(request.name);
    case 'settings':
      return service.changeSettings(request.collection, request.change);
    case 'sourceAdd':
      return service.sourceAdd(request.spec, request.revision);
    case 'sourceRemove':
      return service.sourceRemove(request.collection, request.revision);
    case 'tableEdit':
      return service.tableEdit(request.collection, request.gesture);
    case 'sourceRevert':
      return service.sourceRevert(request.token, request.direction);
    case 'sheetEdit':
      return service.sheetEdit(request.request);
    case 'feed':
      return service.feedEdit(request.request);
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

async function answered<T>(run: () => Promise<T>): Promise<RemoteResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error: unknown) {
    // A described refusal keeps its reference so the panel can say it in the language on screen.
    if (error instanceof DescribedError) {
      return {
        ok: false,
        message: error.problem.message.slice(0, 900),
        ...(error.problem.messageRef === undefined ? {} : { messageRef: error.problem.messageRef }),
      };
    }
    const message = errorMessage(error).slice(0, 900);
    return message ? { ok: false, message } : { ok: false, ...described('cmsBackend.content.unreadable') };
  }
}

function registerContentConfigHandlers({ ipcMain, noteAppWrite, send }: Pick<MainHost, 'ipcMain' | 'noteAppWrite' | 'send'>): void {
  // What the project's content config declares: every collection, where its
  // entries live, whether they can be written at all, and the JSON Schema its
  // zod schema amounts to. Read from the config itself rather than inferred from
  // the data, so the editor enforces the same rules the build does — see
  // contentConfig.js for how, and why it happens in a child process.
  ipcMain.handle('content:config', async (_event, { projectPath, force }) => parseContentConfig(await readContentConfig(projectPath, { force: !!force })));

  ipcMain.handle('content:collections', async (_event, projectPath) => {
    const config = parseContentConfig(await readContentConfig(projectPath));
    if (config.missing || config.error) {
      return { ...config, collections: [] };
    }
    // One collection at a time, each counted in slices, so a project with many large collections
    // never holds the main thread for the whole panel.
    const collections = [];
    for (const collection of config.collections || []) {
      collections.push({
        name: collection.name,
        editable: collection.editable,
        loader: collection.loader,
        hasSchema: !!collection.schema,
        // What an entry may hold, for the binding picker: an entry alone shows only the fields it fills in.
        schema: collection.schema ? wireData(collection.schema) : undefined,
        freeform: !!collection.freeform,
        error: collection.error || undefined,
        count: await countEntriesSliced(projectPath, collection),
      });
    }
    return {
      collections,
      covered: await coveredPathsSliced(projectPath, config.collections || []),
      configPath: config.configPath,
    };
  });

  // Each entry with its picture (the project file its collection's first image
  // field names), so a list of entries to pick from can show them.
  ipcMain.handle('content:entries', async (_event, { projectPath, name }) => {
    const { collection } = await collectionOf(projectPath, name);
    const listed = await listEntriesSliced(projectPath, collection);
    const imageField = firstImageField(collection);
    const clock = createSliceClock();
    const entries = [];
    for (const entry of listed.entries) {
      const imageFile = entryImage(projectPath, entry, imageField);
      entries.push(imageFile === undefined ? entry : { ...entry, imageFile });
      await clock.yieldIfDue();
    }
    assert(entries.length === listed.entries.length, 'Every entry is listed');
    return { collection, ...listed, entries };
  });

  // A save is a list of edits against one entry, not a new copy of the file: see
  // contentEntries.js and ./formats for what that protects.
  ipcMain.handle('content:writeEntry', async (_event, { projectPath, entry, edits, body, expected }) => {
    const result = writeEntry(projectPath, entry, edits || [], definedFields({ body, expected }));
    noteAppWrite();
    send('cms:changed', {});
    return result;
  });

  ipcMain.handle('content:validate', async (_event, { projectPath, collection, data }) =>
    parseValidationResult(await validateEntry(projectPath, { collection, data })),
  );

  // What renaming an entry's id would change, and then changing it. Two calls,
  // because an id is what every reference to the entry holds: the plan is shown
  // before anything is written, so a rename that would touch six other entries
  // says so first.
  ipcMain.handle('content:renamePlan', async (_event, { projectPath, name, from, to }) => {
    const config = parseContentConfig(await readContentConfig(projectPath));
    const plan = planRename(
      projectPath,
      config.collections.map((collection) => ({
        ...collection,
        loader: collection.loader ?? { kind: 'none' },
      })),
      { collection: name, from, to },
    );
    // The entry data itself is big and the renderer only needs the shape of the
    // change.
    return { ...plan, entry: { id: plan.entry.id, file: plan.entry.file } };
  });
}

function registerContentRenameHandlers({ ipcMain, noteAppWrite, send }: Pick<MainHost, 'ipcMain' | 'noteAppWrite' | 'send'>, preview: ContentPreview): void {
  ipcMain.handle('content:rename', async (_event, { projectPath, name, from, to }) => {
    const config = parseContentConfig(await readContentConfig(projectPath));
    const plan = planRename(
      projectPath,
      config.collections.map((collection) => ({
        ...collection,
        loader: collection.loader ?? { kind: 'none' },
      })),
      { collection: name, from, to },
    );
    const result = applyRename(projectPath, plan);
    if (result.files.length > 0) {
      noteAppWrite();
    }
    send('cms:changed', {});
    return result;
  });

  // Every entry of a collection something can point at, as id and label — what a
  // reference field offers instead of asking the user to remember ids.
  ipcMain.handle('content:targets', async (_event, { projectPath, name }) => {
    const { collection } = await collectionOf(projectPath, name);
    const { entries } = await listEntriesSliced(projectPath, collection);
    return { targets: entries.map((entry) => ({ id: entry.id, title: entry.title })) };
  });

  // One entry of a collection, sampled — what a picker shows beside the fields
  // of a page that lists them. Answered by the dev server because only it can
  // run the project's loaders; without one there is simply no sample.
  const syncs = createContentSyncs(syncDevContent);
  ipcMain.handle('content:sampleEntry', async (_event, { devUrl, name, id, index, changedAtMs }) => {
    if (!devUrl || !name) {
      return { entry: undefined };
    }
    try {
      const query = `c=${encodeURIComponent(name)}${id ? `&id=${encodeURIComponent(id)}` : ''}${index === undefined ? '' : `&i=${index}`}`;
      const ask = (): Promise<SampleEntryAnswer> => fetchSampleEntry(`${devUrl}/__avb/data?${query}`);
      const first = await ask();
      if (changedAtMs === undefined || !readsAsNone(first)) {
        return first;
      }
      // None read: the dev server's content store can be stale (see the
      // refresh hook in markerConfig), so it syncs once per change and is asked again.
      const outcome = await syncs.forChange(devUrl, changedAtMs);
      if (outcome.kind === 'unavailable') {
        return first;
      }
      if (outcome.kind === 'rejected') {
        return { entry: undefined, error: outcome.error };
      }
      const synced = await ask();
      // Still none: a server started before the project had a content config
      // never loaded it, and no sync will. It restarts once with the config,
      // and is asked again.
      if (readsAsNone(synced) && (await preview.restartForNewContentConfig(devUrl))) {
        return await ask();
      }
      return synced;
    } catch (error: unknown) {
      return { entry: undefined, error: errorMessage(error) };
    }
  });

  // What a page holds, sampled by the dev server: one of its own data calls —
  // `await getCampusPastors()` — run as the page's render does, or the values
  // its last render computed (previewServer/scopeCapture.ts).
  ipcMain.handle('content:sampleValue', async (_event, { projectPath, devUrl, pagePath, source }) => {
    if (!devUrl) {
      return { value: undefined };
    }
    switch (source.kind) {
      case 'call':
        return sampleCall(devUrl, projectPath, pagePath, source);
      case 'scope':
        return sampleScope(devUrl, projectPath, pagePath, source.sinceMs);
      default: {
        const exhaustive: never = source;
        return exhaustive;
      }
    }
  });

  // Where an import in a page actually points. The tag name is only a local
  // binding — `import Layout from '@/layouts/BaseLayout.astro'` renders as
  // <Layout> — so drilling into a component has to follow the import, not the
  // name.
  ipcMain.handle('project:resolveImport', async (_event, { projectPath, fromFile, spec }) => ({
    path: resolveImport(projectPath, fromFile, spec) ?? undefined,
  }));
}

// The value route waits up to 8 s for a render (SCOPE_SOURCE) and a call may
// take 10 s (VALUE_ENDPOINT); past this the dev server is not answering.
const SAMPLE_VALUE_MS_MAX = 15_000;

// One import's export, called with no arguments. The import is resolved here,
// so only a project module under src is ever asked for.
async function sampleCall(
  devUrl: string,
  projectPath: string,
  pagePath: string,
  call: { readonly spec: string; readonly name: string },
): Promise<ReturnType<typeof parseSampleValue>> {
  const target = resolveImport(projectPath, pagePath, call.spec);
  const rel = target ? toPosix(path.relative(projectPath, target)) : '';
  if (!rel.startsWith('src/')) {
    return { value: undefined };
  }
  const query = `m=${encodeURIComponent('/' + rel)}&f=${encodeURIComponent(call.name)}`;
  return fetchSampleValue(`${devUrl}/__avb/value?${query}`);
}

// The page's own last-rendered frontmatter values, by name. Only a project
// .astro file under src is asked for: that is what the preview marks.
async function sampleScope(devUrl: string, projectPath: string, pagePath: string, sinceMs: number): Promise<ReturnType<typeof parseSampleValue>> {
  const rel = toPosix(path.relative(projectPath, path.resolve(projectPath, pagePath)));
  if (!rel.startsWith('src/') || !rel.endsWith('.astro')) {
    return { value: undefined };
  }
  return fetchSampleValue(`${devUrl}/__avb/value?p=${encodeURIComponent(rel)}&since=${sinceMs}`);
}

async function fetchSampleValue(url: string): Promise<ReturnType<typeof parseSampleValue>> {
  assert(url.includes('/__avb/value?'), 'A value is read from the value route');
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(SAMPLE_VALUE_MS_MAX) });
    if (!response.ok) {
      return { value: undefined, error: englishText(messageRef('error.pages.devServerStatus', { status: response.status })) };
    }
    const input: unknown = await response.json();
    return parseSampleValue(input);
  } catch (error: unknown) {
    return { value: undefined, error: errorMessage(error) };
  }
}

type SampleEntryAnswer = ReturnType<typeof parseSampleEntry>;

// An answer that names no entry and no reason: the collection is empty, or the server has not loaded it.
function readsAsNone(answer: SampleEntryAnswer): boolean {
  return answer.error === undefined && (answer.entry === undefined || answer.entry === null);
}

async function fetchSampleEntry(url: string): Promise<SampleEntryAnswer> {
  assert(url.includes('/__avb/data?'), 'A sample is read from the data route');
  const response = await fetch(url, { signal: AbortSignal.timeout(DEV_REFRESH_TIMEOUT_MS) });
  if (!response.ok) {
    return { entry: undefined, error: englishText(messageRef('error.pages.devServerStatus', { status: response.status })) };
  }
  const input: unknown = await response.json();
  return parseSampleEntry(input);
}

// Has the dev server load every collection again (`/__avb/refresh`, electron/preview/markerConfig.ts).
async function syncDevContent(devUrl: string): Promise<ContentSyncOutcome> {
  const refreshed = await fetch(`${devUrl}/__avb/refresh`, { method: 'POST', signal: AbortSignal.timeout(DEV_REFRESH_TIMEOUT_MS) });
  if (!refreshed.ok) {
    // An Astro without the refresh hook answers 404: the empty read stands.
    return { kind: 'unavailable' };
  }
  // A sync that fails names the entry its schema rejects: that is the answer.
  const error = optionalText(record(await refreshed.json())['error']);
  return error === undefined ? { kind: 'synced' } : { kind: 'rejected', error };
}

// The refresh hook writes `null` for no error.
function optionalText(input: unknown): string | undefined {
  return typeof input === 'string' && input.length > 0 ? input : undefined;
}

// Asks the project's dev server (Stacki's own preview, on this computer) to sync the named loaders' collections
// again (`/__avb/refresh`, electron/preview/markerConfig.ts). No dev server running: nothing to refresh.
async function refreshDevLoaders(devUrl: string | undefined, loaders: readonly string[]): Promise<void> {
  if (devUrl === undefined) {
    return;
  }
  assert(loaders.length > 0, 'A dev refresh names its loaders');
  const response = await fetch(`${devUrl}/__avb/refresh`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ loaders }),
    signal: AbortSignal.timeout(DEV_REFRESH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`The dev server answered ${response.status}.`);
  }
}

/** A dev server's content sync refetches remote sources, and a read can wait for one: bounded like any fetch Stacki makes. */
const DEV_REFRESH_TIMEOUT_MS = 30_000;
