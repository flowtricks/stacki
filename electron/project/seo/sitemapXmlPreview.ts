// A sitemap file worked out from the project's pages, for a sitemap integration other than @astrojs/sitemap
// (astro-sitemap and the like), whose options Stacki does not read: the static pages under the pages folder at
// the site's address, as such integrations list them by default. Always labelled approximate: their own
// options and the pages a file makes at build time can change the list.
import { assert } from '../../../shared/core/assert';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { siteUrl, type SiteModel } from './siteModel';

function escapedXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/** The file's text, or undefined when the site has no address to list pages at. */
export function previewXml(model: Pick<SiteModel, 'site' | 'pages'>): string | undefined {
  if (model.site === undefined) {
    return undefined;
  }
  const urls = model.pages.flatMap((page) => (page.kind === 'page' ? (siteUrl(model.site, page.path) ?? []) : [])).slice(0, SEO_LIMITS.sitemapEntriesMax);
  const body = urls.map((url) => `<url><loc>${escapedXml(url)}</loc></url>`).join('');
  const text = `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>`;
  assert(text.length <= SEO_LIMITS.generatedCharsMax, 'A worked-out sitemap is within the result bound');
  return text.length <= SEO_LIMITS.fileCharsMax ? text : undefined;
}
