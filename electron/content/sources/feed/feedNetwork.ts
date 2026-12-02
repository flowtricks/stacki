// Desktop's network for feed sources: the production safeFetch (public https only, docs/safe-fetch.md), and the one
// call that asks the project's running dev server to load its feed collections again after a Refresh. Only Desktop's
// main process builds this; Studio's server passes none, so it never fetches a feed (plan: Studio shows the snapshot).
import { assert } from '../../../../shared/core/assert';
import { safeFetch } from '../../../lib/safeFetch/safeFetch';
import { FEED_FETCH_LIMITS } from './feedFetch';
import type { FeedNetwork } from './feedSourceService';

export const FEED_NETWORK_LIMITS = {
  /** The dev server's content sync for one loader: a refetch of the feed, bounded by the loader's own 15 s. */
  devRefreshTimeoutMs: 20_000,
} as const satisfies Record<string, number>;

/** The feed network for a project, with the address of its dev server when one runs for it. */
export function desktopFeedNetwork(devUrlOf: () => string | undefined): FeedNetwork {
  return {
    fetcher: safeFetch,
    timeoutMs: FEED_FETCH_LIMITS.timeoutMs,
    refreshDev: async (loaders) => {
      const devUrl = devUrlOf();
      if (devUrl === undefined) {
        return;
      }
      assert(/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(devUrl.replace(/\/$/, '')), 'The dev server is this computer');
      // The dev server is Stacki's own preview on this computer, not a link someone pasted: no safeFetch here.
      const reply = await fetch(`${devUrl.replace(/\/$/, '')}/__avb/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ loaders }),
        signal: AbortSignal.timeout(FEED_NETWORK_LIMITS.devRefreshTimeoutMs),
      });
      if (!reply.ok && reply.status !== 404) {
        throw new Error(`The preview answered ${String(reply.status)} to a content refresh.`);
      }
    },
    now: () => Date.now(),
  };
}
