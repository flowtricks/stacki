// The list a generated sitemap would hold, worked out from the project's files the way @astrojs/sitemap
// builds it: the static pages under the pages folder (error pages left out) at the site's address, then the
// extra addresses, then the filter. Pages a file makes at build time (`[slug].astro`) are listed as the file
// they come from: only a build knows their addresses. Nothing here runs the site's code, so a filter or any
// other option that is code makes the list an estimate and says so.
import type { PreviewRow } from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { isLeftOut, listNames } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { siteUrl, type SiteModel } from './siteModel';

export interface PreviewInput {
  /** `list`: the filter reads a list of paths the site keeps in its code (sitemapHideList.ts); `rules` are its entries. */
  readonly filter: 'none' | 'managed' | 'list' | 'custom';
  readonly rules: readonly string[];
  readonly extraUrls: readonly string[];
}

function pathOfUrl(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

export function previewSitemap(model: SiteModel, input: PreviewInput): readonly PreviewRow[] {
  const stateOf = (pathname: string): PreviewRow['state'] => {
    if (input.filter === 'custom') {
      return 'unknown';
    }
    if (input.filter === 'list') {
      return input.rules.some((entry) => listNames(entry, pathname)) ? 'out' : 'in';
    }
    return input.filter === 'managed' && isLeftOut(input.rules, pathname) ? 'out' : 'in';
  };
  const rows = new Map<string, PreviewRow>();
  const home = model.base;
  for (const page of model.pages) {
    // With a base, @astrojs/sitemap writes the homepage with a closing slash even under `trailingSlash: 'never'`
    // (checked against its 3.7 builds).
    const listed = home !== '/' && (page.path === home || page.path === `${home}/`) ? `${home}/` : page.path;
    const url = siteUrl(model.site, listed) ?? listed;
    const state = page.kind === 'dynamic' ? 'unknown' : stateOf(pathOfUrl(url));
    rows.set(url, { url, path: listed, state, from: page.kind });
  }
  for (const url of input.extraUrls) {
    if (!rows.has(url)) {
      rows.set(url, { url, path: pathOfUrl(url), state: stateOf(pathOfUrl(url)), from: 'extra' });
    }
  }
  return [...rows.values()].sort((first, second) => first.path.localeCompare(second.path, 'en', { numeric: true })).slice(0, SEO_LIMITS.entriesShownMax);
}
