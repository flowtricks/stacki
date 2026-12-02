// The rows of the Hosting and add-ons group: what the screen shows but does not change, in the same plain rows as
// every setting, each value read-only in the control's place. How pages are built (each page picks its own in Page
// settings; the site's default is shown with the same words), the hosting adapter with the host's mark, the add-ons
// with the way to Packages, the environment variables astro.config declares, and how many redirects it lists with
// the way to Redirects. Ways on are small text actions at the end of the label's line; `{}` to the file sits at the
// value's end. An empty row is one quiet value, never a paragraph.
import type { ReactNode } from 'react';
import type { ReadOnlySetting, SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { useOpenSetting } from '../../ui/settingTrace/useOpenSetting';
import { BracesIcon } from '../../ui/Icons';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { SettingsAction, SettingsChip, SettingsIconAction, SettingsReadOnly, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { adapterIcon } from './siteIcons';

export type SiteFact = 'output' | 'adapter' | 'integrations' | 'env' | 'redirects';

export const SITE_FACT_KEYS: Readonly<Record<SiteFact, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  output: { label: 'site.facts.output', help: 'site.facts.outputHelp' },
  adapter: { label: 'site.facts.adapter', help: 'site.facts.adapterHelp' },
  integrations: { label: 'site.facts.integrations', help: 'site.facts.integrationsHelp' },
  env: { label: 'site.facts.env', help: 'site.facts.envHelp' },
  redirects: { label: 'site.facts.redirects', help: 'site.facts.redirectsHelp' },
};
export const SITE_FACTS: readonly SiteFact[] = ['output', 'adapter', 'integrations', 'env', 'redirects'];

/** The site's build mode in the words Page settings uses for a page's own mode. */
function hostingText(translate: Translator, output: ReadOnlySetting): string {
  switch (output.kind) {
    case 'code':
      return translate('site.setInCode');
    case 'value':
      return output.value === 'server' ? translate('pages.rendering.server') : translate('pages.rendering.static');
    case 'unset':
      return translate('pages.rendering.static');
    default: {
      const exhaustive: never = output;
      return exhaustive;
    }
  }
}

function redirectsText(translate: Translator, count: number | undefined): string {
  if (count === undefined) {
    return translate('site.facts.noRedirects');
  }
  return count < 0 ? translate('site.setInCode') : translate('site.facts.redirectCount', { count });
}

function envText(translate: Translator, env: SiteSettingsState['envNames']): string {
  switch (env.kind) {
    case 'none':
      return translate('site.facts.noEnv');
    case 'code':
      return translate('site.setInCode');
    case 'names':
      return env.names.length === 0 ? translate('site.facts.noEnv') : translate('site.facts.envCount', { count: env.names.length });
    default: {
      const exhaustive: never = env;
      return exhaustive;
    }
  }
}

function adapterValue(translate: Translator, adapter: ReadOnlySetting): ReactNode {
  switch (adapter.kind) {
    case 'value': {
      const Mark = adapterIcon(adapter.value);
      return (
        <SettingsReadOnly tone="code" lead={<Mark size={14} />}>
          {adapter.value}
        </SettingsReadOnly>
      );
    }
    case 'code':
      return <SettingsReadOnly tone="quiet">{translate('site.setInCode')}</SettingsReadOnly>;
    case 'unset':
      return <SettingsReadOnly tone="quiet">{translate('site.facts.noAdapter')}</SettingsReadOnly>;
    default: {
      const exhaustive: never = adapter;
      return exhaustive;
    }
  }
}

export function SiteFacts({
  state,
  openCode,
  shown,
  onRedirects,
  onPackages,
}: {
  readonly state: SiteSettingsState;
  readonly openCode: (() => void) | undefined;
  /** Whether a row stays under the screen's search and filter. */
  readonly shown: (fact: SiteFact) => boolean;
  readonly onRedirects: () => void;
  readonly onPackages: () => void;
}) {
  const translate = useTranslate();
  const row = (fact: SiteFact) => ({
    label: translate(SITE_FACT_KEYS[fact].label),
    help: translate(SITE_FACT_KEYS[fact].help),
    attributes: { 'data-fact': fact },
  });
  const env = state.envNames;
  const openSetting = useOpenSetting();
  // The environment schema's own lines in astro.config, not the top of the file.
  const openFile =
    openCode === undefined ? undefined : (
      <SettingsIconAction
        label={translate('site.openCode')}
        icon={<BracesIcon size={12} />}
        presence="always"
        onClick={() => openSetting(['env', 'schema'], openCode)}
      />
    );
  return (
    <>
      {shown('output') && (
        <SettingsRow
          {...row('output')}
          control={<SettingsReadOnly tone={state.output.kind === 'code' ? 'quiet' : 'text'}>{hostingText(translate, state.output)}</SettingsReadOnly>}
        />
      )}
      {shown('adapter') && <SettingsRow {...row('adapter')} control={adapterValue(translate, state.adapter)} />}
      {shown('integrations') && (
        <SettingsRow
          {...row('integrations')}
          actions={<SettingsAction label={translate('site.facts.openPackages')} attributes={{ 'data-open': 'packages' }} onClick={onPackages} />}
          control={
            <SettingsReadOnly tone={state.integrations.length === 0 ? 'quiet' : 'code'}>
              {state.integrations.length === 0 ? translate('site.facts.noIntegrations') : state.integrations.map((integration) => integration.name).join(', ')}
            </SettingsReadOnly>
          }
          below={
            state.integrationsByCode ? (
              <SettingsChip tone="warn" tip={translate('site.facts.someByCodeHelp')}>
                {translate('site.facts.someByCode')}
              </SettingsChip>
            ) : undefined
          }
        />
      )}
      {shown('env') && (
        <SettingsRow
          {...row('env')}
          control={
            <SettingsReadOnly tone={env.kind === 'names' && env.names.length > 0 ? 'code' : 'quiet'} end={env.kind === 'none' ? undefined : openFile}>
              {env.kind === 'names' && env.names.length > 0 ? env.names.join(', ') : envText(translate, env)}
            </SettingsReadOnly>
          }
          below={env.kind === 'names' && env.names.length > 0 ? <SettingsValue>{envText(translate, env)}</SettingsValue> : undefined}
        />
      )}
      {shown('redirects') && (
        <SettingsRow
          {...row('redirects')}
          actions={<SettingsAction label={translate('site.facts.openRedirects')} attributes={{ 'data-open': 'redirects' }} onClick={onRedirects} />}
          control={
            <SettingsReadOnly tone={state.redirectsCount === undefined ? 'quiet' : 'text'}>{redirectsText(translate, state.redirectsCount)}</SettingsReadOnly>
          }
        />
      )}
    </>
  );
}
