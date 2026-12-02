// What the screen shows but does not change: how the site is hosted (changing it belongs to publishing), its
// adapter, its add-ons by package name (added and removed on the Packages screen, linked here), the environment
// variables it declares, and how many redirects astro.config lists, with the way to the Redirects screen.
import type { ReadOnlySetting, SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { CodeInline } from '../../ui/CodeBlock';
import { SeoChip, SeoSection } from '../../ui/seo/SeoFrame';

function settingText(translate: Translator, setting: ReadOnlySetting, unset: string): string {
  switch (setting.kind) {
    case 'unset':
      return unset;
    case 'code':
      return translate('site.setInCode');
    case 'value':
      return setting.value;
    default: {
      const exhaustive: never = setting;
      return exhaustive;
    }
  }
}

function hostingText(translate: Translator, output: ReadOnlySetting): string {
  if (output.kind === 'value' && output.value === 'server') {
    return translate('site.facts.server');
  }
  if (output.kind === 'code') {
    return translate('site.setInCode');
  }
  return translate('site.facts.static');
}

export function SiteFacts({
  state,
  onRedirects,
  onPackages,
}: {
  readonly state: SiteSettingsState;
  readonly onRedirects: () => void;
  readonly onPackages: () => void;
}) {
  const translate = useTranslate();
  const env = state.envNames;
  return (
    <SeoSection title={translate('site.section.hosting')} help={translate('site.section.hostingHelp')}>
      <div className="seo-list">
        <div className="seo-row site-fact" data-fact="output">
          <span className="seo-row-name">{translate('site.facts.output')}</span>
          <span className="seo-muted">{hostingText(translate, state.output)}</span>
        </div>
        <div className="seo-row site-fact" data-fact="adapter">
          <span className="seo-row-name">{translate('site.facts.adapter')}</span>
          <span className="seo-muted seo-row-text">{settingText(translate, state.adapter, translate('site.facts.noAdapter'))}</span>
        </div>
        <div className="site-fact site-fact-list" data-fact="integrations">
          <span className="seo-row-name">
            {translate('site.facts.integrations')}
            {state.integrationsByCode && <SeoChip label={translate('site.facts.someByCode')} help={translate('site.facts.someByCodeHelp')} />}
          </span>
          {state.integrations.length === 0 ? (
            <span className="seo-muted">{translate('site.facts.noIntegrations')}</span>
          ) : (
            <div className="site-tags">
              {state.integrations.map((integration, index) => (
                <CodeInline key={`${integration.name}:${index}`} text={integration.name} className="site-tag" />
              ))}
            </div>
          )}
          <button type="button" className="site-link" data-open="packages" onClick={onPackages}>
            {translate('site.facts.openPackages')}
          </button>
        </div>
        <div className="site-fact site-fact-list" data-fact="env">
          <span className="seo-row-name">{translate('site.facts.env')}</span>
          {env.kind === 'names' && env.names.length > 0 ? (
            <div className="site-tags">
              {env.names.map((name) => (
                <CodeInline key={name} text={name} className="site-tag" />
              ))}
            </div>
          ) : (
            <span className="seo-muted">{env.kind === 'code' ? translate('site.setInCode') : translate('site.facts.noEnv')}</span>
          )}
        </div>
        <div className="seo-row site-fact" data-fact="redirects">
          <span className="seo-row-name">{translate('site.facts.redirects')}</span>
          <span className="seo-muted">
            {state.redirectsCount === undefined
              ? translate('site.facts.noRedirects')
              : state.redirectsCount < 0
                ? translate('site.setInCode')
                : translate('site.facts.redirectCount', { count: state.redirectsCount })}
          </span>
          <button type="button" className="site-link" onClick={onRedirects}>
            {translate('site.facts.openRedirects')}
          </button>
        </div>
      </div>
    </SeoSection>
  );
}
