// The feed step's state, kept pure: the link as typed, what looking it up found (nothing yet, in flight, a feed, or a
// web page's feeds), and the person's choices. The step component owns the effects; everything it draws and the spec
// it hands the dialog come from here.
import { assert } from '../../../../../shared/core/assert';
import { parseAstroCollectionName } from '../../../../../shared/properties/astroContent';
import type { DiscoveredFeed, FeedPreview, FeedSnapshotChoice, FeedSourceSpec } from '../../../../../shared/properties/cmsSources/feedSourceContract';
import { FEED_SOURCE_LIMITS } from '../../../../../shared/properties/cmsSources/feedSourceContract';
import type { FeedIdSource } from '../../../../../shared/properties/dataSources/feed/feedRead';

export type FeedLookup =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading'; readonly url: string }
  | { readonly kind: 'feed'; readonly preview: Extract<FeedPreview, { kind: 'feed' }> }
  | { readonly kind: 'choices'; readonly feeds: readonly DiscoveredFeed[]; readonly chosen: string | undefined };

export interface FeedStepState {
  readonly address: string;
  readonly lookup: FeedLookup;
  /** The page address source the person chose; undefined keeps the suggestion. */
  readonly idFrom: FeedIdSource | undefined;
  readonly itemsMax: number;
  readonly snapshot: FeedSnapshotChoice;
  /** The collection name; undefined while it follows the feed's title. */
  readonly name: string | undefined;
}

export const FEED_STEP_START: FeedStepState = {
  address: '',
  lookup: { kind: 'none' },
  idFrom: undefined,
  itemsMax: FEED_SOURCE_LIMITS.itemsDefault,
  snapshot: 'committed',
  name: undefined,
};

/** The post counts offered; the default first among them is the plan's 50. */
export const ITEMS_CHOICES = [10, 25, 50, 100, 200, 500, 1000] as const;

/** The collection name shown: the person's, else one made from the feed's title, else `feed`. */
export function nameShown(state: FeedStepState): string {
  if (state.name !== undefined) {
    return state.name;
  }
  return state.lookup.kind === 'feed' ? (collectionNameOf(state.lookup.preview.title) ?? 'feed') : '';
}

/** A typed name as Astro names a collection, or undefined when it cannot be one. */
export function collectionNameOf(label: string): string | undefined {
  try {
    return parseAstroCollectionName(label);
  } catch {
    return undefined;
  }
}

/** What the dialog plans, once a feed was read and the name is usable; undefined until then. */
export function specOf(state: FeedStepState): FeedSourceSpec | undefined {
  if (state.lookup.kind !== 'feed') {
    return undefined;
  }
  const collection = collectionNameOf(nameShown(state));
  if (collection === undefined) {
    return undefined;
  }
  assert(state.itemsMax >= 1, 'A feed keeps at least one post');
  assert(state.itemsMax <= FEED_SOURCE_LIMITS.itemsMax, 'A feed keeps at most the posts a feed can have');
  return { collection, url: state.lookup.preview.url, itemsMax: state.itemsMax, idFrom: state.lookup.preview.idFrom, snapshot: state.snapshot };
}

/** Back from the review: the step opens as the person left it, and reads the feed again. */
export function restoredState(spec: FeedSourceSpec): FeedStepState {
  return { address: spec.url, lookup: { kind: 'none' }, idFrom: spec.idFrom, itemsMax: spec.itemsMax, snapshot: spec.snapshot, name: spec.collection };
}
