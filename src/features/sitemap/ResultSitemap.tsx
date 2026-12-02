// A sitemap made by code, as it came out (from the running preview, a build, or the last build): its addresses as
// the file writes them, grouped by section with counts, named as the Pages panel names them, with the hints each
// entry gives shown only when it gives some. Held against the project's own pages: an address no page makes, and a
// page the file does not list, each carry a quiet mark with why in its tip. Read only: the code decides what it
// lists, and its code is in the `⋯`.
import { useMemo } from 'react';
import type { GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { SitemapContext } from './sitemapChanges';
import { withFacts } from './sitemapFacts';
import { SitemapPages } from './SitemapPages';
import { comparedItems, resultItems } from './sitemapRows';

export function ResultSitemap({ context, result }: { readonly context: SitemapContext; readonly result: GeneratedResult }) {
  const translate = useTranslate();
  const { state, pages, host } = context;
  // Only @astrojs/sitemap lists the project's page files, so only its result is held against them; an endpoint or
  // EmDash lists pages from wherever its code reads (a database, an API), where every row would differ.
  const compare = state.view.kind === 'integration';
  const items = useMemo(() => {
    const listed = resultItems(result).items;
    return withFacts(compare ? comparedItems(translate, { items: listed, pages: state.pages, site: state.site }) : listed, pages.facts);
  }, [translate, result, compare, state.pages, state.site, pages.facts]);
  return (
    <div className="seo-generated-view" data-seo-generated-view>
      <SitemapPages items={items} base={state.base} choose={undefined} facts={pages.facts} openPage={pages.open} project={host.project} />
    </div>
  );
}
