// A static sitemap as the controls see it: the site's pages with whether the file lists each, and the entries
// that are no page of the site.
import type { SitemapListing, SitemapState } from '../../../shared/properties/seo/seoContract';
import { pathOf, type PageItem } from './sitemapTree';

export interface StaticModel {
  readonly items: readonly PageItem[];
  readonly others: readonly SitemapListing[];
  /** Each page address's entry, by the page's path. */
  readonly entries: ReadonlyMap<string, SitemapListing>;
}

function originOf(url: string | undefined): string | undefined {
  try {
    return url === undefined ? undefined : new URL(url).origin;
  } catch {
    return undefined;
  }
}

export function staticModel(state: SitemapState): StaticModel {
  if (state.view.kind !== 'file') {
    return { items: [], others: [], entries: new Map() };
  }
  const site = state.site ?? originOf(state.view.entries[0]?.url);
  const entries = new Map<string, SitemapListing>();
  for (const entry of state.view.entries) {
    entries.set(pathOf(entry.url), entry);
  }
  const items: PageItem[] = [];
  const claimed = new Set<string>();
  for (const page of state.pages) {
    if (page.kind !== 'page' || site === undefined) {
      continue;
    }
    const address = new URL(page.path, site).href;
    const path = pathOf(address);
    const entry = entries.get(path);
    claimed.add(path);
    items.push({ path, url: entry?.url ?? address, listed: entry === undefined ? 'out' : 'in', kind: 'page' });
  }
  return { items, others: state.view.entries.filter((entry) => !claimed.has(pathOf(entry.url))), entries };
}
