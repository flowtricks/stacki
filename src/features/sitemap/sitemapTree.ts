// The sitemap's pages as a tree of folders, for choosing a page or a whole folder at once, and the changes
// each choice means: rules for a generated sitemap, addresses for a static one. Pure, so every choice is
// testable without a screen.
import { assert } from '../../../shared/core/assert';
import { ruleCovers, rulePath } from '../../../shared/properties/seo/sitemap/sitemapRules';

export interface PageItem {
  /** The path as rules see it: decoded, with no closing slash except the homepage's. */
  readonly path: string;
  /** The address as the file or the build writes it. */
  readonly url: string;
  readonly listed: 'in' | 'out' | 'unknown';
  readonly kind: 'page' | 'dynamic';
  /** Why it is listed, left out or decided elsewhere, in plain words for its row's tip. */
  readonly why?: string | undefined;
  /** The hints the sitemap gives for it (how often it changes, how important it is), shown only when set. */
  readonly hints?: string | undefined;
  /** For a file that makes many pages: what they are made from, and the pages when they are known. */
  readonly route?: RouteItem | undefined;
  /** The page asks search engines not to index it, though the sitemap lists it. */
  readonly noindex?: boolean | undefined;
  /**
   * Against the project's own pages, for a result made by code: an address the result lists that no page of the
   * project makes, or a page of the project the result does not list. Undefined when the two agree.
   */
  readonly compared?: 'result-only' | 'pages-only' | undefined;
  /** An address added by hand (the settings file or astro.config's list), not a page of the project. */
  readonly origin?: 'extra' | undefined;
  /** One of the pages a file makes from content. */
  readonly fromRoute?: boolean | undefined;
  /** A server builds the page on each visit (from the Pages panel's scan). */
  readonly server?: boolean | undefined;
  /** The page's name as the Pages panel shows it (from the scan), so a search finds it by name as well as by path. */
  readonly title?: string | undefined;
}

export interface RouteItem {
  /** "Made from your Locations collection", or the file's route when no collection is named. */
  readonly label: string;
  readonly total: number | undefined;
  readonly pages: readonly PageItem[];
}

export interface FolderRow {
  readonly kind: 'folder';
  readonly path: string;
  readonly depth: number;
  /** Everything under the folder, its own page included. */
  readonly pages: readonly PageItem[];
  /**
   * The folder's own page (`/services` for `/services/`), drawn as the folder row itself rather than as a child
   * that would read as `/services/services`. Undefined for a folder that only holds other pages.
   */
  readonly index: PageItem | undefined;
}

export interface PageRow {
  readonly kind: 'page';
  readonly path: string;
  readonly depth: number;
  readonly page: PageItem;
}

export type TreeRow = FolderRow | PageRow;

export function pathOf(url: string): string {
  // A rule or a base is already a path; an address is read for its path.
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    pathname = url;
  }
  return rulePath(pathname === '' ? '/' : pathname);
}

function folderOf(path: string, depth: number): string {
  return `/${path
    .split('/')
    .slice(1, depth + 2)
    .join('/')}`;
}

/** Whether a page can stand for its folder's row: a plain page of the project, not an address added by hand. */
function isIndexOf(item: PageItem, folder: string): boolean {
  return item.path === folder && item.kind === 'page' && item.origin === undefined && item.fromRoute !== true;
}

// Each folder's pages, in list order, from one pass over the pages: a site of any size is not rescanned per folder.
function pagesByFolder(sorted: readonly PageItem[], folders: ReadonlySet<string>): ReadonlyMap<string, readonly PageItem[]> {
  const contents = new Map<string, PageItem[]>();
  const add = (folder: string, item: PageItem): void => {
    if (!folders.has(folder)) {
      return;
    }
    const held = contents.get(folder);
    if (held === undefined) {
      contents.set(folder, [item]);
    } else {
      held.push(item);
    }
  };
  for (const item of sorted) {
    for (let slash = item.path.indexOf('/', 1); slash >= 0; slash = item.path.indexOf('/', slash + 1)) {
      add(item.path.slice(0, slash), item);
    }
    add(item.path, item);
  }
  return contents;
}

/**
 * The rows in order: a folder row ahead of the pages under it. A path is a folder when something lives under it.
 * A folder's own page is the folder row's `index`, never a row of its own. `base` is not drawn as a folder: every
 * page is under it.
 */
export function treeRows(items: readonly PageItem[], base: string): readonly TreeRow[] {
  const skip = base === '/' ? 0 : base.split('/').length - 1;
  const folders = new Set<string>();
  for (const item of items) {
    const parts = item.path.split('/').filter((part) => part !== '');
    for (let length = skip + 1; length < parts.length; length += 1) {
      folders.add(`/${parts.slice(0, length).join('/')}`);
    }
  }
  const sorted = [...items].sort((first, second) => first.path.localeCompare(second.path, 'en', { numeric: true }));
  const contents = pagesByFolder(sorted, folders);
  const rows: TreeRow[] = [];
  const opened = new Set<string>();
  const indexes = new Map<string, PageItem>();
  for (const item of sorted) {
    if (folders.has(item.path) && !indexes.has(item.path) && isIndexOf(item, item.path)) {
      indexes.set(item.path, item);
    }
  }
  for (const item of sorted) {
    let depth = 0;
    const parts = item.path.split('/').filter((part) => part !== '').length;
    for (let level = skip; level < parts; level += 1) {
      const folder = folderOf(item.path, level);
      if (!folders.has(folder)) {
        break;
      }
      if (!opened.has(folder)) {
        opened.add(folder);
        rows.push({ kind: 'folder', path: folder, depth, pages: contents.get(folder) ?? [], index: indexes.get(folder) });
      }
      depth += 1;
    }
    if (indexes.get(item.path) !== item) {
      rows.push({ kind: 'page', path: item.path, depth, page: item });
    }
  }
  const pageRows = rows.filter((row) => row.kind === 'page').length;
  assert(pageRows + indexes.size === sorted.length, 'Every page has a row, or is its folder row');
  return rows;
}

/**
 * Whether a page matches a search (lower case, trimmed): its path or its name, or for a file that makes many, its
 * label or any of its pages.
 */
export function pageMatches(item: PageItem, wanted: string): boolean {
  assert(wanted === wanted.trim().toLowerCase(), 'A search is trimmed and lower case');
  if (item.path.toLowerCase().includes(wanted)) {
    return true;
  }
  if (item.title !== undefined && item.title.toLowerCase().includes(wanted)) {
    return true;
  }
  const route = item.route;
  if (route === undefined) {
    return false;
  }
  return route.label.toLowerCase().includes(wanted) || route.pages.some((page) => page.path.toLowerCase().includes(wanted));
}

/**
 * The rows shown with these folders closed. A search keeps the tree: the pages that match, under every folder
 * that holds one, opened whatever was closed, so a match is always seen where it lives.
 */
export function visibleRows(rows: readonly TreeRow[], closed: ReadonlySet<string>, query: string): readonly TreeRow[] {
  const wanted = query.trim().toLowerCase();
  if (wanted !== '') {
    const kept = rows.filter((row) => (row.kind === 'page' ? pageMatches(row.page, wanted) : row.pages.some((page) => pageMatches(page, wanted))));
    assert(kept.length <= rows.length, 'A search only takes rows away');
    return kept;
  }
  const hidden = (row: TreeRow): boolean => [...closed].some((folder) => row.path.startsWith(`${folder}/`));
  return rows.filter((row) => !hidden(row));
}

export type FolderState = 'in' | 'out' | 'mixed' | 'unknown';

export function folderState(pages: readonly PageItem[]): FolderState {
  const states = new Set(pages.filter((page) => page.kind === 'page').map((page) => page.listed));
  if (states.size === 0) {
    return pages.every((page) => page.listed === 'out') ? 'out' : 'unknown';
  }
  const [only = 'unknown'] = states;
  return states.size === 1 ? only : 'mixed';
}

export interface RuleChange {
  readonly add: readonly string[];
  readonly remove: readonly string[];
}

/** The rule change that lists or leaves out one page. Undefined when a folder rule holds it out. */
export function pageRules(rules: readonly string[], path: string): RuleChange | undefined {
  const covering = rules.filter((rule) => ruleCovers(rule, path));
  if (covering.length === 0) {
    return { add: [path], remove: [] };
  }
  return covering.every((rule) => rule === path) ? { add: [], remove: covering } : undefined;
}

/** Leaving a folder out takes one rule, which replaces any rules under it; listing it removes them all. */
export function folderRules(rules: readonly string[], folder: string, choice: 'list' | 'leave-out'): RuleChange {
  const whole = `${folder}/*`;
  const under = rules.filter((rule) => rule === whole || rule === folder || rule.startsWith(`${folder}/`));
  return choice === 'list' ? { add: [], remove: under } : { add: [whole], remove: under.filter((rule) => rule !== whole) };
}

/** The folder rule holding `path` out, when one does and it is not the path's own. */
export function coveringRule(rules: readonly string[], path: string): string | undefined {
  return rules.find((rule) => rule !== path && ruleCovers(rule, path));
}

/** Rules that match no page or folder shown: typed by hand, or for pages the build makes. */
export function otherRules(rules: readonly string[], rows: readonly TreeRow[]): readonly string[] {
  const shown = new Set(rows.flatMap((row) => (row.kind === 'folder' ? [`${row.path}/*`] : [row.path])));
  return rules.filter((rule) => !shown.has(rule));
}
