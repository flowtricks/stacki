// "Where it's used" in a package's details window, as tabs: Components, Pages, Layouts, Config, Scripts and Other, each
// with its count, in that order, only the ones with files (owner, 2026-12-02: the inline list of 40 files with
// "Show 34 more" was a wall). A component under `src/layouts/` is a layout; package.json and the config files are
// Config; code files (`.ts`, `.js`) are Scripts; styles, content and anything else are Other. Each file keeps its short
// name (fileNames.ts) and its places, so a row opens at the first place and the code window steps through the rest.
// A filter narrows every tab at once by path. Pure and bounded by the host's own list.
import { assert } from '../../../shared/core/assert';
import type { UseFile, UseSpot } from '../../../shared/properties/packages/packagesContract';
import { shortNames, type FileKind, type ShortName } from './fileNames';

export const USED_IN_TABS = ['components', 'pages', 'layouts', 'config', 'scripts', 'other'] as const;
export type UsedInTab = (typeof USED_IN_TABS)[number];

export interface UsedInFile extends ShortName {
  readonly spots: readonly UseSpot[];
}

export interface UsedInGroup {
  readonly tab: UsedInTab;
  /** Every file of the tab, whatever the filter: what its label counts. */
  readonly count: number;
  /** The files the filter keeps, in the host's order. */
  readonly files: readonly UsedInFile[];
}

/** The tab a file is listed under. */
export function usedInTabOf(file: Pick<ShortName, 'path' | 'kind'>): UsedInTab {
  return tabOfKind(file.kind, file.path);
}

function tabOfKind(kind: FileKind, path: string): UsedInTab {
  switch (kind) {
    case 'component':
      return /(?:^|\/)layouts\//.test(path) ? 'layouts' : 'components';
    case 'page':
      return 'pages';
    case 'config':
      return 'config';
    case 'code':
      return 'scripts';
    case 'style':
    case 'content':
      return 'other';
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** The tabs with files, in USED_IN_TABS order; `query` keeps the files whose path holds it (any case). */
export function usedInGroups(files: readonly UseFile[], query: string): readonly UsedInGroup[] {
  const names = shortNames(files.map((file) => file.path));
  const spotsByPath = new Map(files.map((file) => [normalizedPath(file.path), file.spots]));
  const needle = query.trim().toLowerCase();
  const groups = USED_IN_TABS.map((tab): UsedInGroup => {
    const all = names.filter((name) => usedInTabOf(name) === tab).map((name): UsedInFile => ({ ...name, spots: spotsByPath.get(name.path) ?? [] }));
    return { tab, count: all.length, files: needle.length === 0 ? all : all.filter((file) => file.path.toLowerCase().includes(needle)) };
  }).filter((group) => group.count > 0);
  assert(groups.reduce((sum, group) => sum + group.count, 0) === names.length, 'usedInGroups: every file is in exactly one tab');
  return groups;
}

/** The tab to show: the one asked for while it still has files, else the first with any. */
export function shownTab(groups: readonly UsedInGroup[], asked: UsedInTab | undefined): UsedInTab | undefined {
  if (asked !== undefined && groups.some((group) => group.tab === asked)) {
    return asked;
  }
  return groups[0]?.tab;
}

/** fileNames.ts drops a leading `./` and turns `\` into `/`; the places are looked up by the same spelling. */
function normalizedPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
}
