// The registry's refresh hook: what Refresh does for each source kind. Local kinds keep their rows in the project's
// files, so there is nothing to fetch. The web kinds' drivers arrive in later stages (sheet link, API, feed) and
// replace the `not-ready` answer here; until then a Refresh on one says it could not update, and the table keeps
// showing the rows it has.
import { assert } from '../../../../shared/core/assert';
import type { CmsSourceKind } from '../../../../shared/properties/cmsSources/sourceKinds';
import { refreshSheet } from '../../../ipc/sheetSource';

export interface RefreshTarget {
  readonly projectPath: string;
  readonly collection: string;
  readonly kind: CmsSourceKind;
}

export type RefreshOutcome =
  | { readonly kind: 'nothing-to-refresh' }
  | { readonly kind: 'refreshed'; readonly fetchedAtMs: number }
  | { readonly kind: 'failed'; readonly problem: 'unreachable' | 'not-ready' };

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
    case 'sheet-link':
      // A sheet's table draws its own controls (sheet/SheetSourceTools.tsx); this path answers any other caller.
      return refreshSheet(target.projectPath, target.collection).then((result) =>
        result.ok ? { kind: 'refreshed', fetchedAtMs: result.value.fetchedAtMs } : { kind: 'failed', problem: 'unreachable' },
      );
    case 'rest-api':
    case 'rss-feed':
      return Promise.resolve({ kind: 'failed', problem: 'not-ready' });
    default: {
      const exhaustive: never = target.kind;
      return exhaustive;
    }
  }
};
