// "Sitemap settings" for a sitemap an integration builds (@astrojs/sitemap), in a dialog so the panel itself stays
// status, pages and a few actions. Everything here changes what the next build lists, and each part shows only
// where this site lets it be changed here:
//
//   - Which pages: the rules that leave pages out (each removable), "Choose pages here" where the setup allows it,
//     or, where the site's own code decides, that it does, with Open as code.
//   - Other addresses: a field for an address no page makes, and a picker of the project's pages it leaves out
//     (SitemapAddPage.tsx). A change that writes code opens "Review changes" first (useSitemapHiding.tsx).
//   - How often pages change and how important they are, as two compact choices.
//
// The picker works from the project's pages (the routes the host read); that list is only ever a set of choices
// here, never shown as the sitemap, which comes from a real build alone.
import { useScrolledSlice } from '../../ui/growingSlice';
import { useMemo, type ReactNode } from 'react';
import type { IntegrationView } from '../../../shared/properties/seo/seoContract';
import type { GeneratedReply } from '../../../shared/properties/seo/seoGenerated';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ClockIcon, CloseIcon, CodeIcon, StarIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { SitemapHelp } from './SitemapHelp';
import { SitemapAddPage } from './SitemapAddPage';
import { sendSitemap, type SitemapContext } from './sitemapChanges';
import { withFacts } from './sitemapFacts';
import { FrequencyChoice, PriorityChoice } from './SitemapHints';
import { previewItems, resultUrls } from './sitemapRows';
import { SitemapSetupButton } from './SitemapStart';
import { useReviewedSend, useSitemapHiding } from './useSitemapHiding';

function configWritable(context: SitemapContext): boolean {
  return context.state.codeFiles.some((file) => /astro\.config\./.test(file.file) && file.writable);
}

/** "Open as code": where the site's own code decides the list, the one way to change it. */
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
      <button type="button" className="seo-button sitemap-open-code" data-sitemap-open-code onClick={() => openFile(file)}>
        <CodeIcon size={12} />
        {translate('seo.sitemap.openCode')}
      </button>
    </TipAnchor>
  );
}

/** What the dialog can offer for this site; the panel's menu offers the dialog only when this is not empty. */
export function settingsParts(
  context: SitemapContext,
  view: IntegrationView,
): { readonly rules: boolean; readonly choose: boolean; readonly extra: boolean; readonly hints: boolean } {
  const { host, state } = context;
  const connects = view.extra === 'none' && state.setups.includes('sitemap-connect') && host.code;
  const extra = host.write && (view.extra === 'settings' || ((view.extra === 'config' || connects) && host.code && (connects || configWritable(context))));
  const hints = host.code && host.write && configWritable(context) && !(view.changefreq.kind === 'code' && view.priority.kind === 'code');
  const choose = state.setups.includes('sitemap-connect') && host.code && host.write && view.exclude === 'connectable';
  return { rules: view.rules.length > 0 || view.exclude === 'custom', choose, extra, hints };
}

export function hasSettings(context: SitemapContext, view: IntegrationView): boolean {
  const parts = settingsParts(context, view);
  return parts.rules || parts.choose || parts.extra || parts.hints;
}

function Rules({ context, view }: { readonly context: SitemapContext; readonly view: IntegrationView }) {
  const translate = useTranslate();
  const editable = view.exclude === 'ready' && context.host.write;
  if (view.exclude === 'custom') {
    return (
      <SeoSection title={translate('sitemapPanel.settings.pages')} help={translate('seo.sitemap.why.code')}>
        <div className="sitemap-settings-line">
          <span className="seo-muted">{translate('seo.sitemap.byCodeHelp')}</span>
          <OpenAsCode context={context} />
        </div>
      </SeoSection>
    );
  }
  if (view.rules.length === 0) {
    return undefined;
  }
  return (
    <SeoSection title={translate('sitemapPanel.settings.pages')} help={translate('sitemapPanel.help.rules')}>
      <GrowingSettingsRows
        values={view.rules}
        row={(rule) => (
          <div className="seo-row sitemap-settings-row" key={rule} data-sitemap-rule={rule}>
            <span className="seo-row-name">
              <span className="seo-row-text" dir="ltr">
                {rule}
              </span>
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
        )}
      />
    </SeoSection>
  );
}

const SETTINGS_ROWS_BATCH = 200;

/** A settings list of any length, drawn a batch at a time as the dialog is scrolled to it. */
function GrowingSettingsRows(props: {
  readonly values: readonly string[];
  readonly marker?: { readonly 'data-sitemap-extra-list': true };
  readonly row: (value: string) => ReactNode;
}) {
  const { shown, more, sentinelRef } = useScrolledSlice('settings', props.values.length, SETTINGS_ROWS_BATCH);
  return (
    <div className="sitemap-settings-rows" {...props.marker}>
      {props.values.slice(0, shown).map(props.row)}
      {more && <div ref={sentinelRef} aria-hidden="true" />}
    </div>
  );
}

function Hints({ context, view }: { readonly context: SitemapContext; readonly view: IntegrationView }) {
  const translate = useTranslate();
  const { changefreq, priority } = view;
  return (
    <SeoSection title={translate('seo.sitemap.advanced')} help={translate('seo.sitemap.optionsHelp')}>
      <div className="sitemap-settings-rows">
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
    </SeoSection>
  );
}

function SettingsBody({ context, view, reply }: { readonly context: SitemapContext; readonly view: IntegrationView; readonly reply: GeneratedReply }) {
  const translate = useTranslate();
  const { state } = context;
  const facts = context.pages.facts;
  // The project's pages, as choices for the picker only: never drawn as the sitemap.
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
  const parts = settingsParts(context, view);
  const review = view.extra !== 'settings';
  const listed = items.flatMap((item) => (item.kind === 'page' ? [item.url] : []));
  return (
    <>
      <Rules context={context} view={view} />
      {parts.choose && (
        <SeoSection title={translate('seo.sitemap.choosePages')} help={translate('seo.sitemap.choosePagesHelp')}>
          <SitemapSetupButton context={context} setup="sitemap-connect" label={translate('seo.sitemap.choosePages')} />
        </SeoSection>
      )}
      {parts.extra && (
        <SitemapAddPage
          items={items}
          site={state.site}
          listed={listed}
          hide={hiding.tool}
          onAdd={(url) => void reviewed.send({ op: 'addresses', add: [url], remove: [] }, { review })}
        />
      )}
      {view.extraUrls.length > 0 && parts.extra && (
        <GrowingSettingsRows
          values={view.extraUrls}
          marker={{ 'data-sitemap-extra-list': true }}
          row={(url) => (
            <div className="seo-row sitemap-settings-row" key={url}>
              <span className="seo-row-name">
                <span className="seo-row-text" dir="ltr">
                  {url}
                </span>
              </span>
              <button
                type="button"
                className="seo-icon-button"
                aria-label={translate('seo.remove', { name: url })}
                onClick={() => void reviewed.send({ op: 'addresses', add: [], remove: [url] }, { review })}
              >
                <CloseIcon size={12} />
              </button>
            </div>
          )}
        />
      )}
      {parts.hints && <Hints context={context} view={view} />}
      {hiding.dialog}
      {reviewed.dialog}
    </>
  );
}

/** The dialog itself; `reply` is the host's last answer, which carries the project's routes for the picker. */
export function SitemapSettingsDialog(props: {
  readonly context: SitemapContext;
  readonly view: IntegrationView;
  readonly reply: GeneratedReply;
  readonly onClose: () => void;
}): ReactNode {
  const translate = useTranslate();
  const title = translate('sitemapPanel.settings.title');
  return (
    <Popup className="modal sitemap-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header sitemap-dialog-head">
            {title}
            <SitemapHelp text={translate('sitemapPanel.help.settings')} topic="settings" />
          </div>
          <div className="modal-body sitemap-dialog-body" data-sitemap-settings>
            <SettingsBody context={props.context} view={props.view} reply={props.reply} />
          </div>
          <div className="modal-footer">
            <button type="button" className="primary" onClick={close}>
              {translate('sitemapPanel.dialog.done')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
