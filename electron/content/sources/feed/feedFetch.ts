// Fetching a feed for Stacki's own use (the Add source preview, Refresh), always through safeFetch: https only,
// public addresses only, every redirect checked, 5 MB, 15 seconds (docs/safe-fetch.md). A link that opens a web page
// is read once more as HTML, only to find the feeds it names (autodiscovery, one hop); its HTML is never kept.
//
// Nothing here logs a link: safeFetch logs host names and problem codes, and every problem comes back as a sentence
// from the catalog that never names the link.
import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import { FEED_LIMITS, type FeedProblem } from '../../../../shared/properties/dataSources/feed/feedLimits';
import { discoverFeeds, FEED_DISCOVERY_LIMITS, type FoundFeed } from '../../../../shared/properties/dataSources/feed/feedDiscovery';
import { readFeed, type FeedIdSource, type ParsedFeed } from '../../../../shared/properties/dataSources/feed/feedRead';
import { describeFetchProblem } from '../../../../shared/properties/safeFetch/fetchProblem';
import { described, type Described } from '../../../../shared/properties/i18n/messageRef';
import type { SafeFetch } from '../../../lib/safeFetch/safeFetch';
import { SAFE_FETCH_LIMITS } from '../../../lib/safeFetch/safeFetchLimits';

export const FEED_FETCH_LIMITS = {
  /** The feed itself: the reader's own bound, below safeFetch's 8 MB. */
  feedBytesMax: FEED_LIMITS.bytesMax,
  /** A web page, read only for its <link> tags: the head of any real page. */
  pageBytesMax: FEED_DISCOVERY_LIMITS.pageCharsMax,
  timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs,
} as const satisfies Record<string, number>;

/** The fetch a feed is read through, and its deadline (safeFetch's 15 s in the app; shorter in tests). */
export interface FeedFetchNetwork {
  readonly fetcher: SafeFetch;
  readonly timeoutMs: number;
}

export type FetchedFeed =
  { readonly kind: 'feed'; readonly url: string; readonly feed: ParsedFeed } | { readonly kind: 'page'; readonly feeds: readonly FoundFeed[] };

/** A feed by its link, or the feeds a web page at that link names. Every refusal is one plain sentence. */
export async function fetchFeedOrPage(network: FeedFetchNetwork, url: string, idFrom: FeedIdSource): Promise<Result<FetchedFeed, Described>> {
  const { fetcher, timeoutMs } = network;
  assert(timeoutMs <= FEED_FETCH_LIMITS.timeoutMs, "A feed fetch keeps safeFetch's deadline or a shorter one");
  const reply = await fetcher({
    url,
    expect: 'feed',
    redirects: 'follow',
    statuses: 'success',
    body: { mode: 'whole', bytesMax: FEED_FETCH_LIMITS.feedBytesMax },
    secretHeaders: [],
    reach: 'public',
    timeoutMs,
  });
  if (reply.ok) {
    const read = readFeed(reply.value.body, { base: reply.value.url, idFrom });
    return read.ok ? ok({ kind: 'feed', url: reply.value.url, feed: read.value }) : err(feedProblemText(read.error));
  }
  if (reply.error.code !== 'bad-content-type' || reply.error.received !== 'web-page') {
    return err(describeFetchProblem(reply.error));
  }
  const page = await fetcher({
    url,
    expect: 'html',
    redirects: 'follow',
    statuses: 'success',
    body: { mode: 'prefix', bytesMax: FEED_FETCH_LIMITS.pageBytesMax },
    secretHeaders: [],
    reach: 'public',
    timeoutMs,
  });
  if (!page.ok) {
    return err(describeFetchProblem(page.error));
  }
  const html = new TextDecoder('utf-8', { fatal: false }).decode(page.value.body);
  const feeds = discoverFeeds(html, page.value.url);
  assert(feeds.length <= FEED_DISCOVERY_LIMITS.feedsMax, 'A page offers a bounded list of feeds');
  return feeds.length === 0 ? err(described('cmsFeed.pageWithoutFeed')) : ok({ kind: 'page', feeds });
}

/** A feed by its saved link, for Refresh: no autodiscovery, a web page is a refusal. */
export async function fetchFeed(
  network: FeedFetchNetwork,
  url: string,
  idFrom: FeedIdSource,
): Promise<Result<{ readonly url: string; readonly feed: ParsedFeed }, Described>> {
  const fetched = await fetchFeedOrPage(network, url, idFrom);
  if (!fetched.ok) {
    return fetched;
  }
  if (fetched.value.kind === 'page') {
    return err(describeFetchProblem({ code: 'bad-content-type', received: 'web-page' }));
  }
  return ok({ url: fetched.value.url, feed: fetched.value.feed });
}

/** A reader problem in the person's words, with its line and column when it has a place. */
export function feedProblemText(problem: FeedProblem): Described {
  const place = { line: problem.at?.line ?? 0, column: problem.at?.column ?? 0 };
  switch (problem.code) {
    case 'too-large':
      return described('cmsFeed.problem.tooLarge');
    case 'not-utf8':
      return described('cmsFeed.problem.notUtf8');
    case 'other-encoding':
      return described('cmsFeed.problem.otherEncoding');
    case 'bad-character':
      return described('cmsFeed.problem.badCharacter', place);
    case 'doctype-subset':
    case 'entity-declaration':
      return described('cmsFeed.problem.declarations');
    case 'too-deep':
    case 'too-many-nodes':
    case 'too-many-attributes':
    case 'attribute-too-long':
    case 'name-too-long':
    case 'text-too-long':
      return described('cmsFeed.problem.tooBig', place);
    case 'malformed':
      return described('cmsFeed.problem.malformed', place);
    case 'not-a-feed':
      return described('cmsFeed.problem.notFeed');
    case 'too-many-items':
      return described('cmsFeed.problem.tooManyItems');
    default: {
      const exhaustive: never = problem.code;
      return exhaustive;
    }
  }
}
