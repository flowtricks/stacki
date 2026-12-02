// The registry's refresh hook: what Refresh does for each source kind. Local kinds keep their rows in the project's
// files, so there is nothing to fetch. The three web kinds (sheet link, API, feed) refresh the same way: only where
// this window can fetch (Desktop; Studio answers that it works in Stacki Desktop), through the kind's own call, and
// the host's answer becomes one outcome shape whatever the kind. The host limits each source to one fetch per 30 s
// (electron/content/sources/webRefresh.ts) and says so in the failure's reason.
import { assert } from '../../../../shared/core/assert';
import type { RemoteResult } from '../../../../shared/properties/cmsRemote';
import type { WebSourceInfo } from '../../../../shared/properties/cmsSources/collectionSource';
import type { CmsSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import { described, type Described } from '../../../../shared/properties/i18n/messageRef';
import { canFetchWebSources } from '../../../ipc/editorEnvironment';
import { refreshFeedSource } from '../../../ipc/feedSource';
import { refreshSheet } from '../../../ipc/sheetSource';
import { refreshRestSource } from './rest/restBridge';

export interface RefreshTarget {
  readonly projectPath: string;
  readonly collection: string;
  readonly kind: CmsSourceKind;
  /** A web source's address, last fetch and staleness, when the listing knows them: Refresh starts from them. */
  readonly web?: WebSourceInfo | undefined;
}

export type RefreshOutcome =
  | { readonly kind: 'nothing-to-refresh' }
  | { readonly kind: 'refreshed'; readonly fetchedAtMs: number }
  /** `reason`: the source's own words for the failure (a refused key, a feed that answered 503), said in the toast. */
  | { readonly kind: 'failed'; readonly problem: 'unreachable' | 'not-ready'; readonly reason?: Described | undefined };

/** A refresh of one source. Replaceable in tests, the way later stages plug in their drivers. */
export type SourceRefresher = (target: RefreshTarget) => Promise<RefreshOutcome>;

type WebRefresh = (projectPath: string, collection: string) => Promise<RemoteResult<{ readonly fetchedAtMs: number }>>;

export const refreshSource: SourceRefresher = (target) => {
  assert(target.collection.length > 0, 'A refresh names its collection');
  assert(target.projectPath.length > 0, 'A refresh names its project');
  switch (target.kind) {
    case 'content-collection':
    case 'data-file':
    case 'csv-file':
    case 'code-loader':
    case 'connected-cms':
      return Promise.resolve({ kind: 'nothing-to-refresh' });
    case 'sheet-link':
      return refreshWeb(target, refreshSheet);
    case 'rest-api':
      return refreshWeb(target, refreshRestSource);
    case 'rss-feed':
      return refreshWeb(target, refreshFeedSource);
    default: {
      const exhaustive: never = target.kind;
      return exhaustive;
    }
  }
};

async function refreshWeb(target: RefreshTarget, refresh: WebRefresh): Promise<RefreshOutcome> {
  if (!canFetchWebSources) {
    return { kind: 'failed', problem: 'not-ready', reason: described('cmsSources.web.desktopOnly') };
  }
  const result = await refresh(target.projectPath, target.collection);
  if (!result.ok) {
    return { kind: 'failed', problem: 'unreachable', reason: result };
  }
  assert(Number.isSafeInteger(result.value.fetchedAtMs), 'A refresh says when it fetched');
  return { kind: 'refreshed', fetchedAtMs: result.value.fetchedAtMs };
}
