// What crosses between the CMS panel and the host (Desktop main, Studio's server) for an RSS or Atom feed source: the
// Add source step's preview of a pasted link (a feed, or a web page whose feeds are offered), adding the source,
// replacing its link, and Refresh. Every shape travels inside the content collections' existing calls
// (`content:remoteRead` and `content:remoteEdit`, astroContent.ts, as `{ operation: 'feed', request }`), so no new
// channel is needed. Each request is parsed by the host before anything is fetched or read; each answer by the panel
// before anything is drawn (docs/contracts.md, "CMS sources").
import { assert } from '../../core/assert';
import { record, text } from '../../core/boundary';
import { FEED_ID_SOURCES, type FeedFormat, type FeedIdSource } from '../dataSources/feed/feedRead';
import { SOURCE_CONFIG_LIMITS } from './sourceConfig';

export const FEED_SOURCE_LIMITS = {
  /** Posts the Add source preview shows; the feed's own bound (1,000) holds for the rest. */
  previewItemsMax: 10,
  previewTextCharsMax: 300,
  /** Feeds offered from one web page's `<link rel="alternate">` tags. */
  discoveredFeedsMax: 8,
  titleCharsMax: 300,
  urlCharsMax: SOURCE_CONFIG_LIMITS.urlCharsMax,
  itemsMax: SOURCE_CONFIG_LIMITS.feedItemsMax,
  itemsDefault: SOURCE_CONFIG_LIMITS.feedItemsDefault,
  /** A source is fetched again by Refresh at most this often (plan: refreshIntervalMsMin). */
  refreshIntervalMsMin: 30_000,
} as const satisfies Record<string, number>;

/** Whether a feed's posts are also saved as a committed snapshot file the build falls back to. */
export type FeedSnapshotChoice = 'committed' | 'none';

/** Everything the feed step decided. The host fetches the feed again; nothing here is trusted as its content. */
export interface FeedSourceSpec {
  readonly collection: string;
  /** The feed's https address, after the redirects the preview followed. */
  readonly url: string;
  readonly itemsMax: number;
  readonly idFrom: FeedIdSource;
  readonly snapshot: FeedSnapshotChoice;
}

/** One post as the preview shows it: clipped text, never the post's HTML. */
export interface FeedPreviewItem {
  readonly id: string;
  readonly title: string;
  readonly published: string | undefined;
  readonly summary: string | undefined;
  readonly image: string | undefined;
}

export interface DiscoveredFeed {
  readonly url: string;
  readonly title: string | undefined;
  readonly format: 'rss' | 'atom';
}

export type FeedPreview =
  | {
      readonly kind: 'feed';
      /** Where the feed was read, after redirects: what the source is saved with. */
      readonly url: string;
      readonly title: string;
      readonly format: FeedFormat;
      readonly itemCount: number;
      /** The address source that gives every post its own page address without falling back. */
      readonly idSuggestion: FeedIdSource;
      readonly idFrom: FeedIdSource;
      readonly items: readonly FeedPreviewItem[];
    }
  /** The link opened a web page that names its feeds: the person picks one. */
  | { readonly kind: 'choices'; readonly feeds: readonly DiscoveredFeed[] };

/** What the feed step reads: a pasted link, as a feed or a web page that names its feeds. */
export interface FeedPreviewRequest {
  readonly url: string;
  /** The address source to show; undefined shows the suggested one. */
  readonly idFrom: FeedIdSource | undefined;
}

export type FeedReadRequest = { readonly kind: 'preview'; readonly preview: FeedPreviewRequest };

/** What the feed source changes. `add` and `replace` write exactly what their reviewed plan (`revision`) said. */
export type FeedEditRequest =
  | { readonly kind: 'add'; readonly spec: FeedSourceSpec; readonly revision: string }
  | { readonly kind: 'replace'; readonly collection: string; readonly url: string; readonly revision: string }
  | { readonly kind: 'refresh'; readonly collection: string };

/** A refresh that went through: when, and how many posts the table now has. */
export interface FeedRefreshAnswer {
  readonly fetchedAtMs: number;
  readonly itemCount: number;
}

// --- requests, parsed by the host ------------------------------------------------------------

export function parseFeedReadRequest(input: unknown): FeedReadRequest {
  const value = record(input);
  if (value['kind'] !== 'preview') {
    throw new Error('Unknown feed read.');
  }
  const preview = record(value['preview']);
  const idFrom = preview['idFrom'];
  return { kind: 'preview', preview: { url: parseFeedLink(preview['url']), idFrom: idFrom === undefined ? undefined : parseIdSource(idFrom) } };
}

export function parseFeedEditRequest(input: unknown): FeedEditRequest {
  const value = record(input);
  switch (value['kind']) {
    case 'add':
      return { kind: 'add', spec: parseFeedSourceSpec(value['spec']), revision: parseRevisionText(value['revision']) };
    case 'replace':
      return {
        kind: 'replace',
        collection: parseCollection(value['collection']),
        url: parseHttpsFeedLink(value['url']),
        revision: parseRevisionText(value['revision']),
      };
    case 'refresh':
      return { kind: 'refresh', collection: parseCollection(value['collection']) };
    default:
      throw new Error('Unknown feed change.');
  }
}

export function parseFeedSourceSpec(input: unknown): FeedSourceSpec {
  const value = record(input);
  const itemsMax = value['itemsMax'];
  if (typeof itemsMax !== 'number' || !Number.isSafeInteger(itemsMax) || itemsMax < 1 || itemsMax > FEED_SOURCE_LIMITS.itemsMax) {
    throw new Error('Keep 1 to 200 posts.');
  }
  const snapshot = value['snapshot'];
  if (snapshot !== 'committed' && snapshot !== 'none') {
    throw new Error('Unknown snapshot choice.');
  }
  return {
    collection: parseCollection(value['collection']),
    url: parseHttpsFeedLink(value['url']),
    itemsMax,
    idFrom: parseIdSource(value['idFrom']),
    snapshot,
  };
}

/**
 * A link as typed into the feed step: any text up to the bound; the host's safeFetch decides whether it may be
 * fetched (https, public), so its refusals speak in one voice. A missing scheme reads as https.
 */
export function parseFeedLink(input: unknown): string {
  const typed = text(input).trim();
  if (typed.length === 0 || typed.length > FEED_SOURCE_LIMITS.urlCharsMax) {
    throw new Error('Paste a feed or website address.');
  }
  return /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`;
}

/** A feed address a source is saved with: https, no user name or password. */
export function parseHttpsFeedLink(input: unknown): string {
  const link = parseFeedLink(input);
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new Error('Invalid feed address.');
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    throw new Error('A feed address starts with https:// and has no user name or password.');
  }
  return link;
}

// --- answers, parsed by the panel ------------------------------------------------------------

export function parseFeedPreview(input: unknown): FeedPreview {
  const value = record(input);
  if (value['kind'] === 'choices') {
    const feeds = boundedList(value['feeds'], FEED_SOURCE_LIMITS.discoveredFeedsMax).map((each): DiscoveredFeed => {
      const feed = record(each);
      const format = feed['format'];
      if (format !== 'rss' && format !== 'atom') {
        throw new Error('Unknown feed format.');
      }
      return { url: parseHttpsFeedLink(feed['url']), title: optionalText(feed['title'], FEED_SOURCE_LIMITS.titleCharsMax), format };
    });
    if (feeds.length === 0) {
      throw new Error('A page with feeds names at least one.');
    }
    return { kind: 'choices', feeds };
  }
  if (value['kind'] !== 'feed') {
    throw new Error('Expected a feed preview.');
  }
  const format = value['format'];
  if (format !== 'rss' && format !== 'rdf' && format !== 'atom') {
    throw new Error('Unknown feed format.');
  }
  const items = boundedList(value['items'], FEED_SOURCE_LIMITS.previewItemsMax).map(parsePreviewItem);
  const itemCount = value['itemCount'];
  if (typeof itemCount !== 'number' || !Number.isSafeInteger(itemCount) || itemCount < items.length) {
    throw new Error('Invalid post count.');
  }
  return {
    kind: 'feed',
    url: parseHttpsFeedLink(value['url']),
    title: boundedText(value['title'], FEED_SOURCE_LIMITS.titleCharsMax),
    format,
    itemCount,
    idSuggestion: parseIdSource(value['idSuggestion']),
    idFrom: parseIdSource(value['idFrom']),
    items,
  };
}

export function parseFeedRefreshAnswer(input: unknown): FeedRefreshAnswer {
  const value = record(input);
  const fetchedAtMs = value['fetchedAtMs'];
  const itemCount = value['itemCount'];
  if (typeof fetchedAtMs !== 'number' || !Number.isSafeInteger(fetchedAtMs) || fetchedAtMs <= 0) {
    throw new Error('Expected when the feed was fetched.');
  }
  if (typeof itemCount !== 'number' || !Number.isSafeInteger(itemCount) || itemCount < 0 || itemCount > FEED_SOURCE_LIMITS.itemsMax) {
    throw new Error('Invalid post count.');
  }
  return { fetchedAtMs, itemCount };
}

// --- pieces ----------------------------------------------------------------------------------

function parsePreviewItem(input: unknown): FeedPreviewItem {
  const value = record(input);
  const id = text(value['id']);
  if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(id)) {
    throw new Error('Invalid page address.');
  }
  const image = value['image'];
  return {
    id,
    title: boundedText(value['title'], FEED_SOURCE_LIMITS.titleCharsMax),
    published: optionalText(value['published'], 100),
    summary: optionalText(value['summary'], FEED_SOURCE_LIMITS.previewTextCharsMax),
    image: image === undefined ? undefined : parseHttpLink(image),
  };
}

function parseHttpLink(input: unknown): string {
  const link = boundedText(input, FEED_SOURCE_LIMITS.urlCharsMax);
  if (!/^https?:\/\//i.test(link)) {
    throw new Error('A post image is an http or https link.');
  }
  return link;
}

function parseIdSource(input: unknown): FeedIdSource {
  const source = FEED_ID_SOURCES.find((each) => each === input);
  if (source === undefined) {
    throw new Error('Unknown page address source.');
  }
  return source;
}

function parseCollection(input: unknown): string {
  const name = text(input);
  if (!/^[A-Za-z_][\w.-]{0,127}$/.test(name)) {
    throw new Error('Invalid collection name.');
  }
  return name;
}

function parseRevisionText(input: unknown): string {
  const revision = text(input);
  if (!/^[0-9a-f]{16,128}$/.test(revision)) {
    throw new Error('Invalid revision.');
  }
  return revision;
}

function boundedList(input: unknown, max: number): readonly unknown[] {
  if (!Array.isArray(input)) {
    throw new Error('Expected a list.');
  }
  if (input.length > max) {
    throw new Error('List exceeds its limit.');
  }
  const items: readonly unknown[] = input;
  assert(items.length <= max, 'A parsed list keeps its bound');
  return items;
}

function boundedText(input: unknown, max: number): string {
  const value = text(input);
  if (value.length > max) {
    throw new Error('Text exceeds its limit.');
  }
  return value;
}

function optionalText(input: unknown, max: number): string | undefined {
  return input === undefined ? undefined : boundedText(input, max);
}
