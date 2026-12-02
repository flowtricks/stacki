// A sitemap an integration builds (@astrojs/sitemap): its pages are the main thing, each with whether it is
// listed and a hover action to hide it from the sitemap or show it again, for a page, a folder or a whole content
// group (useSitemapHiding.tsx says what each one writes, in its tip, for how this site hides pages). Files that make
// many pages are grouped under what they are made from. Where the site's own code decides, the actions are off with
// the reason, and "Open as code" sits beside the heading. "Other addresses" adds a page by its address or picks one
// the sitemap leaves out (SitemapAddPage.tsx). Search engine hints sit under Advanced, folded, as flat rows, and only
// where they can be changed.
import { useMemo, useState } from 'react';
import type { IntegrationView } from '../../../shared/properties/seo/seoContract';
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon, ClockIcon, CloseIcon, CodeIcon, StarIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { reportErrorToast } from '../../ui/errorNotices';
import { sitemapAddress } from './sitemapAddress';
import { REFUSAL_KEYS, SitemapAddPage } from './SitemapAddPage';
import { sendSitemap, type SitemapContext } from './sitemapChanges';
import { FrequencyChoice, PriorityChoice } from './SitemapHints';
import { SitemapPages } from './SitemapPages';
import { withFacts } from './sitemapFacts';
import { previewItems, resultUrls } from './sitemapRows';
import { SitemapSetupButton } from './SitemapStart';
import { otherRules, treeRows } from './sitemapTree';
import { useReviewedSend, useSitemapHiding } from './useSitemapHiding';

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

/** "Open as code": where the site's own code decides the list, the one way to change it, beside the heading. */
export function OpenAsCode({ context }: { readonly context: SitemapContext }) {
  const translate = useTranslate();
  const { host, state } = context;
  const file = state.sources.find((source) => source.kind === 'endpoint' || source.kind === 'integration')?.file;
  const openFile = host.openFile;
  if (!host.code || openFile === undefined || file === undefined) {
    return undefined;
  }
  return (
    <TipAnchor text={translate('seo.sitemap.openCodeHelp', { file })}>
      <button type="button" className="sitemap-names" data-sitemap-open-code onClick={() => openFile(file)}>
        <CodeIcon size={12} />
        {translate('seo.sitemap.openCode')}
      </button>
    </TipAnchor>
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
  const hiding = useSitemapHiding(context, { view, items });
  const reviewed = useReviewedSend(context);
  const editable = view.exclude === 'ready' && host.write;
  // Choosing pages here adds a few lines to astro.config; offered only where that is safe.
  const canChoose = state.setups.includes('sitemap-connect') && host.code && host.write && view.exclude === 'connectable';
  const choosePages = canChoose ? (
    <TipAnchor text={translate('seo.sitemap.choosePagesHelp')}>
      <SitemapSetupButton context={context} setup="sitemap-connect" label={translate('seo.sitemap.choosePages')} quiet />
    </TipAnchor>
  ) : view.exclude === 'custom' ? (
    <OpenAsCode context={context} />
  ) : undefined;
  // Where the addresses are kept decides whether a change is data (the settings file) or code, reviewed first.
  const connects = view.extra === 'none' && state.setups.includes('sitemap-connect') && host.code;
  const extraEditable =
    host.write && (view.extra === 'settings' || ((view.extra === 'config' || connects) && host.code && (connects || configWritable(context))));
  const review = view.extra !== 'settings';
  const sendAddresses = (add: readonly string[], remove: readonly string[]): void => void reviewed.send({ op: 'addresses', add, remove }, { review });
  const listed = items.flatMap((item) => (item.kind === 'page' ? [item.url] : []));
  const editAddress = (url: string, typed: string): void => {
    const parsed = sitemapAddress(typed, { site: state.site, listed: listed.filter((each) => each !== url) });
    if (!parsed.ok) {
      reportErrorToast(translate(REFUSAL_KEYS[parsed.error]));
      return;
    }
    sendAddresses([parsed.value], [url]);
  };
  return (
    <>
      <SitemapPages
        items={items}
        base={state.base}
        choose={undefined}
        hide={hiding.tool}
        edit={extraEditable ? editAddress : undefined}
        facts={facts}
        openPage={context.pages.open}
        remove={extraEditable ? (url) => sendAddresses([], [url]) : undefined}
        project={host.project}
        action={choosePages}
      />
      {/* A list the site keeps in its code may name pages for other reasons (an error page): those are the site's own. */}
      {view.exclude === 'ready' && <OtherRules context={context} rules={otherRules(view.rules, treeRows(items, state.base))} editable={editable} />}
      {extraEditable && (
        // The addresses themselves are rows of the list above, with the link icon; here are the ways to add one.
        <SitemapAddPage items={items} site={state.site} listed={listed} hide={hiding.tool} onAdd={(url) => sendAddresses([url], [])} />
      )}
      <Advanced context={context} view={view} />
      {hiding.dialog}
      {reviewed.dialog}
    </>
  );
}
