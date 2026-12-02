// Feed sources in the content service (astroRemoteService.ts): the Add source step's preview of a pasted link, the
// plans and writes for adding, relinking and removing a feed source (one undo step each), and Refresh. One object for
// Desktop main and Studio's server alike; only a host with a network (Desktop) can fetch. Studio's server has none:
// there a feed source shows the posts its snapshot holds, and every fetch is refused in words.
//
// What a preview read is kept for a few minutes, so the plan the person reviews and the write that follows use the
// same posts (and the same revision) without fetching again. Refresh is limited to once per 30 seconds per source.
import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../../../shared/core/assert';
import type { PlanRefusal, SourcePlan, SourceStep } from '../../../../shared/properties/cmsSources/csvSourceContract';
import {
  FEED_SOURCE_LIMITS,
  type FeedPreview,
  type FeedPreviewRequest,
  type FeedRefreshAnswer,
  type FeedSourceSpec,
} from '../../../../shared/properties/cmsSources/feedSourceContract';
import { SOURCE_LOADER_NAMES } from '../../../../shared/properties/cmsSources/sourceKinds';
import { suggestedIdSource, withIdSource, type FeedIdSource, type ParsedFeed } from '../../../../shared/properties/dataSources/feed/feedRead';
import { DescribedError } from '../../../../shared/properties/describedError';
import { described } from '../../../../shared/properties/i18n/messageRef';
import type { ContentCollection } from '../../contentEntries';
import { configPathOf } from '../../contentConfig';
import { installedAstroVersion } from '../astroInstalled';
import { planRevision, shownPlan, type PlanContext } from '../csvSourcePlan';
import { planProblem } from '../csvSourceService';
import { recordStep, writeStep, type StepProblem } from '../sourceSteps';
import { fetchFeed, fetchFeedOrPage, type FeedFetchNetwork } from './feedFetch';
import { feedConfigOf, keptFeedFiles, planAddFeed, planRemoveFeed, planReplaceFeed, type FeedPlanned } from './feedSourcePlan';
import { rowsFileOf, snapshotText, type FeedRows } from './feedSnapshot';

export const FEED_SERVICE_LIMITS = {
  /** Preview reads kept for the plan and write that follow them. */
  previewsKeptMax: 8,
  previewKeptMs: 10 * 60_000,
  /** Lines of a snapshot Review changes shows: a saved copy of 200 posts would bury the config's lines. */
  snapshotReviewLinesMax: 120,
  /** Sources whose last Refresh time is remembered, oldest forgotten first. */
  refreshTimesMax: 64,
  refreshIntervalMsMin: FEED_SOURCE_LIMITS.refreshIntervalMsMin,
} as const satisfies Record<string, number>;

/** What only a host that may reach the web provides: Desktop's main process. */
export interface FeedNetwork extends FeedFetchNetwork {
  /** Asks the running dev server, if any, to load these loaders' collections again (`/__avb/refresh`). */
  readonly refreshDev: (loaders: readonly string[]) => Promise<void>;
  readonly now: () => number;
}

export interface FeedSourceHost {
  readonly collections: () => Promise<readonly ContentCollection[]>;
  /** Undefined where the host may not fetch (Studio's server): previews, adds, relinks and Refresh are refused. */
  readonly network: FeedNetwork | undefined;
}

export type FeedPlanRequest =
  | { readonly kind: 'add-feed'; readonly spec: FeedSourceSpec }
  | { readonly kind: 'replace-feed'; readonly collection: string; readonly url: string }
  | { readonly kind: 'remove'; readonly collection: string };

export interface FeedSourceService {
  readonly preview: (request: FeedPreviewRequest) => Promise<FeedPreview>;
  readonly plan: (request: FeedPlanRequest) => Promise<SourcePlan>;
  readonly add: (spec: FeedSourceSpec, revision: string) => Promise<SourceStep>;
  readonly replace: (collection: string, url: string, revision: string) => Promise<SourceStep>;
  readonly remove: (collection: string, revision: string) => Promise<SourceStep>;
  readonly refresh: (collection: string) => Promise<FeedRefreshAnswer>;
  /** Whether a collection is a feed source this service plans for. */
  readonly owns: (collection: string) => Promise<boolean>;
}

interface KeptRead {
  readonly url: string;
  readonly feed: ParsedFeed;
  readonly fetchedAtMs: number;
}

// Reads kept per process, by the link asked for and the link read: a preview and the add that follows it meet here.
const keptReads = new Map<string, KeptRead>();
// When each source was last refreshed, by project and collection.
const refreshTimes = new Map<string, number>();

export function feedSourceService(projectPath: string, host: FeedSourceHost): FeedSourceService {
  assert(path.isAbsolute(projectPath), 'A feed source service works on a project by its full path');
  const context = async (): Promise<PlanContext> => ({
    projectPath,
    astro: installedAstroVersion(projectPath),
    collections: await host.collections(),
    configPath: configPathOf(projectPath)?.rel,
  });
  const network = (): FeedNetwork => {
    if (host.network === undefined) {
      throw new DescribedError(described('cmsFeed.desktopOnly'));
    }
    return host.network;
  };
  const rowsFor = async (url: string, idFrom: FeedIdSource): Promise<FeedRows> => {
    const read = await keptOrFetched(network(), url);
    return { url: read.url, title: read.feed.title, fetchedAtMs: read.fetchedAtMs, items: withIdSource(read.feed.items, idFrom) };
  };
  const planned = async (request: FeedPlanRequest): Promise<FeedPlanned> => {
    const facts = await context();
    switch (request.kind) {
      case 'add-feed':
        return planAddFeed(facts, request.spec, await rowsFor(request.spec.url, request.spec.idFrom));
      case 'replace-feed': {
        const config = feedConfigOf(facts.collections.find((each) => each.name === request.collection));
        return planReplaceFeed(facts, request.collection, request.url, await rowsFor(request.url, config?.idFrom ?? 'link'));
      }
      case 'remove':
        return planRemoveFeed(facts, request.collection);
      default: {
        const exhaustive: never = request;
        return exhaustive;
      }
    }
  };
  const written = async (request: FeedPlanRequest, revision: string): Promise<string> => {
    const changes = await planned(request);
    if (!changes.ok) {
      throw new DescribedError(planProblem(changes.error.reason, changes.error.subject));
    }
    if (planRevision(request, changes.value) !== revision) {
      throw new DescribedError(planProblem('changed', undefined));
    }
    const step = writeStep(projectPath, changes.value);
    if (!step.ok) {
      throw new DescribedError(stepProblem(step.error));
    }
    return recordStep(changes.value);
  };
  return {
    preview: async (request) => previewOf(network(), request),
    plan: async (request) => {
      const changes = await planned(request);
      if (!changes.ok) {
        return refusal(changes.error.reason, changes.error.subject);
      }
      return withShortSnapshots(shownPlan(request, changes.value, request.kind === 'remove' ? [] : keptFeedFiles(projectPath, changes.value)));
    },
    add: async (spec, revision) => {
      const token = await written({ kind: 'add-feed', spec }, revision);
      if (spec.snapshot === 'none') {
        // No snapshot in the site: Stacki keeps its own copy, so the table shows the posts at once.
        const rows = await rowsFor(spec.url, spec.idFrom);
        writeRows(
          projectPath,
          rowsFileOf({ kind: 'rss-feed', url: spec.url, itemsMax: spec.itemsMax, idFrom: spec.idFrom, snapshot: undefined }, spec.collection),
          {
            ...rows,
            items: rows.items.slice(0, spec.itemsMax),
          },
        );
      }
      return { undo: token, row: undefined, collection: spec.collection };
    },
    replace: async (collection, url, revision) => {
      const token = await written({ kind: 'replace-feed', collection, url }, revision);
      return { undo: token, row: undefined, collection };
    },
    remove: async (collection, revision) => {
      const token = await written({ kind: 'remove', collection }, revision);
      return { undo: token, row: undefined, collection };
    },
    refresh: async (collection) => refreshOf(projectPath, { host, network: network() }, collection),
    owns: async (collection) => feedConfigOf((await host.collections()).find((each) => each.name === collection)) !== undefined,
  };
}

async function previewOf(network: FeedNetwork, request: FeedPreviewRequest): Promise<FeedPreview> {
  const fetched = await fetchFeedOrPage(network, request.url, request.idFrom ?? 'link');
  if (!fetched.ok) {
    throw new DescribedError(fetched.error);
  }
  if (fetched.value.kind === 'page') {
    return { kind: 'choices', feeds: fetched.value.feeds };
  }
  const read: KeptRead = { url: fetched.value.url, feed: fetched.value.feed, fetchedAtMs: network.now() };
  keep(request.url, read, network.now());
  keep(read.url, read, network.now());
  const idSuggestion = suggestedIdSource(read.feed);
  const idFrom = request.idFrom ?? idSuggestion;
  const items = withIdSource(read.feed.items, idFrom);
  return {
    kind: 'feed',
    url: read.url,
    title: read.feed.title.slice(0, FEED_SOURCE_LIMITS.titleCharsMax),
    format: read.feed.format,
    itemCount: items.length,
    idSuggestion,
    idFrom,
    items: items.slice(0, FEED_SOURCE_LIMITS.previewItemsMax).map((item) => ({
      id: item.id,
      title: item.title.slice(0, FEED_SOURCE_LIMITS.titleCharsMax),
      published: item.published,
      summary: item.summary?.slice(0, FEED_SOURCE_LIMITS.previewTextCharsMax),
      image: item.image,
    })),
  };
}

async function refreshOf(
  projectPath: string,
  where: { readonly host: FeedSourceHost; readonly network: FeedNetwork },
  collection: string,
): Promise<FeedRefreshAnswer> {
  const found = (await where.host.collections()).find((each) => each.name === collection);
  const config = feedConfigOf(found);
  if (config === undefined) {
    throw new DescribedError(described('cmsFeed.notFeedSource', { collection }));
  }
  const now = where.network.now();
  const key = `${projectPath}\u0000${collection}`;
  const last = refreshTimes.get(key);
  if (last !== undefined && now - last < FEED_SERVICE_LIMITS.refreshIntervalMsMin) {
    throw new DescribedError(described('cmsFeed.refresh.tooSoon', { seconds: Math.ceil((FEED_SERVICE_LIMITS.refreshIntervalMsMin - (now - last)) / 1000) }));
  }
  remember(refreshTimes, key, now, FEED_SERVICE_LIMITS.refreshTimesMax);
  const fetched = await fetchFeed(where.network, config.url, config.idFrom);
  if (!fetched.ok) {
    // The rows on disk stay as they were: the table keeps showing the last good posts.
    throw new DescribedError(fetched.error);
  }
  const items = fetched.value.feed.items.slice(0, config.itemsMax);
  writeRows(projectPath, rowsFileOf(config, collection), { url: config.url, title: fetched.value.feed.title, fetchedAtMs: now, items });
  try {
    await where.network.refreshDev([SOURCE_LOADER_NAMES['rss-feed']]);
  } catch (error: unknown) {
    // The preview is a convenience: its own feed fetch at the next start catches up.
    console.warn('The preview did not reload its feeds.', String(error));
  }
  return { fetchedAtMs: now, itemCount: items.length };
}

async function keptOrFetched(network: FeedNetwork, url: string): Promise<KeptRead> {
  const now = network.now();
  const kept = keptReads.get(url);
  if (kept !== undefined && now - kept.fetchedAtMs <= FEED_SERVICE_LIMITS.previewKeptMs) {
    return kept;
  }
  // The read is the feed's only (an address the person saved, never a page to search): no autodiscovery here.
  const fetched = await fetchFeed(network, url, 'link');
  if (!fetched.ok) {
    throw new DescribedError(fetched.error);
  }
  const read: KeptRead = { url: fetched.value.url, feed: fetched.value.feed, fetchedAtMs: now };
  keep(url, read, now);
  return read;
}

function keep(url: string, read: KeptRead, now: number): void {
  for (const [key, value] of keptReads) {
    if (now - value.fetchedAtMs > FEED_SERVICE_LIMITS.previewKeptMs) {
      keptReads.delete(key);
    }
  }
  remember(keptReads, url, read, FEED_SERVICE_LIMITS.previewsKeptMax);
}

function remember<V>(map: Map<string, V>, key: string, value: V, sizeMax: number): void {
  map.delete(key);
  map.set(key, value);
  for (const oldest of map.keys()) {
    if (map.size <= sizeMax) {
      break;
    }
    map.delete(oldest);
  }
  assert(map.size <= sizeMax, 'A kept map stays within its bound');
}

// The table's rows, replaced whole: written beside and renamed over, so a reader never sees half a file.
function writeRows(projectPath: string, file: string, rows: FeedRows): void {
  const absolute = path.resolve(projectPath, file);
  assert(absolute.startsWith(`${path.resolve(projectPath)}${path.sep}`), 'Feed rows are written inside the project');
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  const temporary = `${absolute}.${String(process.pid)}.tmp`;
  fs.writeFileSync(temporary, snapshotText(rows));
  fs.renameSync(temporary, absolute);
}

// A snapshot in Review changes shows its first lines and an ellipsis: it is the feed's posts as data, written whole
// (the revision covers every byte), but a review of thousands of lines would hide the code the person should read.
function withShortSnapshots(plan: SourcePlan): SourcePlan {
  if (plan.kind !== 'plan') {
    return plan;
  }
  const linesMax = FEED_SERVICE_LIMITS.snapshotReviewLinesMax;
  const files = plan.files.map((file) => {
    const lines = file.text.split('\n');
    if (!file.path.endsWith('.snapshot.json') || lines.length <= linesMax) {
      return file;
    }
    const changed = file.changed.filter((range) => range.from <= linesMax).map((range) => ({ from: range.from, to: Math.min(range.to, linesMax + 1) }));
    return { ...file, text: [...lines.slice(0, linesMax), '…'].join('\n'), changed };
  });
  return { ...plan, files };
}

function refusal(reason: PlanRefusal, subject: string | undefined): SourcePlan {
  return { kind: 'refused', reason, subject };
}

function stepProblem(problem: StepProblem) {
  return problem === 'changed' ? described('cmsSources.step.changed') : described('cmsSources.step.failed');
}

/** Exposed for tests: forget kept reads and refresh times between cases. */
export function forgetFeedReads(): void {
  keptReads.clear();
  refreshTimes.clear();
}
