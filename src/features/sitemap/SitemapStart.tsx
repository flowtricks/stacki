// Setting a sitemap up: the two ways to start, and the button that runs a setup step. Anything that installs a
// package or changes astro.config says what it will do and waits for a yes.
import { useState } from 'react';
import type { SeoSetup } from '../../../shared/properties/seo/seoContract';
import { setupNeedsCode } from '../../../shared/properties/seo/seoContract';
import { webAddress } from '../../../shared/properties/seo/seoValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { EmptyState } from '../../ui/EmptyState';
import InfoHint from '../../ui/InfoHint';
import { LoaderDots } from '../../ui/LoaderDots';
import { parsedOrToast } from '../../ui/seo/SeoAddField';
import { centralIcon } from '../../ui/central/CentralIcon';
import { listMenu as centralList } from '../../ui/central/centralGeometry';
import type { SitemapContext } from './sitemapChanges';

export const SitemapIcon = centralIcon(centralList);

export function SitemapSetupButton(props: {
  readonly context: SitemapContext;
  readonly setup: SeoSetup;
  readonly label: string;
  readonly primary?: boolean;
  /** A small secondary button beside a section's title, not a wide one. */
  readonly quiet?: boolean;
  /** The site address typed for a project whose config has none; undefined refuses with a toast. */
  readonly site?: () => string | undefined;
}) {
  const translate = useTranslate();
  const { context, setup } = props;
  const [running, setRunning] = useState(false);
  const start = async (): Promise<void> => {
    const needsSite = props.site !== undefined && context.state.site === undefined;
    const site = needsSite ? props.site?.() : undefined;
    if (needsSite && site === undefined) {
      return;
    }
    if (setupNeedsCode(setup)) {
      const installs = setup === 'sitemap-install' && !context.state.notes.some((note) => note.code === 'not-enabled');
      const answer = await confirmDialog({
        title: translate('seo.sitemap.setup.title'),
        body: translate(installs ? 'seo.sitemap.setup.install' : 'seo.sitemap.setup.config'),
        confirmLabel: translate('seo.sitemap.setup.confirm'),
        cancelLabel: translate('seo.cancel'),
      });
      if (answer !== true) {
        return;
      }
    }
    setRunning(true);
    await context.editor.run((current) => context.host.setUp({ target: 'sitemap', setup, revision: current.revision, site }));
    setRunning(false);
  };
  return (
    <button
      type="button"
      className={props.quiet === true ? 'seo-button seo-quiet-button' : props.primary === true ? 'primary seo-wide-button' : 'seo-wide-button'}
      data-sitemap-setup={setup}
      disabled={running || context.editor.busy}
      onClick={() => void start()}
    >
      {props.label}
      {running && <LoaderDots label={props.label} />}
    </button>
  );
}

export function SitemapStart({ context }: { readonly context: SitemapContext }) {
  const translate = useTranslate();
  const { host, state } = context;
  const [address, setAddress] = useState('');
  const automatic = state.setups.includes('sitemap-install') && host.code && host.write;
  const list = state.setups.includes('sitemap-file') && host.write;
  const typed = (): string | undefined => parsedOrToast(address, translate(address.trim() === '' ? 'seo.error.siteRequired' : 'seo.input.address'), webAddress);
  return (
    <>
      <EmptyState
        icon={<SitemapIcon size={18} />}
        title={translate('seo.sitemap.none.title')}
        action={<InfoHint text={translate('seo.sitemap.none.body')} />}
      />
      {(automatic || list) && state.site === undefined && (
        <label className="sitemap-site">
          <span className="seo-muted">{translate('seo.sitemap.site')}</span>
          <input
            type="text"
            inputMode="url"
            value={address}
            placeholder={translate('seo.sitemap.sitePlaceholder')}
            spellCheck={false}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
      )}
      {automatic && (
        <div className="sitemap-start-choice">
          <SitemapSetupButton context={context} setup="sitemap-install" label={translate('seo.sitemap.setUpAuto')} primary site={typed} />
          <InfoHint text={translate('seo.sitemap.setUpAutoHelp')} />
        </div>
      )}
      {list && (
        <div className="sitemap-start-choice">
          <SitemapSetupButton context={context} setup="sitemap-file" label={translate('seo.sitemap.setUpFile')} primary={!automatic} site={typed} />
          <InfoHint text={translate('seo.sitemap.setUpFileHelp')} />
        </div>
      )}
    </>
  );
}
