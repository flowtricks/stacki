// One Config section in the app's own dialog (Popup), opened from its row on the index. Owner feedback (2026-12-02):
// a section expanded inline as ten labelled controls was "still pretty busy and complex", so the dialog leads with
// the few settings most sites change (configSections.ts), clusters options that belong together into one row with a
// plain-words preview, and folds everything else under a quiet "More options". Edits are drafted (configDraft.ts) and
// Done sends them together to one "Review changes" and one undo step; each row keeps its own reset, and "Reset
// section" drafts every option set here back to Astro's default. "Open as code" opens astro.config at the section's
// first written line. A dialog opened by "Find a setting" opens the cluster or fold that holds the option, scrolls
// to it and marks it. The footer stays put while the body scrolls.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG_GROUP_WORDS } from '../../../shared/properties/configOptions/configGroups';
import { placeOfOption, type ConfigCluster as ConfigClusterSpec, type ConfigSection } from '../../../shared/properties/configOptions/configSections';
import type { ConfigOptionsState } from '../../../shared/properties/configOptions/configOptionsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { ConfigOtherView } from '../../lib/configOptionsHost';
import { CodeInline } from '../../ui/CodeBlock';
import { BracesIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';
import { SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';
import TipAnchor from '../../ui/TipAnchor';
import { addressPreview, pageAddressNote } from './configAddress';
import { ConfigRow } from './ConfigRow';
import type { ConfigOwnRows } from './ConfigOwnRow';
import type { ControlProps } from './ConfigControls';
import { sectionResets } from './configDraft';
import { CONFIG_ICON_COMPONENTS } from './configIcons';
import { isChanged, type ConfigRowModel } from './configModel';
import { sectionRows } from './configSummary';
import { SettingTraceContext, type SettingTraceHost } from '../../lib/settingTraceHost';

export interface ConfigSectionDialogProps {
  readonly section: ConfigSection;
  /** Every option with its view as drafted (configDraft.ts `draftedView`). */
  readonly rows: ReadonlyMap<string, ConfigRowModel>;
  readonly state: ConfigOptionsState;
  /** How many edits Done would send. */
  readonly pending: number;
  readonly editable: boolean;
  /** The option "Find a setting" opened the dialog at. */
  readonly focus: string | undefined;
  readonly propose: ControlProps['propose'];
  /** Opens astro.config at the first written line of these options; undefined without a code editor. */
  readonly openCode: ((ids: readonly string[]) => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
  /** The hosts of the rows that write their own changes (hosting mode, adapter, add-ons). */
  readonly own: ConfigOwnRows;
  readonly onDone: () => void;
  /** Closes without sending the draft (Escape, the close button). */
  readonly onClose: () => void;
  /**
   * Leaves the dialog for the code window: the screen applies the dialog's edits first (as Done does), closes it and
   * then runs `open`; when the edits cannot be applied it keeps the dialog open and says why.
   */
  readonly leaveForCode: (open: () => void) => void;
}

/** The settings trace with every open leaving the dialog first (its edits applied); reading the trace is unchanged. */
function closingTraceHost(host: SettingTraceHost | undefined, leave: (open: () => void) => void): SettingTraceHost | undefined {
  if (host === undefined) {
    return undefined;
  }
  return { ...host, open: (file, at) => leave(() => host.open(file, at)) };
}

/** The own rows' hosts with an add-on's "open at its lines" leaving the dialog first. */
function closingOwnRows(own: ConfigOwnRows, leave: (open: () => void) => void): ConfigOwnRows {
  const integrations = own.integrations;
  const openFile = integrations?.openFile;
  if (integrations === undefined || openFile === undefined) {
    return own;
  }
  return { ...own, integrations: { ...integrations, openFile: (file, at) => leave(() => openFile(file, at)) } };
}

/** The site's languages as drafted (`i18n.locales`), for the pickers that choose among them. */
function localesOf(rows: ReadonlyMap<string, ConfigRowModel>): readonly string[] {
  const view = rows.get('i18n.locales')?.view;
  if (view?.state !== 'value' || !Array.isArray(view.value)) {
    return [];
  }
  return view.value.flatMap((item: unknown) => (typeof item === 'string' ? [item] : []));
}

/** Whether "More options" starts open: when the dialog opens at an option inside it. */
function moreAtFirst(section: ConfigSection, focus: string | undefined): boolean {
  const place = focus === undefined ? undefined : placeOfOption(section.group, focus);
  return place?.inMore === true;
}

export function ConfigSectionDialog(props: ConfigSectionDialogProps) {
  const translate = useTranslate();
  const { section, rows } = props;
  const words = CONFIG_GROUP_WORDS[section.group];
  const Icon = CONFIG_ICON_COMPONENTS[words.icon];
  const title = translate(words.label);
  // A section without settings to lead with (Other options) shows its list straight away.
  const [moreOpen, setMoreOpen] = useState(() => moreAtFirst(section, props.focus) || section.primary.length === 0);
  const body = useRef<HTMLDivElement>(null);
  // Every way to code from inside the dialog (a row's `{}`, a value's source line, an add-on's lines, the footer's
  // "Open as code") applies the dialog's edits and closes it first, so the code window opens on top with its line
  // marked, keeps focus, and shows the edits; nothing drafted is lost.
  const traceHost = useContext(SettingTraceContext);
  const closingTrace = useMemo(() => closingTraceHost(traceHost, props.leaveForCode), [traceHost, props.leaveForCode]);
  const openCodeThen = props.openCode === undefined ? undefined : (ids: readonly string[]): void => props.leaveForCode(() => props.openCode?.(ids));
  const own = useMemo(() => closingOwnRows(props.own, props.leaveForCode), [props.own, props.leaveForCode]);
  const all = sectionRows(rows, section);
  const resets = props.editable ? sectionResets(all) : [];
  const rowsOf = (cluster: ConfigClusterSpec): readonly ConfigRowModel[] => cluster.options.flatMap((id) => rows.get(id) ?? []);
  const moreChanged = section.more.flatMap(rowsOf).filter((row) => isChanged(row.view)).length;
  // "Site and URLs" shows what its settings make of a page's address, drafted edits included.
  const address = section.group === 'site' ? addressPreview(rows) : undefined;
  const chosenLocales = localesOf(rows);
  // "Page addresses" says what the address really is when "Ending slash" disagrees with it.
  const pageNote = section.group === 'site' ? pageAddressNote(rows) : undefined;

  useEffect(() => {
    // Opened at an option: bring its row into view once drawn. The mark itself fades by CSS. First focus is the
    // first real control (Popup.tsx), never a "?".
    const focus = props.focus;
    if (focus !== undefined) {
      const row = [...(body.current?.querySelectorAll<HTMLElement>('[data-option]') ?? [])].find((each) => each.dataset['option'] === focus);
      row?.scrollIntoView({ block: 'center' });
    }
  }, [props.focus]);

  // One row per option: a dialog has no sub-groups of its own.
  const cluster = (each: ConfigClusterSpec) =>
    rowsOf(each).map((row) => (
      <ConfigRow
        key={row.option.id}
        row={row}
        found={props.focus === row.option.id}
        state={props.state}
        editable={props.editable}
        propose={props.propose}
        openCode={openCodeThen === undefined ? undefined : () => openCodeThen([row.option.id])}
        openView={props.openView}
        own={own}
        chosenLocales={chosenLocales}
        note={row.option.id === 'build.format' && pageNote !== undefined ? translate('config.pageAddress.actual', { address: pageNote }) : undefined}
      />
    ));

  return (
    <Popup className="modal config-section-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header config-section-head" data-config-section={section.group}>
            <span className="config-section-icon" aria-hidden="true">
              <Icon size={14} />
            </span>
            <TipAnchor text={translate(words.help)}>
              <h2 className="config-section-title" tabIndex={-1}>
                {title}
              </h2>
            </TipAnchor>
            <SettingsIconAction label={translate('configSection.close')} icon={<CloseIcon size={12} />} presence="always" onClick={close} />
          </div>
          <div ref={body} className="modal-body config-section-body">
            <SettingTraceContext.Provider value={closingTrace}>
              {section.primary.map(cluster)}
              {address !== undefined && (
                <div className="config-address-preview" data-address-preview="">
                  <span className="config-address-preview-label">{translate('config.addressPreview')}</span>
                  <CodeInline text={address} className="config-address-preview-value" />
                </div>
              )}
              {section.more.length > 0 &&
                (section.primary.length === 0 ? (
                  section.more.map(cluster)
                ) : (
                  <div className="config-more" data-open={moreOpen ? 'true' : 'false'}>
                    <button type="button" className="config-more-head" aria-expanded={moreOpen} onClick={() => setMoreOpen(!moreOpen)}>
                      <span className="config-more-chevron" aria-hidden="true">
                        {moreOpen ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
                      </span>
                      {translate('configSection.more')}
                      {moreChanged > 0 && <span className="settings-group-count">{moreChanged}</span>}
                    </button>
                    {moreOpen && <div className="config-more-body">{section.more.map(cluster)}</div>}
                  </div>
                ))}
            </SettingTraceContext.Provider>
          </div>
          <div className="modal-footer config-section-foot">
            {openCodeThen !== undefined && (
              <button type="button" className="config-foot-action" onClick={() => openCodeThen(all.map((row) => row.option.id))}>
                <BracesIcon size={12} />
                {translate('config.openCode')}
              </button>
            )}
            {resets.length > 0 && (
              <TipAnchor text={translate('configSection.resetHelp')}>
                <button type="button" className="config-foot-action" onClick={() => props.propose(resets)}>
                  {translate('configSection.reset')}
                </button>
              </TipAnchor>
            )}
            <span className="config-foot-space" />
            {props.pending > 0 && (
              <span className="config-foot-pending" role="status">
                {translate('configSection.pending', { count: props.pending })}
              </span>
            )}
            <button type="button" className="primary" onClick={props.onDone}>
              {translate('configSection.done')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}
