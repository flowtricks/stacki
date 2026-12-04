// The Config screen (Settings > Config): every astro.config option the project's Astro supports, so what used to be
// reachable only in code (`vite: { build: { cssTarget: 'safari15.4' } }`) is a setting with a control. Owner feedback
// (2026-12-02) found sections expanded inline "still pretty busy and complex", so the screen is a calm index
// (ConfigSectionIndex): one row per section with a one-line summary of what the config sets there, each opening the
// section in a dialog (ConfigSectionDialog) that leads with the few settings most sites change and folds the rest.
// "Find a setting" searches every option by name, key or synonym across all sections and opens the right dialog at
// the option; "Changed" lists only what the config sets. Edits in a dialog are drafted and Done sends them to one
// "Review changes" and one undo step. Each option is not set (Astro's default in effect), set plainly (editable,
// marked changed), or set by code (shown as written, never rewritten). The `{}` switch at the top shows astro.config
// itself; each dialog opens astro.config at its section's lines. Config is the one home of astro.config's settings
// (shared/properties/settingHomes.ts): it took in the old Site screen, whose basics lead "Site and URLs" and whose
// Hosting and add-ons rows sit in "Build and output"; options another panel owns (fonts, redirects) are not rows
// here, but "Find a setting" finds them and opens that panel.
import { useEffect, useState } from 'react';
import type { ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { configSection } from '../../../shared/properties/configOptions/configSections';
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
import { SeoSkeleton } from '../../ui/seo/SeoFrame';
import { useCodeToggle } from '../../ui/seo/useCodeToggle';
import { SettingsChip, SettingsValue } from '../../ui/settingsList/SettingsRowParts';
import { settingsQueryOf, SettingsQueryProvider } from '../../ui/settingsList/settingsQuery';
import { SourceCodeView } from '../../ui/settingsSource/SourceCodeView';
import { useOpenSetting } from '../../ui/settingTrace/useOpenSetting';
import { draftChanges, draftedView, draftFits, draftWith, EMPTY_DRAFT, type ConfigDraft } from './configDraft';
import { ConfigFilters } from './ConfigFilters';
import { ConfigFindResults } from './ConfigFindResults';
import { allRowsById, changedTotal, findElsewhere, findResults, isFiltering, type ConfigRowModel } from './configModel';
import { ConfigReviewDialog } from './ConfigReview';
import { ConfigSectionDialog } from './ConfigSectionDialog';
import { ConfigSectionIndex } from './ConfigSectionIndex';
import { CONFIG_ERROR_KEYS } from './configText';
import { useConfigOptions } from './useConfigOptions';
import '../../ui/seo/seo.css';
import './configOptions.css';
import { CodeBraceButton } from '../../ui/CodeBraceButton';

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

/** Why nothing may be written, in the words of the header's chip; undefined when it may. */
function lockOf(translate: Translator, state: ConfigOptionsState, host: ConfigOptionsHost): string | undefined {
  if (state.block !== undefined) {
    return translate(BLOCK_KEYS[state.block].help, { version: state.astroVersion ?? '' });
  }
  return host.access.kind === 'look' ? translate('config.lookOnlyHelp') : undefined;
}

/** The section dialog open now, and the option "Find a setting" opened it at. */
interface OpenSection {
  readonly group: ConfigGroupId;
  readonly focus: string | undefined;
}

/** Every row as the dialog draws it: each drafted option with its drafted value. */
function draftedRows(rows: ReadonlyMap<string, ConfigRowModel>, draft: ConfigDraft): ReadonlyMap<string, ConfigRowModel> {
  if (draft.size === 0) {
    return rows;
  }
  return new Map([...rows].map(([id, row]) => [id, { ...row, view: draftedView(row.view, draft) }]));
}

export default function ConfigOptionsScreen({ host, notify }: { readonly host: ConfigOptionsHost; readonly notify: (message: string) => void }) {
  const translate = useTranslate();
  const screen = useConfigOptions(host);
  const code = useCodeToggle();
  const [search, setSearch] = useState('');
  const [changedOnly, setChangedOnly] = useState(false);
  // A link that asked for one group (robots.txt's "Set address", an old link to Site settings) opens that section's dialog.
  const [open, setOpen] = useState<OpenSection | undefined>(() => {
    const group = takeConfigGroup();
    return group === undefined ? undefined : { group, focus: undefined };
  });
  const [draft, setDraft] = useState<ConfigDraft>(EMPTY_DRAFT);
  // The code a dialog asked to open once its edits are saved (leaveForCode); dropped when the review ends otherwise.
  const [codeAfterSave, setCodeAfterSave] = useState<(() => void) | undefined>(undefined);
  const reviewKind = screen.review.kind;
  useEffect(() => {
    // A plan refused (its reason is a toast) or a review that ended without saving: nothing opens later.
    if (reviewKind === 'none' && codeAfterSave !== undefined) {
      setCodeAfterSave(undefined);
    }
  }, [reviewKind, codeAfterSave]);
  const openSetting = useOpenSetting();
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
  const openFile = host.openFile;
  const rows = allRowsById(state);
  // "Open as code": astro.config at the lines of the first of these options it writes, key through value, as the
  // setting trace finds them (src/ui/settingTrace/useOpenSetting.ts); none written, or no trace, opens the file.
  const openCode =
    openFile === undefined || configFile === undefined || host.access.kind === 'look'
      ? undefined
      : (ids: readonly string[]): void => {
          const first = ids.map((id) => rows.get(id)).find((row) => row !== undefined && row.view.state !== 'unset');
          if (first === undefined) {
            openFile(configFile);
          } else {
            openSetting(first.option.path, () => openFile(configFile));
          }
        };
  const showCode = code.on && host.access.kind === 'change' && configFile !== undefined;
  const changed = changedTotal(state);
  const filter = { query: settingsQueryOf(search), changedOnly: changedOnly && changed > 0 };
  const filtering = isFiltering(filter);
  const results = filtering ? findResults(translate, state, filter) : [];
  const elsewhere = filtering ? findElsewhere(translate, filter) : [];
  const own = { hosting: host.hosting, integrations: host.integrations, lock: lockOf(translate, state, host) };
  const closeSection = (): void => {
    setOpen(undefined);
    setDraft(EMPTY_DRAFT);
  };
  const done = (): void => {
    if (draft.size === 0) {
      closeSection();
    } else if (draftFits(draft)) {
      screen.propose(draftChanges(draft));
    } else {
      reportErrorToast(translate('configSection.tooMany'));
    }
  };
  // Opening code from the dialog never drops its edits: with none, the dialog closes and the code opens; with some,
  // they go through Done's own review and one undo step, and the code opens once they are saved. A refused or
  // cancelled review keeps the dialog open (the reason is a toast) and opens nothing.
  const leaveForCode = (openCode: () => void): void => {
    if (draft.size === 0) {
      closeSection();
      // After the dialog hands focus back, so the code window keeps it.
      window.setTimeout(openCode, 0);
      return;
    }
    if (!draftFits(draft)) {
      reportErrorToast(translate('configSection.tooMany'));
      return;
    }
    setCodeAfterSave(() => openCode);
    screen.propose(draftChanges(draft));
  };
  return (
    // A new revision traces the rows set in code again (src/ui/settingTrace).
    <SettingTraceStamp.Provider value={state.revision}>
      <div className="seo config-screen" data-config-screen="">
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
              <CodeBraceButton
                label={translate('config.code.show')}
                tip={translate(code.on ? 'config.code.hide' : 'config.code.show')}
                pressed={code.on}
                onClick={code.toggle}
              />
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
        ) : !filtering ? (
          <ConfigSectionIndex rows={rows} onOpen={(group) => setOpen({ group, focus: undefined })} />
        ) : results.length === 0 && elsewhere.length === 0 ? (
          <div className="config-no-match" role="status">
            <SettingsValue>
              {filter.query.length > 0 ? translate('config.empty.search', { query: search.trim() }) : translate('config.empty.changed')}
            </SettingsValue>
          </div>
        ) : (
          <SettingsQueryProvider query={filter.query}>
            <ConfigFindResults
              results={results}
              elsewhere={elsewhere}
              onOpen={(group, option) => setOpen({ group, focus: option })}
              onOpenView={host.openView}
            />
          </SettingsQueryProvider>
        )}
        {open !== undefined && (
          <ConfigSectionDialog
            key={`${open.group}:${open.focus ?? ''}`}
            section={configSection(open.group)}
            rows={draftedRows(rows, draft)}
            state={state}
            pending={draft.size}
            editable={editable}
            focus={open.focus}
            propose={(changes) => setDraft((current) => draftWith(current, rows, changes))}
            openCode={openCode}
            openView={host.openView}
            own={own}
            onDone={done}
            onClose={closeSection}
            leaveForCode={leaveForCode}
          />
        )}
        <ConfigReviewDialog
          review={screen.review}
          onCancel={() => {
            setCodeAfterSave(undefined);
            screen.cancel();
          }}
          onSave={async () => {
            const written = await screen.save();
            if (written) {
              // Saved: the dialog's draft is now the config, so the dialog is done, and code asked for opens now.
              closeSection();
              notify(translate('config.saved'));
              const openCode = codeAfterSave;
              setCodeAfterSave(undefined);
              if (openCode !== undefined) {
                window.setTimeout(openCode, 0);
              }
            }
            return written;
          }}
        />
      </div>
    </SettingTraceStamp.Provider>
  );
}
