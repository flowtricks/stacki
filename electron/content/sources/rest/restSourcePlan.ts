// The files adding, changing or removing a REST API source writes, worked out before anything is written; Review
// changes shows exactly these and Add writes exactly these (the revision names them, as for the CSV source,
// csvSourcePlan.ts). Three things are shown but written another way, because they must not sit in an undo step:
//   - `.env`: the key's line, masked (`STACKI_API_PRODUCTS=••••••••`), saved through the Secrets store when the
//     person adds; never the file's text, which holds other secrets;
//   - the snapshot: shown as its shape, written with the rows fetched when the source is added (its content is not
//     part of the revision; its presence is);
// Adding writes the collection into the content config, the loader file Stacki owns (src/loaders/rest-json.ts, once,
// kept when edited), `.env.example`'s line when the project keeps that file, and the snapshot when asked.
import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import { kindSupport, type AstroVersion } from '../../../../shared/properties/cmsSources/astroSupport';
import { changedLines } from '../../../../shared/properties/cmsSources/changedLines';
import type { PlannedFile, PlanRefusal, SourcePlan } from '../../../../shared/properties/cmsSources/csvSourceContract';
import { hasSourceMarker } from '../../../../shared/properties/cmsSources/loaderRecognition';
import { keyEnvOf } from '../../../../shared/properties/cmsSources/rest/restKey';
import { REST_LOADER_SOURCE } from '../../../../shared/properties/cmsSources/rest/restLoaderSource';
import { snapshotPathOf } from '../../../../shared/properties/cmsSources/rest/restSnapshot';
import type { KeyEntry, RestPlanRequest, RestSourceSpec } from '../../../../shared/properties/cmsSources/rest/restSourceContract';
import { SOURCE_LOADER_FILES } from '../../../../shared/properties/cmsSources/sourceKinds';
import { CONTENT_CONFIG_PATH } from '../../astroCollectionConfig';
import { configPathOf } from '../../contentConfig';
import { installedAstroVersion } from '../astroInstalled';
import type { ContentCollection } from '../../contentEntries';
import { planRevision } from '../csvSourcePlan';
import { isEarlierLoader, readProjectFile, realChanges, type FileChange } from '../sourceSteps';
import { addRestCollection, newRestConfigText, removeRestCollection, replaceRestCollection } from './restConfigPatch';
import { envExampleChange, envNames } from './restEnvFiles';
import { restConfigOf } from './restRecognition';

export const REST_LOADER = SOURCE_LOADER_FILES['rest-api'];
/** What the review shows for a key's line in `.env`: never its value. */
export const MASKED_KEY = '••••••••';

export interface RestPlanContext {
  readonly projectPath: string;
  readonly astro: AstroVersion | undefined;
  readonly collections: readonly ContentCollection[];
  readonly configPath: string | undefined;
  /** The `.env` names in use, to say whether a key's line is added or changed. */
  readonly envNames: readonly string[];
}

export type RestRefused = { readonly reason: PlanRefusal; readonly subject: string | undefined };

/** A planned REST change: the files written as one step, and what the review shows beside them. */
export interface RestPlanned {
  readonly changes: readonly FileChange[];
  /** Created by the add, after the step's other files, from the rows fetched then. */
  readonly snapshot: string | undefined;
  /** The `.env` line a key adds, changes or removes, shown masked. */
  readonly env: { readonly name: string; readonly action: 'create' | 'change' | 'remove' } | undefined;
}

export function planRest(context: RestPlanContext, request: RestPlanRequest): Result<RestPlanned, RestRefused> {
  switch (request.kind) {
    case 'add-rest':
      return planAdd(context, request.spec, request.key);
    case 'edit-rest':
      return planEdit(context, request.collection, request.spec, request.key);
    case 'remove-rest':
      return planRemove(context, request);
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

/** A REST plan for `sourcePlan` on the content calls (Desktop and Studio): names only, nothing fetched. */
export async function planRestSource(
  projectPath: string,
  request: RestPlanRequest,
  collections: () => Promise<readonly ContentCollection[]>,
): Promise<SourcePlan> {
  const planned = planRest(await restPlanContext(projectPath, collections), request);
  return planned.ok ? shownRestPlan(request, planned.value) : { kind: 'refused', reason: planned.error.reason, subject: planned.error.subject };
}

/** The project facts a REST plan reads, afresh for every plan. */
export async function restPlanContext(projectPath: string, collections: () => Promise<readonly ContentCollection[]>): Promise<RestPlanContext> {
  return {
    projectPath,
    astro: installedAstroVersion(projectPath),
    collections: await collections(),
    configPath: configPathOf(projectPath)?.rel,
    envNames: envNames(projectPath),
  };
}

/** The plan as the review shows it, with the revision that names it (the snapshot's rows and `.env` are not in it). */
export function shownRestPlan(request: RestPlanRequest, planned: RestPlanned): Extract<SourcePlan, { readonly kind: 'plan' }> {
  const files: PlannedFile[] = planned.changes.map((change) => {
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
  if (planned.snapshot !== undefined) {
    files.push({ path: planned.snapshot, action: 'create', text: SNAPSHOT_SHAPE, changed: [] });
  }
  if (planned.env !== undefined) {
    const line = `${planned.env.name}=${planned.env.action === 'remove' ? '' : MASKED_KEY}`;
    // Always "change": the review must never say `.env` itself is created or removed, only this one line.
    files.push({ path: '.env', action: 'change', text: `${line}\n`, changed: [{ from: 1, to: 1 }] });
  }
  return { kind: 'plan', revision: planRevision({ request, snapshot: planned.snapshot, env: planned.env }, planned.changes), files };
}

/** What the review shows for a snapshot before its rows are fetched: its shape. */
const SNAPSHOT_SHAPE = [
  '{',
  '  "stacki": 1,',
  '  "kind": "rest-api",',
  '  "fetchedAt": "…",',
  '  "items": [',
  '    { "id": "…", "data": { … } }',
  '  ]',
  '}',
  '',
].join('\n');

function planAdd(context: RestPlanContext, spec: RestSourceSpec, keyEntry: KeyEntry): Result<RestPlanned, RestRefused> {
  const support = kindSupport('rest-api', context.astro);
  if (support.kind === 'unsupported') {
    return refused(support.reason, undefined);
  }
  if (context.collections.some((each) => each.name === spec.collection)) {
    return refused('name-taken', spec.collection);
  }
  const snapshot = spec.snapshot === 'save' ? snapshotPathOf(spec.collection) : undefined;
  if (snapshot !== undefined && readProjectFile(context.projectPath, snapshot) !== undefined) {
    return refused('file-exists', snapshot);
  }
  const config = configAdd(context, spec);
  if (!config.ok) {
    return config;
  }
  const loader = loaderChange(context.projectPath);
  if (!loader.ok) {
    return loader;
  }
  const env = keyEnvOf(spec.key);
  const example = env === undefined ? undefined : envExampleChange(context.projectPath, env);
  const changes = realChanges([config.value, loader.value, ...(example === undefined ? [] : [example])]);
  assert(changes.length >= 1, 'Adding a source changes the config at least');
  return ok({ changes, snapshot, env: envLine(context, env, keyEntry) });
}

function planEdit(context: RestPlanContext, collection: string, spec: RestSourceSpec, keyEntry: KeyEntry): Result<RestPlanned, RestRefused> {
  const found = context.collections.find((each) => each.name === collection);
  if (found === undefined || restConfigOf(context.projectPath, found) === undefined || context.configPath === undefined || spec.collection !== collection) {
    return refused('not-a-source', collection);
  }
  const before = readProjectFile(context.projectPath, context.configPath);
  const after = before === undefined ? undefined : replaceRestCollection(before, spec, context.configPath);
  if (after === undefined || !after.ok) {
    return refused('config-code', context.configPath);
  }
  const snapshotPath = snapshotPathOf(collection);
  const snapshot = spec.snapshot === 'save' && readProjectFile(context.projectPath, snapshotPath) === undefined ? snapshotPath : undefined;
  const env = keyEnvOf(spec.key);
  const example = env === undefined ? undefined : envExampleChange(context.projectPath, env);
  const changes = realChanges([{ file: context.configPath, before, after: after.value }, ...(example === undefined ? [] : [example])]);
  return ok({ changes, snapshot, env: envLine(context, env, keyEntry) });
}

function planRemove(context: RestPlanContext, request: Extract<RestPlanRequest, { readonly kind: 'remove-rest' }>): Result<RestPlanned, RestRefused> {
  const found = context.collections.find((each) => each.name === request.collection);
  const config = found === undefined ? undefined : restConfigOf(context.projectPath, found);
  if (config === undefined || context.configPath === undefined) {
    return refused('not-a-source', request.collection);
  }
  const before = readProjectFile(context.projectPath, context.configPath);
  const removed = before === undefined ? undefined : removeRestCollection(before, request.collection);
  if (removed === undefined || !removed.ok) {
    return refused('config-code', context.configPath);
  }
  const changes: FileChange[] = [{ file: context.configPath, before, after: removed.value.text }];
  const loader = readProjectFile(context.projectPath, REST_LOADER);
  // Only a loader nothing uses, still exactly as Stacki wrote it, goes; an edited one is the person's.
  if (removed.value.loaderUnused && loader !== undefined && (loader === REST_LOADER_SOURCE || isEarlierLoader(loader))) {
    changes.push({ file: REST_LOADER, before: loader, after: undefined });
  }
  if (request.snapshot === 'delete' && config.snapshot !== undefined) {
    const text = readProjectFile(context.projectPath, config.snapshot);
    if (text !== undefined) {
      changes.push({ file: config.snapshot, before: text, after: undefined });
    }
  }
  const env = request.key === 'delete' ? (config.headers[0]?.env ?? config.params[0]?.env) : undefined;
  const line = env !== undefined && context.envNames.includes(env) ? { name: env, action: 'remove' as const } : undefined;
  return ok({ changes, snapshot: undefined, env: line });
}

// The key's line in `.env`, when one is typed now: added under a new name, or changing the one there.
function envLine(context: RestPlanContext, env: string | undefined, keyEntry: KeyEntry): RestPlanned['env'] {
  if (env === undefined || keyEntry === 'saved') {
    return undefined;
  }
  return { name: env, action: context.envNames.includes(env) ? 'change' : 'create' };
}

function configAdd(context: RestPlanContext, spec: RestSourceSpec): Result<FileChange, RestRefused> {
  const path = context.configPath ?? CONTENT_CONFIG_PATH;
  const before = context.configPath === undefined ? undefined : readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return ok({ file: path, before: undefined, after: newRestConfigText(spec) });
  }
  const added = addRestCollection(before, spec, path);
  if (!added.ok) {
    return added.error === 'name-taken' ? refused('name-taken', spec.collection) : refused('config-code', path);
  }
  return ok({ file: path, before, after: added.value });
}

// Written when absent, left alone when it is Stacki's (as written or edited), refused when the path holds another file.
function loaderChange(projectPath: string): Result<FileChange, RestRefused> {
  const current = readProjectFile(projectPath, REST_LOADER);
  if (current === undefined) {
    return ok({ file: REST_LOADER, before: undefined, after: REST_LOADER_SOURCE });
  }
  if (!hasSourceMarker(current, 'rest-api')) {
    return refused('loader-foreign', REST_LOADER);
  }
  return ok({ file: REST_LOADER, before: current, after: isEarlierLoader(current) ? REST_LOADER_SOURCE : current });
}

function refused(reason: PlanRefusal, subject: string | undefined): Result<never, RestRefused> {
  return err({ reason, subject });
}
