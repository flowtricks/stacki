// Refresh for a REST API source (the registry's refresh hook, sourceRefresh.ts): main fetches through safeFetch with
// the key from `.env`, updates the cache and the snapshot, and asks the running dev server to load the source again.
// Studio has no channel for it, so there the answer says it works in Stacki Desktop.
import { assert } from '../../../../../shared/core/assert';
import { described } from '../../../../../shared/properties/i18n/messageRef';
import type { RefreshOutcome, RefreshTarget } from '../sourceRefresh';
import { refreshRestSource, restSourcesAvailable } from './restBridge';

export async function refreshRest(target: RefreshTarget): Promise<RefreshOutcome> {
  assert(target.kind === 'rest-api', 'refreshRest: only a REST source refreshes here');
  if (!restSourcesAvailable()) {
    return { kind: 'failed', problem: 'not-ready', reason: described('cmsRest.refresh.desktopOnly') };
  }
  const result = await refreshRestSource(target.projectPath, target.collection);
  if (!result.ok) {
    return { kind: 'failed', problem: 'unreachable', reason: result };
  }
  assert(Number.isSafeInteger(result.value.fetchedAtMs), 'refreshRest: a refresh says when it fetched');
  return { kind: 'refreshed', fetchedAtMs: result.value.fetchedAtMs };
}
