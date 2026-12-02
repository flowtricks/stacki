// The kinds the Assets panel's type filter and its Type sort know a file by, read from its name.
//
// Pure, and separate from the thumbnail's own idea of a kind (AssetItemParts.tsx `assetKind`): the filter
// speaks a designer's words, so an SVG is its own kind (a drawing, not a photo) and a PDF is a document,
// where the thumbnail only cares how to draw the file. The order of ASSET_KINDS is the Type sort's order.
import { assert } from '../../../shared/core/assert';
import { AUDIO_EXT, IMAGE_EXT, VIDEO_EXT } from './assetPaths';

export const ASSET_KINDS = ['image', 'vector', 'video', 'audio', 'font', 'document', 'other'] as const;
export type AssetFileKind = (typeof ASSET_KINDS)[number];

/** What the filter keeps: every kind, or one. */
export const ASSET_KIND_FILTERS = ['all', ...ASSET_KINDS] as const;
export type AssetKindFilter = (typeof ASSET_KIND_FILTERS)[number];
export const ASSET_KIND_FILTER_DEFAULT: AssetKindFilter = 'all';

const VECTOR_EXT = /\.svg$/i;
const FONT_EXT = /\.(woff2?|ttf|otf|eot)$/i;
const DOCUMENT_EXT = /\.(pdf|txt|md|csv|json|xml|ya?ml|toml|docx?|xlsx?|pptx?|rtf)$/i;

/** The kind a file's name says. An SVG is checked before the image extensions, which include it. */
export function assetFileKind(name: string): AssetFileKind {
  if (VECTOR_EXT.test(name)) {
    return 'vector';
  }
  if (IMAGE_EXT.test(name)) {
    return 'image';
  }
  if (VIDEO_EXT.test(name)) {
    return 'video';
  }
  if (AUDIO_EXT.test(name)) {
    return 'audio';
  }
  if (FONT_EXT.test(name)) {
    return 'font';
  }
  return DOCUMENT_EXT.test(name) ? 'document' : 'other';
}

/** The kind's place in the Type sort: images first, other files last. */
export function assetKindRank(kind: AssetFileKind): number {
  const rank = ASSET_KINDS.indexOf(kind);
  assert(rank >= 0, 'Every kind has a place in the Type sort');
  return rank;
}

export function isAssetKindFilter(input: unknown): input is AssetKindFilter {
  return ASSET_KIND_FILTERS.some((filter) => filter === input);
}

/** Whether the filter keeps a file of this name. */
export function kindFilterAccepts(filter: AssetKindFilter, name: string): boolean {
  return filter === 'all' || assetFileKind(name) === filter;
}
