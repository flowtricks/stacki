// The Site settings screen (Settings > Site): the safe, common parts of astro.config as a designer sees them,
// grouped by what they do. Each group is a quiet heading with an icon over one list of compact rows (icon, label,
// control), so the screen reads as a few calm lists rather than a card per setting (docs/site-settings-screen.md).
// Each setting is not set (Astro's default shows), written plainly (editable), or set by code (read-only, with a way
// to the file); nothing Stacki cannot read is ever rewritten. A change is reviewed before it is saved, and one undo
// reverses it. The `{}` switch shows astro.config itself.
import {
  SITE_SECTIONS,
  SITE_FIELDS,
  type SiteFieldView,
  type SiteSection,
  type SiteSettingsState,
} from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { SiteSettingsHost } from '../../lib/siteSettingsHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { globe as centralGlobe } from '../../ui/central/centralGeometry';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { BracesIcon } from '../../ui/Icons';
import { SeoSkeleton } from '../../ui/seo/SeoFrame';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { SettingsGroup } from '../../ui/settingsList/SettingsGroup';
import { SettingsChip } from '../../ui/settingsList/SettingsRowParts';
import { SourceCodeView } from '../../ui/settingsSource/SourceCodeView';
import { SiteAllOptions } from './SiteAllOptions';
import { SiteFacts } from './SiteFacts';
import { SiteField } from './SiteField';
import { SITE_SECTION_ICONS } from './siteIcons';
import { SiteLanguages } from './SiteLanguages';
import { SiteReviewDialog } from './SiteReview';
import { SITE_BLOCK_KEYS, SITE_ERROR_KEYS, SITE_SECTION_KEYS } from './siteSettingsText';
import { SiteSource } from './SiteSource';
import { useSiteSettings } from './useSiteSettings';
import './siteSettings.css';

const GlobeIcon = centralIcon(centralGlobe);

function lookChips(translate: Translator, state: SiteSettingsState, host: SiteSettingsHost): readonly { readonly label: string; readonly help: string }[] {
  const chips: { label: string; help: string }[] = [];
  if (state.block !== undefined) {
    const keys = SITE_BLOCK_KEYS[state.block];
    chips.push({ label: translate(keys.label), help: translate(keys.help, { version: state.astroVersion ?? '' }) });
  }
  if (host.access.kind === 'look') {
    chips.push({ label: translate('site.lookOnly'), help: translate('site.lookOnlyHelp') });
  }
  return chips;
}

function sectionFields(fields: readonly SiteFieldView[], section: SiteSection): readonly SiteFieldView[] {
  return fields.filter((view) => SITE_FIELDS[view.field].section === section);
}

export default function SiteSettingsScreen({ host, notify }: { readonly host: SiteSettingsHost; readonly notify: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useSiteSettings(host);
  const code = useCodeToggle();
  if (screen.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (screen.load.kind === 'failed') {
    return (
      <EmptyState
        icon={<GlobeIcon size={18} />}
        title={translate('site.loadFailed')}
        action={
          <button type="button" onClick={screen.reload}>
            {translate('site.retry')}
          </button>
        }
      />
    );
  }
  const state = screen.load.state;
  const editable = host.access.kind === 'change' && state.block === undefined;
  const configFile = state.configFile;
  const openCode = host.openFile === undefined || configFile === undefined || host.access.kind === 'look' ? undefined : () => host.openFile?.(configFile);
  const showCode = code.on && host.access.kind === 'change' && configFile !== undefined;
  return (
    <div className="seo site-screen" data-site-screen="">
      <div className="seo-head">
        <div className="seo-head-row">
          <SiteSource configFile={configFile} />
          {host.access.kind === 'change' && configFile !== undefined && (
            <button
              type="button"
              className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
              aria-pressed={code.on}
              aria-label={translate('seo.code.show')}
              title={translate(code.on ? 'seo.code.hide' : 'seo.code.show')}
              onClick={code.toggle}
            >
              <BracesIcon size={13} />
            </button>
          )}
        </div>
        <div className="seo-chips site-chips">
          {state.astroVersion !== undefined && (
            <SettingsChip tip={translate('site.astroVersionHelp')}>{translate('site.astroVersion', { version: state.astroVersion })}</SettingsChip>
          )}
          {lookChips(translate, state, host).map((chip) => (
            <SettingsChip key={chip.label} tone="warn" tip={chip.help}>
              {chip.label}
            </SettingsChip>
          ))}
        </div>
      </div>
      {showCode ? (
        <SourceCodeView
          revision={state.revision}
          onDirtyChange={code.onDirtyChange}
          read={async () => {
            const read = await host.readSource();
            if (!read.ok) {
              reportErrorToast(translate(SITE_ERROR_KEYS[read.error.code]));
              return undefined;
            }
            return read.value;
          }}
          save={(revision, text) => screen.run(() => host.saveSource({ revision, text }))}
        />
      ) : (
        <>
          {SITE_SECTIONS.map((section) => {
            const SectionIcon = SITE_SECTION_ICONS[section];
            return (
              <SettingsGroup
                key={section}
                id={section}
                icon={<SectionIcon size={14} />}
                title={translate(SITE_SECTION_KEYS[section].label)}
                help={translate(SITE_SECTION_KEYS[section].help)}
              >
                {section === 'languages' ? (
                  <SiteLanguages fields={sectionFields(state.fields, section)} editable={editable} propose={screen.propose} openCode={openCode} />
                ) : (
                  sectionFields(state.fields, section).map((view) => (
                    <SiteField key={view.field} view={view} editable={editable} propose={screen.propose} openCode={openCode} />
                  ))
                )}
              </SettingsGroup>
            );
          })}
          <SiteFacts state={state} openCode={openCode} onRedirects={() => host.openView('redirects')} onPackages={() => host.openView('packages')} />
          {host.openConfig !== undefined && <SiteAllOptions onOpen={host.openConfig} />}
        </>
      )}
      <SiteReviewDialog
        review={screen.review}
        onCancel={screen.cancel}
        onSave={async () => {
          const written = await screen.save();
          if (written) {
            notify(translate('site.saved'));
          }
          return written;
        }}
      />
    </div>
  );
}
