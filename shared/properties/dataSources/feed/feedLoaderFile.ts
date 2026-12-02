// The loader file Stacki writes into a site for a feed source: its path, its version and its size bound. The text
// itself is generated from the feed reader's core files (scripts/build/feedLoader.mts), so a site reads a feed with
// the same code Stacki previews it with.
import { assert } from '../../../core/assert';
import { FEED_LOADER_SOURCE } from '../../generated/feedLoaderSource';
import { hasSourceMarker } from '../../cmsSources/loaderRecognition';
import { SOURCE_LOADER_FILES } from '../../cmsSources/sourceKinds';

export const FEED_LOADER_LIMITS = {
  /**
   * The loader text's size. It holds the whole reader (XML, entities, HTML to text, dates, links, the RSS and Atom
   * mappings) plus its comments, about 62 KB today; the bound leaves room to grow and catches an accidental bundle.
   */
  sourceBytesMax: 80 * 1024,
} as const satisfies Record<string, number>;

/** Bumped whenever the text changes in a way an existing project file should receive. */
export const FEED_LOADER_VERSION = 1;

export const FEED_LOADER_PATH = SOURCE_LOADER_FILES['rss-feed'];

export const FEED_LOADER_TEXT: string = FEED_LOADER_SOURCE;

assert(FEED_LOADER_TEXT.length <= FEED_LOADER_LIMITS.sourceBytesMax, 'The feed loader stays within its size bound');
assert(hasSourceMarker(FEED_LOADER_TEXT, 'rss-feed'), 'The feed loader opens with its marker');
