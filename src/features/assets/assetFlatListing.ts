// The Assets panel's All assets grid as values: every file of the project's asset listing in one flat list,
// whatever folder it is in, and the files a type filter, a search and a sort leave of it.
//
// Pure: the listing (assetPanelBridge.ts) already holds every asset folder's whole tree (public/, src/ and the
// folders .stacki/folders.json names, nested folders included), so the flat list is one pass over it; the panel
// rebuilds it only when the listing changes, which the file watcher drives, so it stays live with no walk of
// its own. Each keystroke then filters the bounded list.
//
// Every file is listed, however many the project holds (AGENTS.md rule 11): the grid draws only what is on screen
// (AssetItems.tsx), and each keystroke is one pass over the list.
//
// Defensive: the main process never lists a dot-folder or node_modules, and the bridge refuses a bad path, but
// the flat list is what a person drags into a page, so it checks again and drops any such file, and any path
// listed twice, rather than trusting the walk it did not see.
import { assert } from '../../../shared/core/assert';
import { BOUNDARY_LIMITS } from '../../../shared/core/boundary';
import type { AssetPanelEntry } from './assetPanelBridge';
import type { AssetFile } from './assetPaths';
import { kindFilterAccepts, type AssetKindFilter } from './assetKinds';
import { foldSearchText, holdsEveryWord, queryWords } from '../../lib/searchText';

export interface FlatAssets {
  /** Every accepted file, in listing order. */
  readonly files: readonly AssetFile[];
  /** `haystacks[index]` is the folded path of `files[index]`, what a search is held against. */
  readonly haystacks: readonly string[];
}

export const EMPTY_FLAT_ASSETS: FlatAssets = { files: [], haystacks: [] };

/**
 * Every file in the listing that `accepts` keeps, once each, from folders the panel lists.
 * Folders are not items: in the flat grid a file's folder is its label, not somewhere to go.
 */
export function buildFlatAssets(entries: readonly AssetPanelEntry[], options: { readonly accepts: (file: AssetFile) => boolean }): FlatAssets {
  const files: AssetFile[] = [];
  const haystacks: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.isDir || !listablePath(entry.rel) || seen.has(entry.rel) || !options.accepts(entry)) {
      continue;
    }
    seen.add(entry.rel);
    files.push(entry);
    haystacks.push(foldSearchText(entry.rel));
  }
  assert(files.length === haystacks.length, 'Every listed file has its search text');
  return { files, haystacks };
}

/** The flat list's files of the filter's kind whose path holds every word of the query; no words keeps them all. */
export function filterFlatAssets(flat: FlatAssets, filter: { readonly kind: AssetKindFilter; readonly query: string }): readonly AssetFile[] {
  assert(flat.files.length === flat.haystacks.length, 'The flat list is whole');
  const words = queryWords(filter.query);
  if (filter.kind === 'all' && words.length === 0) {
    return flat.files;
  }
  const kept: AssetFile[] = [];
  for (let position = 0; position < flat.files.length; position += 1) {
    const file = flat.files[position];
    const haystack = flat.haystacks[position];
    if (file === undefined || haystack === undefined) {
      continue;
    }
    if (!kindFilterAccepts(filter.kind, file.name)) {
      continue;
    }
    if (words.length === 0 || holdsEveryWord(haystack, words)) {
      kept.push(file);
    }
  }
  assert(kept.length <= flat.files.length, 'A filter never finds more files than there are');
  return kept;
}

/**
 * Whether a listed path is one the panel shows: relative, no longer than a path can be, with no empty, `.`/`..`,
 * hidden (dot) or node_modules segment. The walk already skips those; a path that has one is a walk gone wrong.
 */
export function listablePath(rel: string): boolean {
  if (rel.length === 0 || rel.length > BOUNDARY_LIMITS.pathLengthMax || rel.startsWith('/') || rel.includes('\\')) {
    return false;
  }
  const segments = rel.split('/');
  return segments.every((segment) => segment.length > 0 && !segment.startsWith('.') && segment !== 'node_modules');
}
