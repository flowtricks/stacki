// A sitemap made by code, as it came out (from the running preview, a build, or the last build): its addresses,
// grouped by section with counts, with the hints each entry gives shown only when it gives some. Read only: the
// code decides what it lists, and Open the code is one click away.
import { useMemo } from 'react';
import type { GeneratedResult } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SitemapPages } from './SitemapPages';
import { resultItems } from './sitemapRows';

export function ResultSitemap({ base, result }: { readonly base: string; readonly result: GeneratedResult }) {
  const translate = useTranslate();
  const rows = useMemo(() => resultItems(result), [result]);
  if (rows.items.length === 0) {
    return (
      <div className="seo-card" data-sitemap-result-empty>
        <div className="seo-empty-line">{translate('seo.sitemap.resultEmpty')}</div>
      </div>
    );
  }
  return (
    <div className="seo-generated-view" data-seo-generated-view>
      <SitemapPages items={rows.items} base={base} choose={undefined} />
    </div>
  );
}
