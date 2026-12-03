// A sitemap kept as XML in the public folder: which of the site's pages it lists (each row's menu lists or leaves
// it out), other addresses, and each entry's options in a dialog from its row. An index of sitemaps lists those.
import { useMemo } from 'react';
import type { SitemapListing, SitemapView } from '../../../shared/properties/seo/seoContract';
import type { EntryField } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { entryValue } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { SeoCommitField } from '../../ui/seo/SeoAddField';
import { SitemapAddresses } from './SitemapAddresses';
import { confirmLeavingOut, sendSitemap, type SitemapContext } from './sitemapChanges';
import { FrequencyChoice, PriorityChoice } from './SitemapHints';
import type { RowNames } from './PageRows';
import { SitemapPages, type SitemapPagesProps } from './SitemapPages';
import { staticModel } from './staticModel';
import { withFacts } from './sitemapFacts';
import type { PageItem } from './sitemapTree';

function EntryDetails({ context, entry }: { readonly context: SitemapContext; readonly entry: SitemapListing }) {
  const translate = useTranslate();
  const disabled = !context.host.write;
  const set = (field: EntryField, value: string | undefined): void => void sendSitemap(context, { op: 'entry', url: entry.url, field, value });
  return (
    <div className="sitemap-details">
      <div className="seo-row sitemap-field">
        <span className="seo-row-name">{translate('seo.sitemap.lastmod')}</span>
        <div className="sitemap-choice">
          <SeoCommitField
            label={translate('seo.sitemap.lastmod')}
            value={entry.lastmod ?? ''}
            placeholder="YYYY-MM-DD"
            disabled={disabled}
            invalid={translate('seo.input.date')}
            parse={(value) => (value.trim() === '' ? '' : entryValue('lastmod', value))}
            onCommit={(value) => set('lastmod', value === '' ? undefined : value)}
          />
        </div>
      </div>
      <FrequencyChoice value={entry.changefreq ?? ''} disabled={disabled} onChange={(value) => set('changefreq', value)} />
      <PriorityChoice value={entry.priority ?? ''} disabled={disabled} onChange={(value) => set('priority', value)} />
    </div>
  );
}

export function StaticSitemap({
  context,
  view,
  names,
}: {
  readonly context: SitemapContext;
  readonly view: Extract<SitemapView, { kind: 'file' }>;
  readonly names: RowNames;
}) {
  const translate = useTranslate();
  const { state, editor, host } = context;
  const model = useMemo(() => staticModel(state), [state]);
  const items = useMemo(() => withFacts(model.items, context.pages.facts), [model.items, context.pages.facts]);
  const index = view.root === 'sitemapindex';
  const choose = async (pages: readonly PageItem[], choice: 'list' | 'leave-out'): Promise<void> => {
    const list = choice === 'list';
    const changed = pages.filter((page) => page.kind === 'page' && (page.listed === 'in') !== list);
    if (changed.length === 0 || (!list && !(await confirmLeavingOut(translate, { base: state.base, items: model.items }, changed)))) {
      return;
    }
    const urls = changed.map((page) => page.url);
    await sendSitemap(context, { op: 'addresses', add: list ? urls : [], remove: list ? [] : urls });
  };
  const controls: SitemapPagesProps['choose'] = host.write
    ? {
        page: (page, list) => void choose([page], list ? 'list' : 'leave-out'),
        folder: (row, list) => void choose(row.pages, list ? 'list' : 'leave-out'),
        lockedBy: () => undefined,
      }
    : undefined;
  const change = host.write
    ? {
        add: (url: string) => void sendSitemap(context, { op: 'addresses', add: [url], remove: [] }),
        remove: (url: string) => void sendSitemap(context, { op: 'addresses', add: [], remove: [url] }),
      }
    : undefined;
  return (
    <>
      {view.files.length > 1 && (
        <div className="seo-row sitemap-field">
          <span className="seo-row-name">{translate('seo.sitemap.fileLabel')}</span>
          <Dropdown<string>
            ariaLabel={translate('seo.sitemap.fileLabel')}
            className="sitemap-file"
            value={view.file}
            options={view.files.map((file) => ({ value: file, label: file }))}
            onChange={editor.choose}
          />
        </div>
      )}
      {!index && model.items.length > 0 && (
        <SitemapPages
          items={items}
          base={state.base}
          choose={controls}
          facts={context.pages.facts}
          openPage={context.pages.open}
          project={host.project}
          names={names}
          details={(page) => {
            const entry = model.entries.get(page.path);
            return entry === undefined ? undefined : <EntryDetails context={context} entry={entry} />;
          }}
        />
      )}
      <SitemapAddresses
        title={translate(index ? 'seo.sitemap.index' : 'seo.sitemap.extra')}
        urls={(index ? view.entries : model.others).map((entry) => entry.url)}
        change={change}
      />
      {view.total > view.entries.length && <div className="seo-empty-line">{translate('seo.sitemap.more', { count: view.total - view.entries.length })}</div>}
    </>
  );
}
