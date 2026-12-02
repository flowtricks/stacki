// REST API sources in Desktop's main process: the Add source step's sample fetch, planning and writing an add, a
// change (Edit connection) or a removal, Refresh, and the connection read back for editing. One object per call, like
// the CSV source's service (csvSourceService.ts); every refusal is a DescribedError the panel shows as a toast.
//
// Secrets: a key's value is read from `.env` here (or arrives once, typed, for a sample or an add), goes into one
// safeFetch request, and is checked against every copy Stacki writes (snapshot, cache): a reply that echoes the key is
// never saved. No line here logs; no answer carries a header, a query or a value.
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../../../shared/core/assert';
import { DescribedError } from '../../../../shared/properties/describedError';
import { described, type Described } from '../../../../shared/properties/i18n/messageRef';
import type { SourcePlan, SourceStep } from '../../../../shared/properties/cmsSources/csvSourceContract';
import { detectFields, detectLists, suggestAddress, uniqueAddresses } from '../../../../shared/properties/cmsSources/rest/restDetect';
import { keyEnvOf, keyOfDescriptor, type RestKey } from '../../../../shared/properties/cmsSources/rest/restKey';
import { REST_SOURCE_LIMITS } from '../../../../shared/properties/cmsSources/rest/restLimits';
import { itemsAt, pickFields, restRows, type RestRows } from '../../../../shared/properties/cmsSources/rest/restPick';
import { cachePathOf, cacheText, parseRestSnapshot, snapshotText, type RestSnapshot } from '../../../../shared/properties/cmsSources/rest/restSnapshot';
import type {
  KeySend,
  PreviewKey,
  RestConnection,
  RestPlanRequest,
  RestPreview,
  RestPreviewRequest,
  RestRefreshed,
  RestSourceSpec,
  RestStart,
  RestWritten,
} from '../../../../shared/properties/cmsSources/rest/restSourceContract';
import { describeFetchProblem } from '../../../../shared/properties/safeFetch/fetchProblem';
import { createProjectText, writeProjectText } from '../../../documents/documentWrites';
import type { SafeFetch } from '../../../lib/safeFetch/safeFetch';
import { configPathOf } from '../../contentConfig';
import type { ContentCollection } from '../../contentEntries';
import type { Git } from '../../projectEnv';
import { planProblem } from '../csvSourceService';
import { readProjectFile, recordStep, writeStep, type FileChange } from '../sourceSteps';
import { readRestFields } from './restConfigPatch';
import { fetchRestReply, type FetchKey, type RestFetchProblem } from './restFetch';
import { envNames } from './restEnvFiles';
import { deleteKey, readKeyValue, saveKey, type KeySaveProblem } from './restKeys';
import { planRest, restPlanContext, shownRestPlan } from './restSourcePlan';
import { restConfigOf, type RestConfig } from './restRecognition';

export interface RestSourceHost {
  readonly collections: () => Promise<readonly ContentCollection[]>;
  readonly fetcher: SafeFetch;
  readonly git: Git;
  readonly now: () => number;
  /** Asks the running dev server to load this kind's collections again (`/__avb/refresh`); absent with none running. */
  readonly devRefresh: (() => Promise<void>) | undefined;
}

export interface RestSourceService {
  readonly start: () => Promise<RestStart>;
  readonly preview: (request: RestPreviewRequest) => Promise<RestPreview>;
  readonly plan: (request: RestPlanRequest) => Promise<SourcePlan>;
  readonly add: (spec: RestSourceSpec, revision: string, keyValue: string | undefined) => Promise<RestWritten>;
  readonly edit: (collection: string, spec: RestSourceSpec, revision: string, keyValue: string | undefined) => Promise<RestWritten>;
  readonly remove: (
    collection: string,
    revision: string,
    choices: { readonly snapshot: 'keep' | 'delete'; readonly key: 'keep' | 'delete' },
  ) => Promise<SourceStep>;
  readonly refresh: (collection: string) => Promise<RestRefreshed>;
  readonly connection: (collection: string) => Promise<RestConnection>;
}

// When each source was last refreshed through Stacki, by project and collection: the rate limit's memory, bounded.
const refreshedAt = new Map<string, number>();

export function restSourceService(projectPath: string, host: RestSourceHost): RestSourceService {
  assert(path.isAbsolute(projectPath), 'A REST source service works on a project by its full path');
  const context = () => restPlanContext(projectPath, host.collections);
  const restCollection = async (collection: string) => {
    const found = (await host.collections()).find((each) => each.name === collection);
    const config = found === undefined ? undefined : restConfigOf(projectPath, found);
    if (config === undefined) {
      throw new DescribedError(described('cmsRest.problem.notASource', { collection }));
    }
    return config;
  };
  return {
    start: async () => ({ envNames: envNames(projectPath) }),
    preview: (request) => preview(projectPath, host, request),
    plan: async (request) => {
      const planned = planRest(await context(), request);
      return planned.ok ? shownRestPlan(request, planned.value) : { kind: 'refused', reason: planned.error.reason, subject: planned.error.subject };
    },
    add: async (spec, revision, keyValue) => {
      const request: RestPlanRequest = { kind: 'add-rest', spec, key: keyValue === undefined ? 'saved' : 'typed' };
      return written(projectPath, host, { request, planned: planRest(await context(), request), revision, spec, keyValue });
    },
    edit: async (collection, spec, revision, keyValue) => {
      const request: RestPlanRequest = { kind: 'edit-rest', collection, spec, key: keyValue === undefined ? 'saved' : 'typed' };
      return written(projectPath, host, { request, planned: planRest(await context(), request), revision, spec, keyValue });
    },
    remove: async (collection, revision, choices) => {
      const config = await restCollection(collection);
      const request: RestPlanRequest = { kind: 'remove-rest', collection, ...choices };
      const planned = planRest(await context(), request);
      if (!planned.ok) {
        throw new DescribedError(planProblem(planned.error.reason, planned.error.subject));
      }
      if (shownRestPlan(request, planned.value).revision !== revision) {
        throw new DescribedError(planProblem('changed', undefined));
      }
      const token = writeChanges(projectPath, planned.value.changes);
      // The key's line goes last and outside the undo step: a secret is never kept in memory for an undo.
      const env = planned.value.env?.name;
      if (env !== undefined) {
        const removed = await deleteKey(projectPath, env, host.git);
        if (!removed.ok) {
          throw new DescribedError(keyProblem(removed.error));
        }
      }
      fs.rmSync(path.join(projectPath, cachePathOf(collection)), { force: true });
      assert(config.url.length > 0, 'A removed source had an address');
      return { undo: token, row: undefined, collection };
    },
    refresh: async (collection) => refresh(projectPath, host, collection, await restCollection(collection)),
    connection: async (collection) => {
      const config = await restCollection(collection);
      const configPath = configPathOf(projectPath)?.rel;
      const text = configPath === undefined ? undefined : readProjectFile(projectPath, configPath);
      const fields = text === undefined ? undefined : readRestFields(text, collection);
      if (fields === undefined || fields.length === 0) {
        throw new DescribedError(planProblem('config-code', configPath));
      }
      const key = keyOfDescriptor(config);
      const env = keyEnvOf(key);
      const spec: RestSourceSpec = {
        collection,
        url: config.url,
        itemsPath: config.itemsPath,
        key,
        idField: config.idField,
        fields,
        snapshot: config.snapshot === undefined ? 'none' : 'save',
      };
      return { spec, keySaved: env !== undefined && readKeyValue(projectPath, env) !== undefined };
    },
  };
}

// --- the sample fetch ---------------------------------------------------------------------------

async function preview(projectPath: string, host: RestSourceHost, request: RestPreviewRequest): Promise<RestPreview> {
  const key = previewKey(projectPath, request.key);
  const fetched = await fetchRestReply(host.fetcher, { url: request.url, key });
  if (!fetched.ok) {
    throw new DescribedError(fetchProblemText(fetched.error));
  }
  const lists = detectLists(fetched.value.reply);
  const itemsPath = request.itemsPath ?? lists[0]?.path;
  const items = itemsPath === undefined ? undefined : itemsAt(fetched.value.reply, itemsPath);
  if (itemsPath === undefined || items === undefined) {
    if (request.itemsPath !== undefined) {
      throw new DescribedError(described('cmsRest.problem.listGone', { path: request.itemsPath === '' ? '…' : request.itemsPath }));
    }
    throw new DescribedError(described('cmsRest.problem.noList'));
  }
  const sample = items.slice(0, REST_SOURCE_LIMITS.sampleItemsMax);
  const fields = detectFields(sample);
  const rows = sample.slice(0, REST_SOURCE_LIMITS.previewRowsMax).map((item) => {
    const data = pickFields(item, fields);
    return fields.map((field) => cellText(data[field.key]));
  });
  return {
    host: fetched.value.host,
    lists,
    itemsPath,
    itemCount: items.length,
    fields,
    rows,
    idSuggestion: suggestAddress(sample, fields),
    addressKeys: fields.filter((field) => field.kind === 'value' && uniqueAddresses(sample, field)).map((field) => field.key),
  };
}

function previewKey(projectPath: string, key: PreviewKey): FetchKey | undefined {
  switch (key.kind) {
    case 'none':
      return undefined;
    case 'typed':
      return { send: key.send, value: key.value };
    case 'saved': {
      const value = readKeyValue(projectPath, key.env);
      if (value === undefined) {
        throw new DescribedError(described('cmsRest.problem.keyMissing', { name: key.env }));
      }
      return { send: key.send, value };
    }
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

function cellText(value: unknown): string {
  const text = value === undefined ? '' : Array.isArray(value) ? value.map(String).join(', ') : String(value);
  return text.length > REST_SOURCE_LIMITS.previewCellCharsMax ? `${text.slice(0, REST_SOURCE_LIMITS.previewCellCharsMax - 1)}…` : text;
}

// --- writing an add or an edit ------------------------------------------------------------------

interface WriteInput {
  readonly request: RestPlanRequest;
  readonly planned: ReturnType<typeof planRest>;
  readonly revision: string;
  readonly spec: RestSourceSpec;
  readonly keyValue: string | undefined;
}

async function written(projectPath: string, host: RestSourceHost, input: WriteInput): Promise<RestWritten> {
  const { planned, spec, keyValue } = input;
  if (!planned.ok) {
    throw new DescribedError(planProblem(planned.error.reason, planned.error.subject));
  }
  if (shownRestPlan(input.request, planned.value).revision !== input.revision) {
    throw new DescribedError(planProblem('changed', undefined));
  }
  const env = keyEnvOf(spec.key);
  // The key first, through the Secrets store: a source whose key could not be saved is not added at all.
  let envIgnore: RestWritten['envIgnore'] = 'none';
  if (env !== undefined && keyValue !== undefined) {
    const saved = await saveKey(projectPath, env, keyValue, host.git);
    if (!saved.ok) {
      throw new DescribedError(keyProblem(saved.error));
    }
    envIgnore = saved.value;
  }
  const value = env === undefined ? undefined : readKeyValue(projectPath, env);
  if (env !== undefined && value === undefined) {
    throw new DescribedError(described('cmsRest.problem.keyMissing', { name: env }));
  }
  // The rows the copies hold, fetched now with the saved key, exactly as the loader will read them. This fetch counts
  // as the source's latest refresh, so an immediate Refresh is held back like any other.
  const now = host.now();
  rememberRefresh(`${projectPath}\0${spec.collection}`, now);
  const rows = await fetchRows(host, spec, value);
  const snapshot = snapshotOf(rows, now);
  const changes: FileChange[] = [...planned.value.changes];
  if (planned.value.snapshot !== undefined) {
    changes.push({ file: planned.value.snapshot, before: undefined, after: guardedText(snapshotText(snapshot), value) });
  }
  const token = writeChanges(projectPath, changes);
  writeCache(projectPath, spec.collection, { ...snapshot, failedAtMs: undefined }, value);
  await host.devRefresh?.().catch(() => undefined);
  return { step: { undo: token, row: undefined, collection: spec.collection }, envIgnore };
}

function writeChanges(projectPath: string, changes: readonly FileChange[]): string {
  const real = changes.filter((change) => change.before !== change.after);
  assert(real.length > 0, 'A REST source change writes something');
  const step = writeStep(projectPath, real);
  if (!step.ok) {
    throw new DescribedError(described(step.error === 'changed' ? 'cmsSources.step.changed' : 'cmsSources.step.failed'));
  }
  return recordStep(real);
}

// --- Refresh -----------------------------------------------------------------------------------

async function refresh(projectPath: string, host: RestSourceHost, collection: string, config: RestConfig): Promise<RestRefreshed> {
  const now = host.now();
  const memory = `${projectPath}\0${collection}`;
  const last = refreshedAt.get(memory);
  if (last !== undefined && now - last < REST_SOURCE_LIMITS.refreshIntervalMsMin) {
    throw new DescribedError(described('cmsRest.problem.tooSoon', { seconds: Math.ceil((REST_SOURCE_LIMITS.refreshIntervalMsMin - (now - last)) / 1000) }));
  }
  rememberRefresh(memory, now);
  const configPath = configPathOf(projectPath)?.rel;
  const text = configPath === undefined ? undefined : readProjectFile(projectPath, configPath);
  const fields = text === undefined ? undefined : readRestFields(text, collection);
  if (fields === undefined) {
    throw new DescribedError(planProblem('config-code', configPath));
  }
  const key = keyOfDescriptor(config);
  const env = keyEnvOf(key);
  const value = env === undefined ? undefined : readKeyValue(projectPath, env);
  if (env !== undefined && value === undefined) {
    throw new DescribedError(described('cmsRest.problem.keyMissing', { name: env }));
  }
  const spec = { url: config.url, itemsPath: config.itemsPath, key, idField: config.idField, fields };
  let rows: RestRows;
  try {
    rows = await fetchRows(host, spec, value);
  } catch (failure: unknown) {
    markStale(projectPath, collection, now);
    throw failure;
  }
  const snapshot = snapshotOf(rows, now);
  writeCache(projectPath, collection, { ...snapshot, failedAtMs: undefined }, value);
  if (config.snapshot !== undefined) {
    writeProjectCopy(projectPath, config.snapshot, guardedText(snapshotText(snapshot), value));
  }
  await host.devRefresh?.().catch(() => undefined);
  return { fetchedAtMs: now, rowCount: rows.rows.length, skipped: rows.skipped, capped: rows.capped };
}

function rememberRefresh(memory: string, now: number): void {
  refreshedAt.delete(memory);
  refreshedAt.set(memory, now);
  for (const oldest of refreshedAt.keys()) {
    if (refreshedAt.size <= REST_SOURCE_LIMITS.refreshTimesMax) {
      break;
    }
    refreshedAt.delete(oldest);
  }
  assert(refreshedAt.size <= REST_SOURCE_LIMITS.refreshTimesMax, 'The refresh times stay bounded');
}

// A failed refresh keeps the rows and marks them stale, so the table's Refresh says so until one succeeds.
function markStale(projectPath: string, collection: string, now: number): void {
  const file = path.join(projectPath, cachePathOf(collection));
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  const parsed = parseRestSnapshot(text);
  if (parsed !== undefined) {
    writeFileQuietly(file, cacheText({ ...parsed, failedAtMs: now }));
  }
}

// --- shared steps ------------------------------------------------------------------------------

async function fetchRows(
  host: RestSourceHost,
  spec: Pick<RestSourceSpec, 'url' | 'itemsPath' | 'key' | 'idField' | 'fields'>,
  value: string | undefined,
): Promise<RestRows> {
  const send = sendOf(spec.key);
  const fetched = await fetchRestReply(host.fetcher, { url: spec.url, key: send === undefined || value === undefined ? undefined : { send, value } });
  if (!fetched.ok) {
    throw new DescribedError(fetchProblemText(fetched.error));
  }
  const items = itemsAt(fetched.value.reply, spec.itemsPath);
  if (items === undefined) {
    throw new DescribedError(described('cmsRest.problem.listGone', { path: spec.itemsPath === '' ? '…' : spec.itemsPath }));
  }
  return restRows(items, spec.fields, spec.idField);
}

function sendOf(key: RestKey): KeySend | undefined {
  switch (key.kind) {
    case 'none':
      return undefined;
    case 'bearer':
      return { kind: 'bearer' };
    case 'header':
      return { kind: 'header', name: key.name };
    case 'query':
      return { kind: 'query', name: key.name };
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

function snapshotOf(rows: RestRows, fetchedAtMs: number): RestSnapshot {
  return { fetchedAtMs, rows: rows.rows, skipped: rows.skipped, capped: rows.capped };
}

/** A copy's text, refused when any part of it holds the key's text: a reply that echoes a key is never saved. */
export function guardedText(text: string, keyValue: string | undefined): string {
  if (keyValue !== undefined && keyValue.length >= 4 && text.includes(keyValue)) {
    throw new DescribedError(described('cmsRest.problem.keyInData'));
  }
  return text;
}

function writeCache(projectPath: string, collection: string, cache: Parameters<typeof cacheText>[0], keyValue: string | undefined): void {
  const file = path.join(projectPath, cachePathOf(collection));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeFileQuietly(file, guardedText(cacheText(cache), keyValue));
}

// The snapshot after a Refresh: written in place (not an undo step: a refresh is the source's own data arriving).
function writeProjectCopy(projectPath: string, relative: string, text: string): void {
  const file = path.join(projectPath, relative);
  const before = readProjectFile(projectPath, relative);
  if (before === text) {
    return;
  }
  if (before === undefined) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    createProjectText(file, text);
  } else {
    writeProjectText(file, text, before);
  }
}

// The cache is Stacki's own file in an ignored folder: a plain write, its failure only loses a faster first frame.
function writeFileQuietly(file: string, text: string): void {
  try {
    fs.writeFileSync(file, text);
  } catch {
    // The table then opens from the snapshot, or empty until the next Refresh.
  }
}

// --- words ------------------------------------------------------------------------------------

export function fetchProblemText(problem: RestFetchProblem): Described {
  switch (problem.kind) {
    case 'fetch':
      return describeFetchProblem(problem.problem);
    case 'key-refused':
      return described('cmsRest.problem.keyRefused', { status: problem.status });
    case 'not-found':
      return described('cmsRest.problem.notFound');
    case 'other-host':
      return described('cmsRest.problem.otherHost');
    case 'too-many-redirects':
      return described('safeFetch.tooManyRedirects');
    case 'reply':
      return described(
        problem.problem === 'too-deep' ? 'cmsRest.problem.tooDeep' : problem.problem === 'not-json' ? 'cmsRest.problem.notJson' : 'cmsRest.problem.noList',
      );
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

function keyProblem(problem: KeySaveProblem): Described {
  return problem.kind === 'tracked' ? described('cmsRest.problem.envTracked') : described('cmsRest.problem.envFailed');
}
