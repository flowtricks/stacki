// The Config screen (Settings > Config): every astro.config option the project's Astro supports, grouped as Astro's
// configuration reference groups them, Vite's common options among them, so what used to be reachable only in code
// (`vite: { build: { cssTarget: 'safari15.4' } }`) is a row with a control. It is drawn like Site settings
// (docs/config-options.md): groups as small-caps headings set apart by whitespace, one distinct icon per heading and
// none on rows, one row layout. Site and URLs and Build and output start open, the rest folded, and the folds are
// remembered per project (configFolds.ts). Each option is not set (Astro's default in effect), set plainly
// (editable, marked changed), or set by code (shown as written, never rewritten). The search is the settings lists'
// one search (settingsQuery.tsx): it finds options by name, key or synonym, marks the match and opens every group
// with one; "Changed" shows only what the config sets. A change is reviewed before it is saved, and one undo
// reverses it. The `{}` switch at the top shows astro.config itself; each group and row has its own.
import { useEffect, useRef, useState } from 'react';
import type { ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import { takeConfigGroup } from '../../lib/configFocus';
import type { ConfigOptionsHost } from '../../lib/configOptionsHost';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { SettingTraceStamp } from '../../lib/settingTraceHost';
import type { Translator } from '../../lib/i18n/localeContext';
import { centralIcon } from '../../ui/central/CentralIcon';
import { toggle as centralToggle } from '../../ui/central/centralGeometry';
import { EmptyState } from '../../ui/EmptyState';
import { reportErrorToast } from '../../ui/errorNotices';
import { BracesIcon } from '../../ui/Icons';
import { SeoSkeleton } from '../../ui/seo/SeoFrame';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { SettingsChip, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { settingsQueryOf, SettingsQueryProvider } from '../../ui/settingsList/settingsQuery';
import { SourceCodeView } from '../../ui/settingsSource/SourceCodeView';
import { ConfigFilters } from './ConfigFilters';
import { useConfigFolds } from './configFolds';
import { ConfigGroupBlock } from './ConfigGroupBlock';
import { changedTotal, isFiltering, visibleGroups } from './configModel';
import { ConfigReviewDialog } from './ConfigReview';
import { CONFIG_ERROR_KEYS } from './configText';
import { useConfigOptions } from './useConfigOptions';
import '../../ui/seo/seo.css';
import './configOptions.css';

const ConfigIcon = centralIcon(centralToggle);

// The site settings' own reasons a screen only looks (no config, a config built by code, another Astro major).
const BLOCK_KEYS = {
  'config-missing': { label: 'site.block.configMissing', help: 'site.block.configMissingHelp' },
  'config-unreadable': { label: 'site.block.configUnreadable', help: 'site.block.configUnreadableHelp' },
  'config-code': { label: 'site.block.configCode', help: 'site.block.configCodeHelp' },
  'astro-missing': { label: 'site.block.astroMissing', help: 'site.block.astroMissingHelp' },
  'astro-untested': { label: 'site.block.astroUntested', help: 'site.block.astroUntestedHelp' },
} as const;

function lookChips(translate: Translator, state: ConfigOptionsState, host: ConfigOptionsHost): readonly { readonly label: string; readonly help: string }[] {
  const chips: { label: string; help: string }[] = [];
  if (state.block !== undefined) {
    const keys = BLOCK_KEYS[state.block];
    chips.push({ label: translate(keys.label), help: translate(keys.help, { version: state.astroVersion ?? '' }) });
  }
  if (host.access.kind === 'look') {
    chips.push({ label: translate('config.lookOnly'), help: translate('config.lookOnlyHelp') });
  }
  return chips;
}

function toggled<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (next.has(item)) {
    next.delete(item);
  } else {
    next.add(item);
  }
  return next;
}

export default function ConfigOptionsScreen({ host, notify }: { readonly host: ConfigOptionsHost; readonly notify: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useConfigOptions(host);
  const code = useCodeToggle();
  const [search, setSearch] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
  const [focused] = useState(takeConfigGroup);
  const folds = useConfigFolds(host.project, focused);
  const [groupCode, setGroupCode] = useState<ReadonlySet<ConfigGroupId>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const ready = screen.load.kind === 'ready';
  useEffect(() => {
    // A link that asked for one group (Site settings' "All config options") scrolls to it once it is drawn.
    if (ready && focused !== undefined) {
      root.current?.querySelector(`[data-settings-group="${focused}"]`)?.scrollIntoView({ block: 'start' });
    }
  }, [ready, focused]);
  if (screen.load.kind === 'loading') {
    return <SeoSkeleton />;
  }
  if (screen.load.kind === 'failed') {
    return (
      <EmptyState
        icon={<ConfigIcon size={18} />}
        title={translate('config.loadFailed')}
        action={
          <button type="button" onClick={screen.reload}>
            {translate('config.retry')}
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
  const changed = changedTotal(state);
  const filter = { query: settingsQueryOf(search), changedOnly: changedOnly && changed > 0 };
  const filtering = isFiltering(filter);
  const groups = visibleGroups(translate, state, filter);
  return (
    // A new revision traces the rows set in code again (src/ui/settingTrace).
    <SettingTraceStamp.Provider value={state.revision}>
      <div ref={root} className="seo config-screen" data-config-screen="">
        <div className="seo-head">
          <div className="seo-head-row">
            <div className="seo-heading">
              <SettingsChip tip={translate('config.madeHelp')}>
                {configFile === undefined ? translate('config.made.none') : translate('config.made', { file: configFile })}
              </SettingsChip>
              {state.astroVersion !== undefined && (
                <SettingsChip tip={translate('config.astroVersionHelp')}>{translate('config.astroVersion', { version: state.astroVersion })}</SettingsChip>
              )}
              {lookChips(translate, state, host).map((chip) => (
                <SettingsChip key={chip.label} tone="warn" tip={chip.help}>
                  {chip.label}
                </SettingsChip>
              ))}
            </div>
            {host.access.kind === 'change' && configFile !== undefined && (
              <button
                type="button"
                className={code.on ? 'seo-code-toggle on' : 'seo-code-toggle'}
                aria-pressed={code.on}
                aria-label={translate('config.code.show')}
                title={translate(code.on ? 'config.code.hide' : 'config.code.show')}
                onClick={code.toggle}
              >
                <BracesIcon size={13} />
              </button>
            )}
          </div>
          {!showCode && (
            <ConfigFilters search={search} changedOnly={filter.changedOnly} changedTotal={changed} onSearch={setSearch} onChangedOnly={setChangedOnly} />
          )}
        </div>
        {showCode ? (
          <SourceCodeView
            revision={state.revision}
            onDirtyChange={code.onDirtyChange}
            read={async () => {
              const read = await host.readSource();
              if (!read.ok) {
                reportErrorToast(translate(CONFIG_ERROR_KEYS[read.error.code]));
                return undefined;
              }
              return read.value;
            }}
            save={(revision, text) => screen.run(() => host.saveSource({ revision, text }))}
          />
        ) : groups.length === 0 ? (
          <div className="config-no-match" role="status">
            <SettingsValue>
              {filter.query.length > 0 ? translate('config.empty.search', { query: search.trim() }) : translate('config.empty.changed')}
            </SettingsValue>
          </div>
        ) : (
          <SettingsQueryProvider query={filter.query}>
            {groups.map((model) => (
              <ConfigGroupBlock
                key={model.group}
                model={model}
                state={state}
                fold={filtering ? undefined : { open: folds.open.includes(model.group), onToggle: () => folds.toggle(model.group) }}
                codeOn={groupCode.has(model.group)}
                editable={editable}
                propose={screen.propose}
                openCode={openCode}
                openView={host.openView}
                onToggleCode={() => setGroupCode(toggled(groupCode, model.group))}
              />
            ))}
          </SettingsQueryProvider>
        )}
        <ConfigReviewDialog
          review={screen.review}
          onCancel={screen.cancel}
          onSave={async () => {
            const written = await screen.save();
            if (written) {
              notify(translate('config.saved'));
            }
            return written;
          }}
        />
      </div>
    </SettingTraceStamp.Provider>
  );
}
