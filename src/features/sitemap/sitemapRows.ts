// The sitemap's rows as the page list draws them, worked out from what the host sent: a generated sitemap's
// preview (with each file that makes many pages grouped under what it is made from, and its pages when the
// running preview or a build knows them), or the addresses of a sitemap file made by code. Pure, so each row's
// state and reason is testable without a screen.
import type { IntegrationView } from '../../../shared/properties/seo/seoContract';
import type { GeneratedResult, GeneratedRoute } from '../../../shared/properties/seo/seoGenerated';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { isLeftOut, ruleCovers } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { routeMatcher } from '../../../shared/properties/seo/sitemap/sitemapRoutes';
import { parseSitemapFile } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { assert } from '../../../shared/core/assert';
import type { Translator } from '../../lib/i18n/localeContext';
import { pathOf, type PageItem } from './sitemapTree';

export type PageFilter = 'all' | 'in' | 'out';

/** The pages a filter keeps; a file that makes many pages stays while any of its pages does. */
export function filterItems(items: readonly PageItem[], filter: PageFilter): readonly PageItem[] {
  if (filter === 'all') {
    return items;
  }
  return items.filter((item) => item.listed === filter || (item.route?.pages ?? []).some((page) => page.listed === filter));
}

/** How many pages the sitemap lists: each listed page, and the known pages of each file that makes many. */
export function listedCount(items: readonly PageItem[]): number {
  let total = 0;
  for (const item of items) {
    if (item.kind === 'dynamic') {
      const pages = item.route?.pages ?? [];
      total += pages.length > 0 ? pages.filter((page) => page.listed === 'in').length : (item.route?.total ?? 0);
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
    total += pages.filter((page) => page.listed === 'out').length;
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
    const folder = view.rules.find((rule) => rule !== path && rule.endsWith('/*') && ruleCovers(rule, path));
    return translate(folder === undefined ? 'seo.sitemap.why.leftOut' : 'seo.sitemap.why.folder');
  }
  if (noindex) {
    return translate('seo.sitemap.why.noindex');
  }
  return translate(view.exclude === 'ready' ? 'seo.sitemap.why.chosen' : 'seo.sitemap.why.every');
}

function pagesOfRoute(
  translate: Translator,
  context: PreviewContext,
  route: { readonly path: string; readonly found: GeneratedRoute | undefined },
): readonly PageItem[] {
  const { view } = context;
  const known = route.found?.paths ?? context.built.map((url) => pathOf(url)).filter(routeMatcher(route.path));
  const listed = (path: string): PageItem['listed'] => {
    if (view.exclude === 'custom') {
      return 'unknown';
    }
    return view.exclude === 'ready' && isLeftOut(view.rules, path) ? 'out' : 'in';
  };
  return known.slice(0, SEO_LIMITS.routePathsMax).map((each) => {
    const path = pathOf(each);
    const state = listed(path);
    return { path, url: addressOf(context.site, each), listed: state, kind: 'page', why: reasonOf(translate, view, { path, listed: state, noindex: false }) };
  });
}

/** The rows of a generated sitemap's preview. */
export function previewItems(translate: Translator, context: PreviewContext): readonly PageItem[] {
  const items: PageItem[] = [];
  for (const row of context.view.preview) {
    if (row.from === 'extra') {
      continue;
    }
    const path = pathOf(row.url);
    if (row.from === 'dynamic') {
      const found = context.routes.find((route) => route.path === row.path || pathOf(route.path) === path);
      const pages = pagesOfRoute(translate, context, { path: row.path, found });
      const label =
        found?.collection === undefined ? translate('seo.sitemap.madeFromFile') : translate('seo.sitemap.madeFrom', { name: titleCase(found.collection) });
      const total = found?.total ?? (pages.length > 0 ? pages.length : undefined);
      items.push({ path, url: row.url, listed: 'unknown', kind: 'dynamic', why: translate('seo.sitemap.why.dynamic'), route: { label, total, pages } });
      continue;
    }
    const noindex = context.noindex.has(row.path) || context.noindex.has(path);
    items.push({ path, url: row.url, listed: row.state, kind: 'page', why: reasonOf(translate, context.view, { path, listed: row.state, noindex }) });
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
