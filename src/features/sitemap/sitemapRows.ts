// The sitemap's rows as the page list draws them, worked out from what the host sent: a generated sitemap's
// preview (with each file that makes many pages grouped under what it is made from, and its pages when the
// running preview or a build knows them), or the addresses of a sitemap file made by code. Pure, so each row's
// state and reason is testable without a screen.
import type { IntegrationView, SeoPage } from '../../../shared/properties/seo/seoContract';
import type { GeneratedResult, GeneratedRoute } from '../../../shared/properties/seo/seoGenerated';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { isLeftOut, listNames, ruleCovers, rulePath } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { routeMatcher } from '../../../shared/properties/seo/sitemap/sitemapRoutes';
import { parseSitemapFile } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { assert } from '../../../shared/core/assert';
import type { Translator } from '../../lib/i18n/localeContext';
import { groupHidden } from './sitemapHiding';
import { pathOf, type PageItem } from './sitemapTree';

/** The summary's chips, each a filter of the list. */
export const PAGE_FILTERS = ['all', 'content', 'server', 'out', 'extra'] as const;
export type PageFilter = (typeof PAGE_FILTERS)[number];

function keeps(item: PageItem, filter: Exclude<PageFilter, 'all'>): boolean {
  switch (filter) {
    case 'content':
      return item.kind === 'dynamic';
    case 'server':
      return item.server === true || (item.route?.pages ?? []).some((page) => page.server === true);
    case 'out':
      return item.listed === 'out' || (item.route?.pages ?? []).some((page) => page.listed === 'out');
    case 'extra':
      return item.origin === 'extra';
    default: {
      const exhaustive: never = filter;
      return exhaustive;
    }
  }
}

/** The pages a filter keeps; a file that makes many pages stays while any of its pages does. */
export function filterItems(items: readonly PageItem[], filter: PageFilter): readonly PageItem[] {
  if (filter === 'all') {
    return items;
  }
  const kept = items.filter((item) => keeps(item, filter));
  assert(kept.length <= items.length, 'A filter only takes pages away');
  return kept;
}

/** How many pages a row stands for: one, or for a file that makes many, its known pages or its count. */
function pagesIn(item: PageItem): number {
  if (item.kind !== 'dynamic') {
    return 1;
  }
  const pages = item.route?.pages ?? [];
  return pages.length > 0 ? pages.length : (item.route?.total ?? 0);
}

/** How many pages a folder holds: its own page, each page under it, and the pages each content group makes. */
export function pageTotal(items: readonly PageItem[]): number {
  let total = 0;
  for (const item of items) {
    total += pagesIn(item);
  }
  assert(total >= items.filter((item) => item.kind === 'page').length, 'Every plain page counts once');
  return total;
}

export interface PageSummary {
  readonly all: number;
  readonly content: number;
  readonly server: number;
  readonly out: number;
  readonly extra: number;
}

/** The counts the summary line shows, in pages (a file that makes many counts each of them). */
export function summaryOf(items: readonly PageItem[]): PageSummary {
  let all = 0;
  let content = 0;
  let server = 0;
  let extra = 0;
  for (const item of items) {
    const count = pagesIn(item);
    all += count;
    if (item.kind === 'dynamic') {
      content += count;
    }
    if (item.server === true) {
      server += count;
    } else {
      server += (item.route?.pages ?? []).filter((page) => page.server === true).length;
    }
    if (item.origin === 'extra') {
      extra += 1;
    }
  }
  const summary = { all, content, server, out: leftOutCount(items), extra };
  assert(summary.content <= summary.all, 'Pages from content are among all pages');
  assert(summary.extra <= summary.all, 'Addresses added by hand are among all pages');
  return summary;
}

/** How many pages the sitemap lists: each listed page, and the known pages of each file that makes many. */
export function listedCount(items: readonly PageItem[]): number {
  let total = 0;
  for (const item of items) {
    if (item.kind === 'dynamic') {
      const pages = item.route?.pages ?? [];
      // A group hidden as a whole lists none of its pages, known or not.
      const unknownTotal = item.listed === 'out' ? 0 : (item.route?.total ?? 0);
      total += pages.length > 0 ? pages.filter((page) => page.listed === 'in').length : unknownTotal;
    } else if (item.listed === 'in') {
      total += 1;
    }
  }
  return total;
}

/** How many pages the sitemap leaves out, the known pages of files that make many included. */
export function leftOutCount(items: readonly PageItem[]): number {
  let total = 0;
  for (const item of items) {
    const pages = item.kind === 'dynamic' ? (item.route?.pages ?? []) : [item];
    const counted = pages.filter((page) => page.listed === 'out').length;
    // A hidden group whose pages are not known yet still hides as many as it makes.
    total += item.kind === 'dynamic' && pages.length === 0 && item.listed === 'out' ? (item.route?.total ?? 0) : counted;
  }
  return total;
}

function titleCase(name: string): string {
  const words = name.replace(/[-_]+/g, ' ').trim();
  return words.length === 0 ? name : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function addressOf(site: string | undefined, path: string): string {
  try {
    return site === undefined ? path : new URL(path, site).href;
  } catch {
    return path;
  }
}

export interface PreviewContext {
  readonly view: IntegrationView;
  readonly site: string | undefined;
  readonly routes: readonly GeneratedRoute[];
  /** Pages that ask search engines not to index them (still listed by the integration). */
  readonly noindex: ReadonlySet<string>;
  /** Addresses a build listed, to find the pages of a file that makes many when the preview is not running. */
  readonly built: readonly string[];
}

// Why a page is in or out, in the words its row's tip uses.
function reasonOf(
  translate: Translator,
  view: IntegrationView,
  page: { readonly path: string; readonly listed: PageItem['listed']; readonly noindex: boolean },
): string {
  const { path, listed, noindex } = page;
  if (listed === 'unknown') {
    return translate('seo.sitemap.why.code');
  }
  if (listed === 'out') {
    if (view.exclude === 'list') {
      return translate('seo.sitemap.why.inList', { name: view.hiding.list ?? '', file: view.hiding.file ?? '' });
    }
    const folder = view.rules.find((rule) => rule !== path && rule.endsWith('/*') && ruleCovers(rule, path));
    return translate(folder === undefined ? 'seo.sitemap.why.leftOut' : 'seo.sitemap.why.folder');
  }
  if (noindex) {
    return translate('seo.sitemap.why.noindex');
  }
  return translate(view.exclude === 'ready' || view.exclude === 'list' ? 'seo.sitemap.why.chosen' : 'seo.sitemap.why.every');
}

function pagesOfRoute(
  translate: Translator,
  context: PreviewContext,
  route: { readonly path: string; readonly found: GeneratedRoute | undefined },
): readonly PageItem[] {
  const { view } = context;
  const known = route.found?.paths ?? context.built.map((url) => pathOf(url)).filter(routeMatcher(route.path));
  const listed = (path: string): PageItem['listed'] => {
    switch (view.exclude) {
      case 'custom':
        return 'unknown';
      case 'ready':
        return isLeftOut(view.rules, path) ? 'out' : 'in';
      case 'list':
        return view.rules.some((entry) => listNames(entry, path)) ? 'out' : 'in';
      case 'connectable':
        return 'in';
      default: {
        const exhaustive: never = view.exclude;
        return exhaustive;
      }
    }
  };
  return known.slice(0, SEO_LIMITS.routePathsMax).map((each) => {
    const path = pathOf(each);
    const state = listed(path);
    return {
      path,
      url: addressOf(context.site, each),
      listed: state,
      kind: 'page',
      fromRoute: true,
      why: reasonOf(translate, view, { path, listed: state, noindex: false }),
    };
  });
}

/** The rows of a generated sitemap's preview. */
export function previewItems(translate: Translator, context: PreviewContext): readonly PageItem[] {
  const items: PageItem[] = [];
  for (const row of context.view.preview) {
    const path = pathOf(row.url);
    if (row.from === 'extra') {
      items.push({ path, url: row.url, listed: 'in', kind: 'page', origin: 'extra', why: translate('seo.sitemap.why.extra') });
      continue;
    }
    if (row.from === 'dynamic') {
      const found = context.routes.find((route) => route.path === row.path || pathOf(route.path) === path);
      const pages = pagesOfRoute(translate, context, { path: row.path, found });
      const label =
        found?.collection === undefined ? translate('seo.sitemap.madeFromFile') : translate('seo.sitemap.fromContent', { name: titleCase(found.collection) });
      const total = found?.total ?? (pages.length > 0 ? pages.length : undefined);
      const item: PageItem = {
        path,
        url: row.url,
        listed: 'unknown',
        kind: 'dynamic',
        why: translate('seo.sitemap.why.dynamic'),
        route: { label, total, pages },
      };
      // A group hidden by its folder's rule is hidden as a whole, its pages known or not.
      const hidden = context.view.exclude === 'ready' && groupHidden(context.view.rules, item);
      items.push(hidden ? { ...item, listed: 'out', why: translate('seo.sitemap.why.folder') } : item);
      continue;
    }
    const noindex = context.noindex.has(row.path) || context.noindex.has(path);
    items.push({ path, url: row.url, listed: row.state, kind: 'page', noindex, why: reasonOf(translate, context.view, { path, listed: row.state, noindex }) });
  }
  assert(items.length <= context.view.preview.length, 'Each row comes from one preview row');
  return items;
}

/** The hints an entry gives, in a short line, or undefined when it gives none. */
function hintsOf(values: {
  readonly lastmod?: string | undefined;
  readonly changefreq?: string | undefined;
  readonly priority?: string | undefined;
}): string | undefined {
  const parts = [values.lastmod, values.changefreq, values.priority].filter((part): part is string => part !== undefined && part.length > 0);
  return parts.length === 0 ? undefined : parts.join(' · ');
}

export interface ResultRows {
  readonly items: readonly PageItem[];
  /** Every address the files list, beyond those shown too. */
  readonly total: number;
  /** Files of the result that are not a sitemap, left out. */
  readonly unreadable: number;
}

/** The addresses of a sitemap made by code, read with the editors' own parser. */
export function resultItems(result: GeneratedResult): ResultRows {
  const items: PageItem[] = [];
  const seen = new Set<string>();
  let total = 0;
  let unreadable = 0;
  for (const file of result.files) {
    let parsed;
    try {
      parsed = parseSitemapFile(file.text);
    } catch {
      unreadable += 1;
      continue;
    }
    if (parsed.kind !== 'urlset') {
      continue;
    }
    for (const entry of parsed.entries) {
      total += 1;
      if (items.length < SEO_LIMITS.entriesShownMax && !seen.has(entry.url)) {
        seen.add(entry.url);
        items.push({ path: pathOf(entry.url), url: entry.url, listed: 'in', kind: 'page', hints: hintsOf(entry.values) });
      }
    }
  }
  return { items, total, unreadable };
}

/** Every address a result lists, to find the pages of files that make many. */
export function resultUrls(result: GeneratedResult | undefined): readonly string[] {
  return result === undefined ? [] : resultItems(result).items.map((item) => item.url);
}

/**
 * Where every page of the list stands, when they all stand in the same place that is not plainly "listed": the
 * list says it once (its heading's note) instead of on every row. Undefined when the rows differ or are listed.
 */
export function sharedState(items: readonly PageItem[]): 'unknown' | undefined {
  const pages = items.flatMap((item) => (item.kind === 'dynamic' ? (item.route?.pages ?? []) : [item]));
  if (pages.length === 0) {
    return undefined;
  }
  return pages.every((page) => page.listed === 'unknown') ? 'unknown' : undefined;
}

/** The path as the file writes it (a closing slash kept), for a row of a result. */
export function writtenPath(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    return pathname === '' ? '/' : decodeURI(pathname);
  } catch {
    return url;
  }
}

// Astro never lists its error pages, and neither does @astrojs/sitemap; a sitemap without them is not missing them.
const ERROR_PAGES: ReadonlySet<string> = new Set(['/404', '/500']);

/**
 * A result's addresses held against the project's own pages: an address no page or file of the project makes is
 * marked `result-only`, and each plain page the result does not list is added, left out, as `pages-only`. Pages
 * made from content are matched by their file's route and marked as made from content. Bounded by the shown entries.
 */
export function comparedItems(
  translate: Translator,
  input: { readonly items: readonly PageItem[]; readonly pages: readonly SeoPage[]; readonly site: string | undefined },
): readonly PageItem[] {
  const plain = new Set(input.pages.filter((page) => page.kind === 'page').map((page) => rulePath(page.path)));
  // An empty result is its own empty state, not a list of every page it misses.
  if (plain.size === 0 || input.items.length === 0) {
    return input.items;
  }
  const routes = input.pages.filter((page) => page.kind === 'dynamic').map((page) => routeMatcher(page.path));
  const listed = new Set(input.items.map((item) => item.path));
  const marked = input.items.map((item): PageItem => {
    if (plain.has(item.path)) {
      return item;
    }
    if (routes.some((matches) => matches(item.path))) {
      return { ...item, fromRoute: true };
    }
    return { ...item, compared: 'result-only', why: translate('seo.sitemap.why.resultOnly') };
  });
  const missing = [...plain]
    .filter((path) => !listed.has(path) && !ERROR_PAGES.has(path))
    .slice(0, Math.max(0, SEO_LIMITS.entriesShownMax - marked.length))
    .map((path): PageItem => ({
      path,
      url: addressOf(input.site, path),
      listed: 'out',
      kind: 'page',
      compared: 'pages-only',
      why: translate('seo.sitemap.why.pagesOnly'),
    }));
  const all = [...marked, ...missing];
  assert(all.length <= Math.max(SEO_LIMITS.entriesShownMax, input.items.length), 'The compared list stays within the shown entries');
  assert(all.length >= input.items.length, 'Every address of the result keeps its row');
  return all;
}
