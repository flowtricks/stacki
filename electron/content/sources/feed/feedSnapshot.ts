// A feed source's rows on disk: the snapshot file (committed, `src/data/<collection>.snapshot.json`) that the
// generated loader falls back to when the feed cannot be reached and nothing is cached, or, when the person turned the
// snapshot off, Stacki's own preview cache (`.stacki/preview/sources/<collection>.json`, the one ignored `.stacki/`
// folder). Both hold the same shape, written here and read back by the table and by the loader (readSnapshot in
// scripts/build/feedLoaderSource.mts): `{ stacki, kind, url, title, fetchedAt, items: [{ id, ...data }] }`.
//
// The file is data from the web: it is parsed field by field with bounds on the way back in, never trusted.
import { assert } from '../../../../shared/core/assert';
import { FEED_LIMITS } from '../../../../shared/properties/dataSources/feed/feedLimits';
import { feedItemData, type FeedItem } from '../../../../shared/properties/dataSources/feed/feedRead';
import type { SourceConfig } from '../../../../shared/properties/cmsSources/sourceConfig';

export const FEED_SNAPSHOT_LIMITS = {
  /** The loader refuses a larger snapshot, so Stacki never writes one: trailing posts are left out until it fits. */
  bytesMax: FEED_LIMITS.bytesMax,
  /** As many posts as the feed reader reads from one feed. */
  itemsMax: FEED_LIMITS.itemsMax,
} as const satisfies Record<string, number>;

export interface FeedRows {
  readonly url: string;
  readonly title: string;
  readonly fetchedAtMs: number;
  readonly items: readonly FeedItem[];
}

type FeedConfig = Extract<SourceConfig, { readonly kind: 'rss-feed' }>;

/** The committed snapshot a new feed source gets: beside the site's other data. */
export function snapshotPathFor(collection: string): string {
  assert(/^[A-Za-z_][\w-]{0,127}$/.test(collection), 'A snapshot is named by its collection');
  return `src/data/${collection}.snapshot.json`;
}

/** Stacki's own copy, when the person keeps no snapshot in the site. */
export function previewCachePathFor(collection: string): string {
  assert(/^[A-Za-z_][\w-]{0,127}$/.test(collection), 'A preview cache is named by its collection');
  return `.stacki/preview/sources/${collection}.json`;
}

/** Where a feed source's rows live for the table: its snapshot, else the preview cache. */
export function rowsFileOf(config: FeedConfig, collection: string): string {
  return config.snapshot ?? previewCachePathFor(collection);
}

/** The rows as the file's text: pretty JSON, a final newline, trailing posts left out past the byte bound. */
export function snapshotText(rows: FeedRows): string {
  assert(Number.isSafeInteger(rows.fetchedAtMs), 'A snapshot says when it was fetched');
  const items = rows.items.slice(0, FEED_SNAPSHOT_LIMITS.itemsMax);
  let kept = items.length;
  // Each attempt keeps at most three quarters of the last (or one fewer): about 20 attempts reach zero.
  for (let attempt = 0; attempt <= FEED_SNAPSHOT_LIMITS.itemsMax; attempt += 1) {
    const text = textOf(rows, items.slice(0, kept));
    if (Buffer.byteLength(text, 'utf8') <= FEED_SNAPSHOT_LIMITS.bytesMax) {
      return text;
    }
    assert(kept > 0, 'An empty snapshot always fits its bound');
    // Large posts: the oldest go first, in steps that grow with the list so the loop stays short.
    kept = Math.min(kept - 1, Math.floor((kept * 3) / 4));
  }
  throw new Error('An empty snapshot always fits its bound.');
}

function textOf(rows: FeedRows, items: readonly FeedItem[]): string {
  const body = {
    stacki: 1,
    kind: 'rss-feed',
    url: rows.url,
    title: rows.title,
    fetchedAt: new Date(rows.fetchedAtMs).toISOString(),
    items: items.map((item) => ({ id: item.id, ...feedItemData(item) })),
  };
  return `${JSON.stringify(body, undefined, 2)}\n`;
}

/** A snapshot file's rows, or undefined when it is not one Stacki wrote (or someone broke it). */
export function parseSnapshot(text: string): FeedRows | undefined {
  if (text.length > FEED_SNAPSHOT_LIMITS.bytesMax) {
    return undefined;
  }
  let parsed: unknown;
  try {
    const value: unknown = JSON.parse(text);
    parsed = value;
  } catch {
    return undefined;
  }
  const value = plainRecord(parsed);
  if (value === undefined || value['stacki'] !== 1 || value['kind'] !== 'rss-feed') {
    return undefined;
  }
  const fetchedAtMs = Date.parse(String(value['fetchedAt']));
  const list = value['items'];
  if (!Number.isFinite(fetchedAtMs) || !Array.isArray(list) || list.length > FEED_SNAPSHOT_LIMITS.itemsMax) {
    return undefined;
  }
  const items: FeedItem[] = [];
  for (const each of list) {
    const item = itemOf(each);
    if (item === undefined) {
      return undefined;
    }
    items.push(item);
  }
  return {
    url: boundedString(value['url'], FEED_LIMITS.urlCharsMax) ?? '',
    title: boundedString(value['title'], FEED_LIMITS.titleCharsMax) ?? '',
    fetchedAtMs,
    items,
  };
}

function itemOf(input: unknown): FeedItem | undefined {
  const value = plainRecord(input);
  const id = value?.['id'];
  if (value === undefined || typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(id)) {
    return undefined;
  }
  const categories = value['categories'] ?? [];
  if (!Array.isArray(categories) || categories.length > FEED_LIMITS.categoriesMax) {
    return undefined;
  }
  const words = (key: string, max: number) => boundedString(value[key], max);
  return {
    id,
    guid: words('guid', FEED_LIMITS.urlCharsMax),
    title: words('title', FEED_LIMITS.titleCharsMax) ?? '',
    link: link(value['link']),
    published: words('published', 100),
    updated: words('updated', 100),
    author: words('author', FEED_LIMITS.authorCharsMax),
    summary: words('summary', FEED_LIMITS.fieldCharsMax),
    content: words('content', FEED_LIMITS.fieldCharsMax),
    categories: categories.flatMap((category) => {
      const text = boundedString(category, FEED_LIMITS.categoryCharsMax);
      return text === undefined ? [] : [text];
    }),
    image: link(value['image']),
    enclosure: link(value['enclosure']),
    enclosureType: words('enclosureType', 100),
  };
}

// A link read back from disk keeps the reader's rule: http or https only.
function link(input: unknown): string | undefined {
  const text = boundedString(input, FEED_LIMITS.urlCharsMax);
  return text !== undefined && /^https?:\/\//i.test(text) ? text : undefined;
}

function boundedString(input: unknown, max: number): string | undefined {
  return typeof input === 'string' && input.length <= max ? input : undefined;
}

function plainRecord(input: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(input));
}
