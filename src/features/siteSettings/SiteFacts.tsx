// The rows of the Hosting and add-ons group, in the same plain rows as every setting. The hosting mode and the
// adapter are changed here, after a review (hosting/HostingRows.tsx), and so are the add-ons' options
// (integrations/AddOnsRow.tsx; installing one stays in Packages). The rest is shown, not changed: the environment
// variables astro.config declares, and how many redirects it lists with the way to Redirects. Ways on are small text actions at the end of the label's line; `{}` to the file
// sits at the value's end. An empty row is one quiet value, never a paragraph.
import type { SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';
import { useOpenSetting } from '../../ui/settingTrace/useOpenSetting';
import { BracesIcon } from '../../ui/Icons';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { SettingsAction, SettingsIconAction, SettingsReadOnly, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import type { SiteHostingHost } from '../../lib/siteHostingHost';
import { HostingRows } from './hosting/HostingRows';
import { AddOnsRow } from './integrations/AddOnsRow';
import type { SiteIntegrationsHost } from '../../lib/siteIntegrationsHost';

export type SiteFact = 'output' | 'adapter' | 'integrations' | 'env' | 'redirects';

export const SITE_FACT_KEYS: Readonly<Record<SiteFact, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  output: { label: 'site.facts.output', help: 'site.facts.outputHelp' },
  adapter: { label: 'site.facts.adapter', help: 'site.facts.adapterHelp' },
  integrations: { label: 'site.facts.integrations', help: 'site.facts.integrationsHelp' },
  env: { label: 'site.facts.env', help: 'site.facts.envHelp' },
  redirects: { label: 'site.facts.redirects', help: 'site.facts.redirectsHelp' },
};
export const SITE_FACTS: readonly SiteFact[] = ['output', 'adapter', 'integrations', 'env', 'redirects'];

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

export function SiteFacts({
  state,
  openCode,
  shown,
  onRedirects,
  onPackages,
  hosting,
  integrations,
  lock,
}: {
  readonly state: SiteSettingsState;
  readonly hosting: SiteHostingHost | undefined;
  readonly integrations: SiteIntegrationsHost | undefined;
  /** Why the screen writes nothing; undefined when it may. */
  readonly lock: string | undefined;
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
      <HostingRows
        state={state}
        hosting={hosting}
        lock={lock}
        openCode={openCode}
        output={shown('output') ? row('output') : undefined}
        adapter={shown('adapter') ? row('adapter') : undefined}
      />
      {shown('integrations') && <AddOnsRow row={row('integrations')} state={state} host={integrations} lock={lock} onPackages={onPackages} />}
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
