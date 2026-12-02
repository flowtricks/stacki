// The Assets panel's orders and views as values: which sorts and views there are, the order a sort
// puts files in, the order folders take, and where a long name is cut so its end stays readable.
//
// Pure: every function takes values and returns values, so the panel (AssetsPanel.tsx), its footer
// (AssetFooter.tsx) and the tests share one definition of "newest first" and of a name's middle cut.
//
// Newest and Oldest read the file's modified time (`stat.mtimeMs`), never its birth time: every host
// can report a modified time (a copy, a git checkout and Studio's server all set it), while a birth
// time is missing on many Linux file systems and would make the order depend on the machine.
//
// Type and Folder sort the All assets grid, where files from every folder meet: Type groups them by the kinds the
// type filter knows (assetKinds.ts), Folder by the folder they live in. In one folder every file shares its folder,
// so the folder view's menu leaves Folder out (FOLDER_VIEW_SORTS) and reads a remembered Folder sort as A to Z.
import { assert } from '../../../shared/core/assert';
import { assetFileKind, assetKindRank } from './assetKinds';

export const ASSET_SORTS = ['newest', 'oldest', 'nameAscending', 'nameDescending', 'largest', 'smallest', 'type', 'folder'] as const;
export type AssetSort = (typeof ASSET_SORTS)[number];
export const ASSET_SORT_DEFAULT: AssetSort = 'newest';

/** The sorts the folder view offers: Folder would order files that all share one. */
export const FOLDER_VIEW_SORTS: readonly AssetSort[] = ASSET_SORTS.filter((sort) => sort !== 'folder');

/** The sort a view applies: the folder view reads Folder as A to Z, since its files share one folder. */
export function effectiveSort(sort: AssetSort, scope: 'folders' | 'all'): AssetSort {
  return scope === 'folders' && sort === 'folder' ? 'nameAscending' : sort;
}

export const ASSET_VIEWS = ['grid', 'list', 'compact'] as const;
export type AssetView = (typeof ASSET_VIEWS)[number];
export const ASSET_VIEW_DEFAULT: AssetView = 'grid';

/** What a sort reads of a file. */
export interface SortableAsset {
  readonly rel: string;
  readonly name: string;
  readonly size: number;
  readonly modifiedMs?: number;
}

export function isAssetSort(input: unknown): input is AssetSort {
  return ASSET_SORTS.some((sort) => sort === input);
}

export function isAssetView(input: unknown): input is AssetView {
  return ASSET_VIEWS.some((view) => view === input);
}

// Natural and case-blind: `img2` before `img10`, `Hero` beside `hero`. A collator is costly to make
// and cheap to call, so the default one is made once.
const NAME_COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * The files in the sort's order, as a new list. Ties fall to the name (A to Z) and then to the path,
 * which is unique, so the order is total and the same on every run. A file with no modified time
 * goes after every file with one, in either time order: an unknown time is neither new nor old.
 */
export function sortAssets<Asset extends SortableAsset>(files: readonly Asset[], sort: AssetSort, collator: Intl.Collator = NAME_COLLATOR): readonly Asset[] {
  const sorted = [...files].sort((left, right) => compareAssets(left, right, sort, collator));
  assert(sorted.length === files.length, 'Sorting keeps every file');
  const [first, second] = sorted;
  if (first !== undefined && second !== undefined) {
    assert(compareAssets(first, second, sort, collator) <= 0, 'The first two files are in order');
  }
  return sorted;
}

/** Folders always come first, A to Z, whatever the files' sort: they are where to go, not what to pick. */
export function sortFolders<Folder extends { readonly rel: string; readonly name: string }>(
  folders: readonly Folder[],
  collator: Intl.Collator = NAME_COLLATOR,
): readonly Folder[] {
  const sorted = [...folders].sort((left, right) => collator.compare(left.name, right.name) || ordinal(left.rel, right.rel));
  assert(sorted.length === folders.length, 'Sorting keeps every folder');
  return sorted;
}

function compareAssets(left: SortableAsset, right: SortableAsset, sort: AssetSort, collator: Intl.Collator): number {
  switch (sort) {
    case 'newest':
      return compareTimes(left, right, -1) || byName(left, right, collator);
    case 'oldest':
      return compareTimes(left, right, 1) || byName(left, right, collator);
    case 'nameAscending':
      return byName(left, right, collator);
    case 'nameDescending':
      return byName(right, left, collator);
    case 'largest':
      return right.size - left.size || byName(left, right, collator);
    case 'smallest':
      return left.size - right.size || byName(left, right, collator);
    case 'type':
      return byKind(left, right) || byName(left, right, collator);
    case 'folder':
      return collator.compare(folderOf(left.rel), folderOf(right.rel)) || byName(left, right, collator);
    default: {
      const exhaustive: never = sort;
      return exhaustive;
    }
  }
}

// A known time before an unknown one in both directions; two unknown times are a tie.
function compareTimes(left: SortableAsset, right: SortableAsset, direction: 1 | -1): number {
  if (left.modifiedMs === undefined) {
    return right.modifiedMs === undefined ? 0 : 1;
  }
  if (right.modifiedMs === undefined) {
    return -1;
  }
  return direction * (left.modifiedMs - right.modifiedMs);
}

// The Type sort's groups, then the extension inside a group (all PNGs together, then the JPEGs).
function byKind(left: SortableAsset, right: SortableAsset): number {
  const rank = assetKindRank(assetFileKind(left.name)) - assetKindRank(assetFileKind(right.name));
  return rank || ordinal(extensionOf(left.name), extensionOf(right.name));
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function folderOf(rel: string): string {
  const slash = rel.lastIndexOf('/');
  return slash < 0 ? '' : rel.slice(0, slash);
}

function byName(left: SortableAsset, right: SortableAsset, collator: Intl.Collator): number {
  return collator.compare(left.name, right.name) || ordinal(left.rel, right.rel);
}

// The last word on a tie: code-unit order, which never calls two different paths equal.
function ordinal(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  return left === right ? 0 : 1;
}

/** A name cut for a middle ellipsis: the head shrinks with an ellipsis, the tail always shows. */
export interface NameParts {
  readonly head: string;
  readonly tail: string;
}

/**
 * Splits a name so its last `tailChars` characters (at most half of it) stay whole: `placeholder.svg`
 * cut short reads `plac…r.svg`, keeping the extension and the end of the name. Counts code points,
 * so an emoji or an accented letter is never split in two.
 */
export function middleParts(name: string, tailChars: number): NameParts {
  assert(Number.isSafeInteger(tailChars), 'The tail is a whole number of characters');
  assert(tailChars > 0, 'The tail keeps at least one character');
  const characters = Array.from(name);
  const tailCount = Math.min(tailChars, Math.floor(characters.length / 2));
  const head = characters.slice(0, characters.length - tailCount).join('');
  const tail = characters.slice(characters.length - tailCount).join('');
  assert(head + tail === name, 'The parts put back together are the name');
  return { head, tail };
}
