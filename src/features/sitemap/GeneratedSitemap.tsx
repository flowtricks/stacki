// A sitemap @astrojs/sitemap builds: which pages it will list, the extra addresses, and its plain options.
// What code decides is shown as such and left to `{}`.
import { useMemo } from 'react';
import type { IntegrationView } from '../../../shared/properties/seo/seoContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import InfoHint from '../../ui/InfoHint';
import { CloseIcon } from '../../ui/Icons';
import { SeoChip, SeoSection } from '../../ui/seo/SeoFrame';
import { SitemapAddresses } from './SitemapAddresses';
import { confirmLeavingOut, sendSitemap, type SitemapContext } from './sitemapChanges';
import { FrequencyChoice, PriorityChoice } from './SitemapHints';
import { SitemapPages, type SitemapPagesProps } from './SitemapPages';
import { SitemapSetupButton } from './SitemapStart';
import { coveringRule, folderRules, otherRules, pageRules, pathOf, treeRows, type PageItem, type RuleChange } from './sitemapTree';

function itemsOf(view: IntegrationView): readonly PageItem[] {
  return view.preview.flatMap((row) => (row.from === 'extra' ? [] : [{ path: pathOf(row.url), url: row.url, listed: row.state, kind: row.from }]));
}

function PageChoices({ context, view }: { readonly context: SitemapContext; readonly view: IntegrationView }) {
  const translate = useTranslate();
  const items = useMemo(() => itemsOf(view), [view]);
  const { host, state } = context;
  const apply = async (change: RuleChange, leaving: readonly PageItem[]): Promise<void> => {
    if (await confirmLeavingOut(translate, { base: state.base, items }, leaving)) {
      await sendSitemap(context, { op: 'rules', ...change });
    }
  };
  const editable = view.exclude === 'ready' && host.write;
  const choose: SitemapPagesProps['choose'] = editable
    ? {
        page: (page, list) => {
          const change = pageRules(view.rules, page.path);
          if (change !== undefined) {
            void apply(change, list ? [] : [page]);
          }
        },
        folder: (row, list) => void apply(folderRules(view.rules, row.path, list ? 'list' : 'leave-out'), list ? [] : row.pages),
        lockedBy: (page) => coveringRule(view.rules, page.path),
      }
    : undefined;
  const others = otherRules(view.rules, treeRows(items, state.base));
  const listed = view.preview.filter((row) => row.state === 'in').length;
  return (
    <>
      <SitemapPages
        items={items}
        base={state.base}
        choose={choose}
        action={view.exclude === 'custom' ? undefined : <span className="seo-muted">{translate('seo.sitemap.count', { count: listed })}</span>}
      />
      {others.length > 0 && (
        <SeoSection title={translate('seo.sitemap.otherRules')}>
          {others.map((rule) => (
            <div className="seo-card" key={rule}>
              <div className="seo-row">
                <span className="seo-row-name">
                  <span className="seo-link">{rule}</span>
                </span>
                {editable && (
                  <button
                    type="button"
                    className="seo-icon-button"
                    aria-label={translate('seo.remove', { name: rule })}
                    onClick={() => void sendSitemap(context, { op: 'rules', add: [], remove: [rule] })}
                  >
                    <CloseIcon size={12} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </SeoSection>
      )}
    </>
  );
}

// Options of astro.config itself: for people who may change code, where the host can save the config.
function Options({ context, view }: { readonly context: SitemapContext; readonly view: IntegrationView }) {
  const translate = useTranslate();
  const configWritable = context.state.codeFiles.some((file) => /astro\.config\./.test(file.file) && file.writable);
  if (!context.host.code || !configWritable) {
    return undefined;
  }
  const { changefreq, priority } = view;
  return (
    <SeoSection title={translate('seo.sitemap.options')} help={translate('seo.sitemap.optionsHelp')}>
      <div className="seo-card">
        {changefreq.kind === 'code' ? (
          <SeoChip label={`${translate('seo.sitemap.changefreq')}: ${translate('seo.sitemap.byCode')}`} help={translate('seo.note.siteComputedHelp')} />
        ) : (
          <FrequencyChoice
            value={changefreq.kind === 'value' ? changefreq.value : ''}
            disabled={!context.host.write}
            onChange={(value) => void sendSitemap(context, { op: 'option', name: 'changefreq', value })}
          />
        )}
        {priority.kind === 'code' ? undefined : (
          <PriorityChoice
            value={priority.kind === 'value' ? priority.value.toFixed(1) : ''}
            disabled={!context.host.write}
            onChange={(value) => void sendSitemap(context, { op: 'option', name: 'priority', value: value === undefined ? undefined : Number(value) })}
          />
        )}
      </div>
    </SeoSection>
  );
}

export function GeneratedSitemap({ context, view }: { readonly context: SitemapContext; readonly view: IntegrationView }) {
  const translate = useTranslate();
  const { host, state } = context;
  const connectable = state.setups.includes('sitemap-connect');
  const canConnect = connectable && host.code && host.write;
  const configWritable = state.codeFiles.some((file) => /astro\.config\./.test(file.file) && file.writable);
  const extraEditable = host.write && (view.extra === 'settings' || (view.extra === 'config' && host.code && configWritable));
  return (
    <>
      <div className="seo-chips">
        <SeoChip
          label={translate(view.accuracy === 'exact' ? 'seo.sitemap.exact' : 'seo.sitemap.estimate')}
          help={translate(view.accuracy === 'exact' ? 'seo.sitemap.exactHelp' : 'seo.sitemap.estimateHelp')}
        />
        {view.exclude === 'custom' && <SeoChip label={translate('seo.sitemap.byCode')} help={translate('seo.sitemap.byCodeHelp')} />}
        {view.custom.some((name) => name !== 'filter') && (
          <SeoChip label={translate('seo.sitemap.custom')} help={translate('seo.sitemap.customHelp', { names: view.custom.join(', ') })} />
        )}
        {view.exclude === 'connectable' && !canConnect && (
          <SeoChip label={translate('seo.sitemap.needsSetup')} help={translate('seo.sitemap.needsSetupHelp')} />
        )}
      </div>
      {canConnect && view.exclude !== 'ready' && (
        <div className="seo-card sitemap-connect">
          <SitemapSetupButton
            context={context}
            setup="sitemap-connect"
            label={translate(view.exclude === 'connectable' ? 'seo.sitemap.manage' : 'seo.sitemap.extra')}
            primary
          />
          <span className="seo-muted sitemap-connect-help">
            <InfoHint text={translate('seo.sitemap.manageHelp')} />
          </span>
        </div>
      )}
      <PageChoices context={context} view={view} />
      {view.extra !== 'code' && (extraEditable || view.extraUrls.length > 0) && (
        <SitemapAddresses
          title={translate('seo.sitemap.extra')}
          help={translate('seo.sitemap.extraHelp')}
          urls={view.extraUrls}
          change={
            extraEditable
              ? {
                  add: (url) => void sendSitemap(context, { op: 'addresses', add: [url], remove: [] }),
                  remove: (url) => void sendSitemap(context, { op: 'addresses', add: [], remove: [url] }),
                }
              : undefined
          }
        />
      )}
      <Options context={context} view={view} />
    </>
  );
}
