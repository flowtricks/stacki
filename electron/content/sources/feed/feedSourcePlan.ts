// The files adding, relinking or removing a feed source writes, worked out before anything is written. Review changes
// shows exactly these, and the write plans again and refuses when the plan's revision moved, so what was reviewed is
// what lands (the same contract as the CSV source, csvSourcePlan.ts).
//
// Adding writes the collection into the content config (made when there is none), the loader file Stacki owns
// (src/loaders/stacki-feed.ts, written once and kept when the person edited it) and, when the person keeps one, the
// snapshot of the posts the preview read (src/data/<collection>.snapshot.json), so the first build after adding has
// posts even if the feed is down (facts §3: adding a source clears Astro's cache). Removing takes all three back out;
// the loader only when nothing else uses it and it is still as Stacki wrote it.
import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import { kindSupport } from '../../../../shared/properties/cmsSources/astroSupport';
import type { PlanRefusal } from '../../../../shared/properties/cmsSources/csvSourceContract';
import type { FeedSourceSpec } from '../../../../shared/properties/cmsSources/feedSourceContract';
import { hasSourceMarker } from '../../../../shared/properties/cmsSources/loaderRecognition';
import { parseSourceConfig, type SourceConfig } from '../../../../shared/properties/cmsSources/sourceConfig';
import { FEED_LOADER_PATH, FEED_LOADER_TEXT } from '../../../../shared/properties/dataSources/feed/feedLoaderFile';
import { CONTENT_CONFIG_PATH } from '../../astroCollectionConfig';
import type { ContentCollection } from '../../contentEntries';
import type { PlanContext } from '../csvSourcePlan';
import { isEarlierLoader, readProjectFile, realChanges, type FileChange } from '../sourceSteps';
import { addFeedCollection, newFeedConfigText, removeFeedCollection, replaceFeedUrl, type FeedDeclaration } from './feedConfigPatch';
import { snapshotPathFor, snapshotText, type FeedRows } from './feedSnapshot';

type Refused = { readonly reason: PlanRefusal; readonly subject: string | undefined };
export type FeedPlanned = Result<readonly FileChange[], Refused>;
export type FeedConfig = Extract<SourceConfig, { readonly kind: 'rss-feed' }>;

/** A collection's feed config, read from the descriptor its loader carries; undefined for any other collection. */
export function feedConfigOf(collection: ContentCollection | undefined): FeedConfig | undefined {
  const loader: unknown = collection?.loader;
  if (typeof loader !== 'object' || loader === null || !('source' in loader)) {
    return undefined;
  }
  const config = parseSourceConfig(loader.source);
  return config.ok && config.value.kind === 'rss-feed' ? config.value : undefined;
}

export function planAddFeed(context: PlanContext, spec: FeedSourceSpec, rows: FeedRows): FeedPlanned {
  const support = kindSupport('rss-feed', context.astro);
  if (support.kind === 'unsupported') {
    return refused(support.reason, undefined);
  }
  if (!/^[a-z][A-Za-z0-9]*$/.test(spec.collection) || context.collections.some((each) => each.name === spec.collection)) {
    return refused('name-taken', spec.collection);
  }
  const reader = context.collections.find((each) => feedConfigOf(each)?.url === spec.url);
  if (reader !== undefined) {
    return refused('already-added', reader.name);
  }
  const snapshot = spec.snapshot === 'committed' ? snapshotPathFor(spec.collection) : undefined;
  const declaration: FeedDeclaration = { collection: spec.collection, url: spec.url, itemsMax: spec.itemsMax, idFrom: spec.idFrom, snapshot };
  const config = configChange(context, declaration);
  if (!config.ok) {
    return config;
  }
  const loader = loaderChange(context.projectPath);
  if (!loader.ok) {
    return loader;
  }
  const changes: FileChange[] = [config.value, loader.value];
  if (snapshot !== undefined) {
    if (readProjectFile(context.projectPath, snapshot) !== undefined) {
      return refused('file-exists', snapshot);
    }
    changes.push({ file: snapshot, before: undefined, after: snapshotText({ ...rows, items: rows.items.slice(0, spec.itemsMax) }) });
  }
  const real = realChanges(changes);
  assert(real.length >= 1, 'Adding a feed changes the config at least');
  return ok(real);
}

/** A new link for a feed source: the config's url, and its snapshot rewritten from the new feed when it keeps one. */
export function planReplaceFeed(context: PlanContext, collection: string, url: string, rows: FeedRows): FeedPlanned {
  const found = context.collections.find((each) => each.name === collection);
  const config = feedConfigOf(found);
  if (config === undefined || context.configPath === undefined) {
    return refused('not-a-source', collection);
  }
  const before = readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return refused('not-a-source', collection);
  }
  const replaced = replaceFeedUrl(before, collection, url);
  if (!replaced.ok) {
    return refused(replaced.error === 'not-a-source' ? 'not-a-source' : 'config-code', replaced.error === 'not-a-source' ? collection : context.configPath);
  }
  const changes: FileChange[] = [{ file: context.configPath, before, after: replaced.value }];
  if (config.snapshot !== undefined) {
    changes.push({
      file: config.snapshot,
      before: readProjectFile(context.projectPath, config.snapshot),
      after: snapshotText({ ...rows, items: rows.items.slice(0, config.itemsMax) }),
    });
  }
  return ok(realChanges(changes));
}

export function planRemoveFeed(context: PlanContext, collection: string): FeedPlanned {
  const found = context.collections.find((each) => each.name === collection);
  const config = feedConfigOf(found);
  if (config === undefined || context.configPath === undefined) {
    return refused('not-a-source', collection);
  }
  const before = readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return refused('not-a-source', collection);
  }
  const removed = removeFeedCollection(before, collection);
  if (!removed.ok) {
    return refused(removed.error === 'not-a-source' ? 'not-a-source' : 'config-code', removed.error === 'not-a-source' ? collection : context.configPath);
  }
  const changes: FileChange[] = [{ file: context.configPath, before, after: removed.value.text }];
  const loader = readProjectFile(context.projectPath, FEED_LOADER_PATH);
  // Only a loader nothing uses, still exactly as Stacki wrote it, goes; an edited one is the person's.
  if (removed.value.loaderUnused && loader !== undefined && (loader === FEED_LOADER_TEXT || isEarlierLoader(loader))) {
    changes.push({ file: FEED_LOADER_PATH, before: loader, after: undefined });
  }
  const snapshot = config.snapshot === undefined ? undefined : readProjectFile(context.projectPath, config.snapshot);
  if (config.snapshot !== undefined && snapshot !== undefined) {
    // The snapshot is Stacki's copy of the feed; it goes with the source and comes back with Undo.
    changes.push({ file: config.snapshot, before: snapshot, after: undefined });
  }
  return ok(changes);
}

/** Files a plan leaves as they are on purpose: an edited loader file, kept for the person. */
export function keptFeedFiles(projectPath: string, changes: readonly FileChange[]): readonly string[] {
  const loader = readProjectFile(projectPath, FEED_LOADER_PATH);
  const touched = changes.some((change) => change.file === FEED_LOADER_PATH);
  return loader !== undefined && loader !== FEED_LOADER_TEXT && !isEarlierLoader(loader) && !touched ? [FEED_LOADER_PATH] : [];
}

function refused(reason: PlanRefusal, subject: string | undefined): FeedPlanned {
  return err({ reason, subject });
}

function configChange(context: PlanContext, declaration: FeedDeclaration): Result<FileChange, Refused> {
  const configPath = context.configPath ?? CONTENT_CONFIG_PATH;
  const before = context.configPath === undefined ? undefined : readProjectFile(context.projectPath, context.configPath);
  if (before === undefined) {
    return ok({ file: configPath, before: undefined, after: newFeedConfigText(declaration, configPath) });
  }
  const added = addFeedCollection(before, declaration, configPath);
  if (!added.ok) {
    const taken = added.error === 'name-taken';
    return err({ reason: taken ? 'name-taken' : 'config-code', subject: taken ? declaration.collection : configPath });
  }
  return ok({ file: configPath, before, after: added.value });
}

// The loader file: written when absent, left alone when it is Stacki's (as written, or edited by the person), and a
// refusal when that path holds somebody else's file, which Stacki would not recognise as its loader.
function loaderChange(projectPath: string): Result<FileChange, Refused> {
  const current = readProjectFile(projectPath, FEED_LOADER_PATH);
  if (current === undefined) {
    return ok({ file: FEED_LOADER_PATH, before: undefined, after: FEED_LOADER_TEXT });
  }
  if (!hasSourceMarker(current, 'rss-feed')) {
    return err({ reason: 'loader-foreign', subject: FEED_LOADER_PATH });
  }
  return ok({ file: FEED_LOADER_PATH, before: current, after: isEarlierLoader(current) ? FEED_LOADER_TEXT : current });
}
