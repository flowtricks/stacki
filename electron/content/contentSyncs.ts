// Asks the dev server to load its content again, at most once per change.
//
// Why it is asked at all: Astro's glob loader stops at the first entry its schema rejects, and only then would start
// watching the folder, so a collection can stay empty after its entry is fixed. Why at most once: a sync runs every
// loader, the remote ones too, and one change makes the app ask about every collection the picker has shown.
import { assert } from '../../shared/core/assert';

/** What a sync came to: done, refused by a schema (`error` names the entry), or no way to ask this server. */
export type ContentSyncOutcome = { readonly kind: 'synced' } | { readonly kind: 'rejected'; readonly error: string } | { readonly kind: 'unavailable' };

export interface ContentSyncs {
  /** The sync for the change made at `changedAtMs`: the one already asked for, or a new one. */
  readonly forChange: (devUrl: string, changedAtMs: number) => Promise<ContentSyncOutcome>;
}

export function createContentSyncs(sync: (devUrl: string) => Promise<ContentSyncOutcome>): ContentSyncs {
  // Only the newest change's sync is held: an older change is covered by any sync after it.
  let latest: { readonly devUrl: string; readonly changedAtMs: number; readonly outcome: Promise<ContentSyncOutcome> } | undefined = undefined;
  return {
    forChange: (devUrl, changedAtMs) => {
      assert(devUrl.length > 0, 'A sync names its dev server');
      if (latest?.devUrl === devUrl && changedAtMs <= latest.changedAtMs) {
        return latest.outcome;
      }
      const asked = { devUrl, changedAtMs, outcome: sync(devUrl) };
      latest = asked;
      // One that never reached the server is forgotten, so the next question tries again. A rejected one is kept: only
      // another change can fix what the schema refused.
      asked.outcome.catch(() => {
        if (latest === asked) {
          latest = undefined;
        }
      });
      return asked.outcome;
    },
  };
}
