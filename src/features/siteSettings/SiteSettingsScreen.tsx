// The Site settings screen (Settings > Site): the safe, common parts of astro.config as a designer sees them. One
// header line (the file, the `{}` view of all of it), a search with a "Changed" filter, then three plain groups by
// how often they are needed: Basics, More options (folded) and Hosting and add-ons (folded). Every row
// has one layout: label over a full-width control in a narrow panel, two aligned columns in a wide one
// (docs/site-settings-screen.md). Each setting is not set (Astro's default in effect), written plainly (editable,
// marked changed), or set by code (read-only, with a way to the file); nothing Stacki cannot read is ever
// rewritten. A change is reviewed before it is saved, and one undo reverses it.
import { useState } from 'react';
import type { SiteSettingsState } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import type { SiteSettingsHost } from '../../lib/siteSettingsHost';
import { SettingTraceStamp } from '../../lib/settingTraceHost';
import { centralIcon } from '../../ui/central/CentralIcon';
import { globe as centralGlobe } from '../../ui/central/centralGeometry';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { SeoSkeleton } from '../../ui/seo/SeoFrame';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { settingsQueryOf, SettingsQueryProvider } from '../../ui/settingsList/settingsQuery';
import { SourceCodeView } from '../../ui/settingsSource/SourceCodeView';
import { SiteAllOptions } from './SiteAllOptions';
import { SiteFilters } from './SiteFilters';
import { useSiteFolds } from './siteFolds';
import { SiteGroups } from './SiteGroups';
import { changedCount } from './siteLayout';
import { SiteReviewDialog } from './SiteReview';
import { SITE_BLOCK_KEYS, SITE_ERROR_KEYS } from './siteSettingsText';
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

/** Why nothing on the screen may be written, in the words its header chip uses; undefined when it may. */
function lockOf(translate: Translator, state: SiteSettingsState, host: SiteSettingsHost): string | undefined {
  if (state.block !== undefined) {
    return translate(SITE_BLOCK_KEYS[state.block].help, { version: state.astroVersion ?? '' });
  }
  return host.access.kind === 'look' ? translate('site.lookOnlyHelp') : undefined;
}

export default function SiteSettingsScreen({ host, notify }: { readonly host: SiteSettingsHost; readonly notify: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useSiteSettings(host);
  const code = useCodeToggle();
  const folds = useSiteFolds(host.project);
  const [search, setSearch] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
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
  const codeView = host.access.kind === 'change' && configFile !== undefined;
  const showCode = code.on && codeView;
  const changedTotal = changedCount(state.fields);
  const query = settingsQueryOf(search);
  return (
    <div className="seo site-screen" data-site-screen="">
      <SiteSource
        configFile={configFile}
        astroVersion={state.astroVersion}
        warnings={lookChips(translate, state, host)}
        openCode={openCode}
        code={codeView ? { on: code.on, toggle: code.toggle } : undefined}
      />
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
        <SettingTraceStamp.Provider value={state.revision}>
          <SettingsQueryProvider query={query}>
            <SiteFilters
              search={search}
              changedOnly={changedOnly && changedTotal > 0}
              changedTotal={changedTotal}
              onSearch={setSearch}
              onChangedOnly={setChangedOnly}
            />
            <SiteGroups
              state={state}
              editable={editable}
              propose={screen.propose}
              openCode={openCode}
              filter={{ query, changedOnly: changedOnly && changedTotal > 0 }}
              folds={folds.folds}
              toggleFold={folds.toggle}
              onRedirects={() => host.openView('redirects')}
              onPackages={() => host.openView('packages')}
              hosting={host.hosting}
              integrations={host.integrations}
              lock={lockOf(translate, state, host)}
            />
            {host.openConfig !== undefined && <SiteAllOptions onOpen={host.openConfig} />}
          </SettingsQueryProvider>
        </SettingTraceStamp.Provider>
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
