// The registry's refresh hook: what Refresh does for each source kind. Local kinds keep their rows in the project's
// files, so there is nothing to fetch. A feed fetches its posts again on the host (ipc/feedSource.ts); the other web
// kinds' drivers arrive in their stages and replace the `not-ready` answer here; until then a Refresh on one says it
// could not update, and the table keeps showing the rows it has.
import { assert } from '../../../../shared/core/assert';
import type { WebSourceInfo } from '../../../../shared/properties/cmsSources/collectionSource';
import type { CmsSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import type { Described } from '../../../../shared/properties/i18n/messageRef';
import { refreshFeedSource } from '../../../ipc/feedSource';

export interface RefreshTarget {
  readonly projectPath: string;
  readonly collection: string;
  readonly kind: CmsSourceKind;
  /** A web source's address and last fetch, when the listing knows them: Refresh's tooltip starts from it. */
  readonly web?: WebSourceInfo | undefined;
}

export type RefreshOutcome =
  | { readonly kind: 'nothing-to-refresh' }
  | { readonly kind: 'refreshed'; readonly fetchedAtMs: number }
  /** `reason`: the host's own sentence (why a feed could not be fetched), said in the toast when there is one. */
  | { readonly kind: 'failed'; readonly problem: 'unreachable' | 'not-ready'; readonly reason?: Described | undefined };

/** A refresh of one source. Replaceable in tests, the way later stages plug in their drivers. */
export type SourceRefresher = (target: RefreshTarget) => Promise<RefreshOutcome>;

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
    case 'rss-feed':
      return refreshFeedSource(target.projectPath, target.collection).then((result): RefreshOutcome =>
        result.ok ? { kind: 'refreshed', fetchedAtMs: result.value.fetchedAtMs } : { kind: 'failed', problem: 'unreachable', reason: result },
      );
    case 'sheet-link':
    case 'rest-api':
      return Promise.resolve({ kind: 'failed', problem: 'not-ready' });
    default: {
      const exhaustive: never = target.kind;
      return exhaustive;
    }
  }
};
