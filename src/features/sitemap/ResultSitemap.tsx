// A sitemap made by code, as it really came out (served by the running preview, built here, or left by an earlier
// build): its addresses as the file writes them, grouped by folder with counts, named as the Pages panel names
// them, with the hints each entry gives shown only when it gives some. An integration's result is held against the
// project's own pages: an address no page makes, and a page the file does not list (the Missing tab), each carry a
// quiet mark with why in its tip, and each row's menu hides a page from the sitemap or lists it again, writing the
// rule the site's setup reads (useSitemapHiding.tsx). Where the site's code decides, those entries are off with why.
import { useMemo } from 'react';
import type { GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { RowNames } from './PageRows';
import type { SitemapContext } from './sitemapChanges';
import { withFacts } from './sitemapFacts';
import { SitemapPages } from './SitemapPages';
import { useSitemapHiding } from './useSitemapHiding';
import { comparedItems, resultItems } from './sitemapRows';

export function ResultSitemap({ context, result, names }: { readonly context: SitemapContext; readonly result: GeneratedResult; readonly names: RowNames }) {
  const translate = useTranslate();
  const { state, pages, host } = context;
  // Only @astrojs/sitemap lists the project's page files, so only its result is held against them; an endpoint or
  // EmDash lists pages from wherever its code reads (a database, an API), where every row would differ.
  const compare = state.view.kind === 'integration';
  const items = useMemo(() => {
    const listed = resultItems(result).items;
    return withFacts(compare ? comparedItems(translate, { items: listed, pages: state.pages, site: state.site }) : listed, pages.facts);
  }, [translate, result, compare, state.pages, state.site, pages.facts]);
  // An integration's pages are hidden the same way whichever version is shown; an endpoint's list is its code's.
  const view = state.view.kind === 'integration' ? state.view : undefined;
  const hiding = useSitemapHiding(context, { view, items });
  return (
    <div className="seo-generated-view" data-seo-generated-view>
      <SitemapPages
        items={items}
        base={state.base}
        choose={undefined}
        hide={hiding.tool}
        facts={pages.facts}
        openPage={pages.open}
        project={host.project}
        names={names}
      />
      {hiding.dialog}
    </div>
  );
}
