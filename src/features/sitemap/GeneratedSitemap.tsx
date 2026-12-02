// A sitemap an integration builds (@astrojs/sitemap): its pages are the main thing, each with whether it is
// listed and, when the setup lets editors choose safely, a hover action to leave it out or list it again. Files
// that make many pages are grouped under what they are made from. One quiet button, "Choose pages here", lets a
// site's pages be chosen here, only where that can be done without touching the site's own code (it adds a filter
// to astro.config that reads src/sitemap.settings.json, and says so in its tip); everything code decides stays read
// only, with why in a tip. Search engine hints sit under Advanced, folded, as flat rows, and only where they can be
// changed.
import { useMemo, useState } from 'react';
import type { IntegrationView } from '../../../shared/properties/seo/seoContract';
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon, ClockIcon, CloseIcon, StarIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { SitemapAddresses } from './SitemapAddresses';
import { confirmLeavingOut, sendSitemap, type SitemapContext } from './sitemapChanges';
import { FrequencyChoice, PriorityChoice } from './SitemapHints';
import { SitemapPages, type SitemapPagesProps } from './SitemapPages';
import { withFacts } from './sitemapFacts';
import { previewItems, resultUrls } from './sitemapRows';
import { SitemapSetupButton } from './SitemapStart';
import { coveringRule, folderRules, otherRules, pageRules, treeRows, type PageItem, type RuleChange } from './sitemapTree';

function configWritable(context: SitemapContext): boolean {
  return context.state.codeFiles.some((file) => /astro\.config\./.test(file.file) && file.writable);
}

function OtherRules({ context, rules, editable }: { readonly context: SitemapContext; readonly rules: readonly string[]; readonly editable: boolean }) {
  const translate = useTranslate();
  if (rules.length === 0) {
    return undefined;
  }
  return (
    <SeoSection title={translate('seo.sitemap.otherRules')}>
      <div className="seo-card seo-list">
        {rules.map((rule) => (
          <div className="seo-row" key={rule}>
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
        ))}
      </div>
    </SeoSection>
  );
}

// How often pages change and how important they are: folded, flat rows like the rest (icon and words, a compact
// choice at the end), and drawn only where they can be changed here.
function Advanced({ context, view }: { readonly context: SitemapContext; readonly view: IntegrationView }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const { changefreq, priority } = view;
  if (!context.host.code || !context.host.write || !configWritable(context)) {
    return undefined;
  }
  if (changefreq.kind === 'code' && priority.kind === 'code') {
    return undefined;
  }
  return (
    <section className="seo-section sitemap-advanced" aria-label={translate('seo.sitemap.advanced')} data-sitemap-advanced>
      <TipAnchor text={translate('seo.sitemap.optionsHelp')}>
        <button type="button" className="sitemap-disclosure" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
          {translate('seo.sitemap.advanced')}
        </button>
      </TipAnchor>
      {open && (
        <div className="sitemap-advanced-rows">
          {changefreq.kind !== 'code' && (
            <FrequencyChoice
              icon={<ClockIcon size={14} />}
              value={changefreq.kind === 'value' ? changefreq.value : ''}
              disabled={false}
              onChange={(value) => void sendSitemap(context, { op: 'option', name: 'changefreq', value })}
            />
          )}
          {priority.kind !== 'code' && (
            <PriorityChoice
              icon={<StarIcon size={14} />}
              value={priority.kind === 'value' ? priority.value.toFixed(1) : ''}
              disabled={false}
              onChange={(value) => void sendSitemap(context, { op: 'option', name: 'priority', value: value === undefined ? undefined : Number(value) })}
            />
          )}
        </div>
      )}
    </section>
  );
}

export function GeneratedSitemap({
  context,
  view,
  reply,
}: {
  readonly context: SitemapContext;
  readonly view: IntegrationView;
  readonly reply: GeneratedReply;
}) {
  const translate = useTranslate();
  const { host, state } = context;
  const facts = context.pages.facts;
  const items = useMemo(
    () =>
      withFacts(
        previewItems(translate, {
          view,
          site: state.site,
          routes: reply.routes,
          noindex: new Set(reply.noindex),
          built: resultUrls(reply.result ?? reply.lastBuild),
        }),
        facts,
      ),
    [translate, view, state.site, reply, facts],
  );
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
  // Choosing pages here adds a few lines to astro.config; offered only where that is safe.
  const canChoose = state.setups.includes('sitemap-connect') && host.code && host.write && view.exclude !== 'ready';
  const choosePages = canChoose ? (
    <TipAnchor text={translate('seo.sitemap.choosePagesHelp')}>
      <SitemapSetupButton context={context} setup="sitemap-connect" label={translate('seo.sitemap.choosePages')} quiet />
    </TipAnchor>
  ) : undefined;
  const extraEditable = host.write && (view.extra === 'settings' || (view.extra === 'config' && host.code && configWritable(context)));
  const removeAddress = (url: string): void => void sendSitemap(context, { op: 'addresses', add: [], remove: [url] });
  return (
    <>
      <SitemapPages
        items={items}
        base={state.base}
        choose={choose}
        facts={facts}
        openPage={context.pages.open}
        remove={extraEditable ? removeAddress : undefined}
        project={host.project}
        action={choosePages}
      />
      <OtherRules context={context} rules={otherRules(view.rules, treeRows(items, state.base))} editable={editable} />
      {view.extra !== 'code' && extraEditable && (
        // The addresses themselves are rows of the list above, with the link icon; here is only the field to add one.
        <SitemapAddresses
          title={translate('seo.sitemap.extra')}
          help={translate('seo.sitemap.extraHelp')}
          urls={[]}
          listed="in-pages"
          change={
            extraEditable
              ? {
                  add: (url) => void sendSitemap(context, { op: 'addresses', add: [url], remove: [] }),
                  remove: removeAddress,
                }
              : undefined
          }
        />
      )}
      <Advanced context={context} view={view} />
    </>
  );
}
