// The Hosting and add-ons group: what the screen shows but does not change, in the same rows as every other
// setting. How pages are built (each page picks its own in Page settings; the site's default is shown here with the
// same words), the hosting adapter with the host's mark, the add-ons as quiet chips with the way to Packages, the
// environment variables astro.config declares, and how many redirects it lists with the way to Redirects. An empty
// row says so in one quiet value, never a paragraph.
import type { ReadOnlySetting, SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { CodeInline } from '../../ui/CodeBlock';
import { BracesIcon } from '../../ui/Icons';
import { SettingsGroup } from '../../ui/settingsList/SettingsGroup';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import { SettingsAction, SettingsChip, SettingsIconAction, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { adapterIcon, SITE_HOSTING_ICONS } from './siteIcons';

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

export function SiteFacts({
  state,
  openCode,
  onRedirects,
  onPackages,
}: {
  readonly state: SiteSettingsState;
  readonly openCode: (() => void) | undefined;
  readonly onRedirects: () => void;
  readonly onPackages: () => void;
}) {
  const translate = useTranslate();
  const SectionIcon = SITE_HOSTING_ICONS.section;
  const OutputIcon = SITE_HOSTING_ICONS.output;
  const AdapterIcon = adapterIcon(state.adapter.kind === 'value' ? state.adapter.value : undefined);
  const IntegrationsIcon = SITE_HOSTING_ICONS.integrations;
  const EnvIcon = SITE_HOSTING_ICONS.env;
  const RedirectsIcon = SITE_HOSTING_ICONS.redirects;
  const env = state.envNames;
  return (
    <SettingsGroup id="hosting" icon={<SectionIcon size={14} />} title={translate('site.section.hosting')} help={translate('site.section.hostingHelp')}>
      <SettingsRow
        icon={<OutputIcon size={16} />}
        label={translate('site.facts.output')}
        help={translate('site.facts.outputHelp')}
        attributes={{ 'data-fact': 'output' }}
        control={<SettingsValue>{hostingText(translate, state.output)}</SettingsValue>}
      />
      <SettingsRow
        icon={<AdapterIcon size={16} />}
        label={translate('site.facts.adapter')}
        help={translate('site.facts.adapterHelp')}
        attributes={{ 'data-fact': 'adapter' }}
        control={
          <SettingsValue>
            {state.adapter.kind === 'value'
              ? state.adapter.value
              : state.adapter.kind === 'code'
                ? translate('site.setInCode')
                : translate('site.facts.noAdapter')}
          </SettingsValue>
        }
      />
      <SettingsRow
        icon={<IntegrationsIcon size={16} />}
        label={translate('site.facts.integrations')}
        help={translate('site.facts.integrationsHelp')}
        attributes={{ 'data-fact': 'integrations' }}
        control={
          <>
            {state.integrations.length === 0 && <SettingsValue>{translate('site.facts.noIntegrations')}</SettingsValue>}
            <SettingsAction label={translate('site.facts.openPackages')} attributes={{ 'data-open': 'packages' }} onClick={onPackages} />
          </>
        }
        {...(state.integrations.length === 0 && !state.integrationsByCode
          ? {}
          : {
              below: (
                <>
                  {state.integrations.map((integration, index) => (
                    <SettingsChip key={`${integration.name}:${index}`}>
                      <CodeInline text={integration.name} className="site-chip-code" />
                    </SettingsChip>
                  ))}
                  {state.integrationsByCode && (
                    <SettingsChip tone="warn" tip={translate('site.facts.someByCodeHelp')}>
                      {translate('site.facts.someByCode')}
                    </SettingsChip>
                  )}
                </>
              ),
            })}
      />
      <SettingsRow
        icon={<EnvIcon size={16} />}
        label={translate('site.facts.env')}
        help={translate('site.facts.envHelp')}
        attributes={{ 'data-fact': 'env' }}
        control={
          <>
            <SettingsValue>{envText(translate, env)}</SettingsValue>
            {env.kind !== 'none' && openCode !== undefined && (
              <SettingsIconAction label={translate('site.openCode')} icon={<BracesIcon size={12} />} presence="always" onClick={openCode} />
            )}
          </>
        }
        {...(env.kind === 'names' && env.names.length > 0
          ? {
              below: env.names.map((name) => (
                <SettingsChip key={name}>
                  <CodeInline text={name} className="site-chip-code" />
                </SettingsChip>
              )),
            }
          : {})}
      />
      <SettingsRow
        icon={<RedirectsIcon size={16} />}
        label={translate('site.facts.redirects')}
        help={translate('site.facts.redirectsHelp')}
        attributes={{ 'data-fact': 'redirects' }}
        control={
          <>
            <SettingsValue>{redirectsText(translate, state.redirectsCount)}</SettingsValue>
            <SettingsAction label={translate('site.facts.openRedirects')} attributes={{ 'data-open': 'redirects' }} onClick={onRedirects} />
          </>
        }
      />
    </SettingsGroup>
  );
}
