// Settings → Audits, in tabs: "Stacki" (Stacki's own checks) and one per tool the project keeps its own audits in
// (ESLint, Stylelint, Lighthouse CI: features/audits/lint/LintToolSettings.tsx, docs/lint-audits.md). The Stacki tab:
// which checks run and how loud, the design-token rules and
// the placeholder phrases (under Placeholders), kept in the project's tracked `.stacki/audits.json`
// beside its ignored findings (shared/properties/auditIgnores.ts). It reads like
// the Roles tab: collapsible sections with an "All" switch and a count, and rows
// on a two-column grid — the check's icon, its name over a short description,
// then its switch; a check's priority is in the row's ⋯. Every change saves at
// once, against the bytes it was read from, and the panel audits again.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AUDIT_CATEGORIES, AUDIT_CHECKS, AUDIT_CHECK_IDS, type AuditCategory, type AuditCheckId } from '../../../shared/page/auditFindings';
import {
  AUDIT_UNIT_GROUP_IDS,
  unitGroupAllowed,
  withCheckSetting,
  withUnitGroup,
  type AuditCheckSetting,
  type AuditFile,
  type AuditSettingPriority,
  type AuditTokenSettings,
} from '../../../shared/properties/auditIgnores';
import { can } from '../../../shared/properties/projectRoles';
import { useCurrentRole } from '../../lib/useCurrentRole';
import { ChevronRightIcon, CloseIcon } from '../../ui/Icons';
import MoreMenu from '../../ui/MoreMenu';
import { Skeleton, SkeletonRows } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { ErrorToast } from '../../ui/ErrorToast';
import { reportErrorToast } from '../../ui/errorNotices';
import InfoHint from '../../ui/InfoHint';
import { AUDIT_ICONS } from '../../features/audits/AuditIcons';
import { changeAuditIgnores, readAuditIgnores, type StoredIgnores } from '../../features/audits/auditsBridge';
import { updateAuditState } from '../../features/audits/auditStore';
import { useAuditText } from '../../features/audits/useAuditText';
import { useRetiredCustomAuditsNotice } from '../../features/audits/retiredCustomAudits';
import { unitGroupText } from '../../features/audits/tokenActions';
import { LINT_TOOLS, type LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { lintToolStatus, useLintAuditsState } from '../../features/audits/lint/lintAuditsStore';
import { LintToolSettings } from '../../features/audits/lint/LintToolSettings';
import { toolName } from '../../features/audits/lint/lintText';
import { SegmentedTabs } from '../../ui/SegmentedTabs';
import '../../features/audits/audits.css';
import './roles.css';

/** Placeholder rows drawn while the audit file is first read: a few checks' worth. */
const AUDIT_SETTINGS_SKELETON_ROWS = 6;

// Keys, not words: the language can change while the screen is open, so the text is looked up where it is drawn.
const CATEGORY_KEYS: Readonly<Record<AuditCategory, MessageKey>> = {
  accessibility: 'settings.audits.category.accessibility',
  seo: 'settings.audits.category.seo',
  content: 'settings.audits.category.content',
  tokens: 'settings.audits.category.tokens',
  performance: 'settings.audits.category.performance',
};
const PRIORITY_KEYS: Readonly<Record<AuditSettingPriority, MessageKey>> = {
  high: 'settings.audits.priority.high',
  medium: 'settings.audits.priority.medium',
  low: 'settings.audits.priority.low',
};

type State = { readonly kind: 'loading' } | { readonly kind: 'error'; readonly message: string } | { readonly kind: 'ready'; readonly stored: StoredIgnores };

const DEFAULT_SETTING: AuditCheckSetting = { enabled: true, priority: undefined };

/** The tabs of Settings → Audits: Stacki's own checks, then each of the project's tools. */
type AuditsTab = 'stacki' | LintTool;

export function AuditsSettings({ projectPath }: { readonly projectPath: string }) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const editable = can(role, 'settings:audits') || can(role, 'panel:audits');
  const [tab, setTab] = useState<AuditsTab>('stacki');
  const lint = useLintAuditsState();
  const badge = (tool: LintTool): string | undefined => {
    const count = lintToolStatus(lint, tool)?.audits.filter((audit) => audit.enabled).length ?? 0;
    return count > 0 ? String(count) : undefined;
  };
  return (
    <div className="audits-settings-tabs">
      <SegmentedTabs<AuditsTab>
        label={translate('settings.tab.audits')}
        className={{ track: 'audits-settings-tabbar' }}
        value={tab}
        tabs={[
          { value: 'stacki', label: translate('auditsUi.lint.settings.stacki') },
          ...LINT_TOOLS.map((tool) => {
            const count = badge(tool);
            return { value: tool, label: toolName(tool), ...(count === undefined ? {} : { badge: count }) };
          }),
        ]}
        onPick={setTab}
      />
      {tab === 'stacki' ? (
        <StackiChecks projectPath={projectPath} editable={editable} />
      ) : (
        <LintToolSettings key={tab} projectPath={projectPath} tool={tab} editable={editable} />
      )}
    </div>
  );
}

// Stacki's own checks: the sections by category, as they have always been.
function StackiChecks({ projectPath, editable }: { readonly projectPath: string; readonly editable: boolean }) {
  const translate = useTranslate();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['accessibility']));
  const load = useCallback(() => {
    void readAuditIgnores(projectPath).then((read) => setState(read.ok ? { kind: 'ready', stored: read.value } : { kind: 'error', message: read.error }));
  }, [projectPath]);
  useEffect(load, [load]);
  useRetiredCustomAuditsNotice(projectPath, state.kind === 'ready' ? state.stored.value : undefined);
  if (state.kind === 'loading') {
    return <SkeletonRows count={AUDIT_SETTINGS_SKELETON_ROWS} row={() => <Skeleton height="28px" radius="8px" />} />;
  }
  if (state.kind === 'error') {
    // The failure is the toast; the tab stays an empty frame.
    return (
      <div className="audits-settings">
        <ErrorToast message={state.message} />
      </div>
    );
  }
  const file = state.stored.value;
  const save = async (change: (current: AuditFile) => AuditFile): Promise<void> => {
    const saved = await changeAuditIgnores(projectPath, state.stored, change);
    if (saved.ok) {
      setState({ kind: 'ready', stored: saved.value });
      updateAuditState((current) => ({ ...current, ignores: saved.value, request: current.request + 1 }));
    } else {
      reportErrorToast(saved.error);
      load();
    }
  };
  const toggleSection = (key: string): void =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) {
        next.add(key);
      }
      return next;
    });
  const setting = (id: AuditCheckId): AuditCheckSetting => file.checks[id] ?? DEFAULT_SETTING;
  // Each change is made to the file as last saved, so one made while another is saving keeps both.
  const tokens =
    (change: (current: AuditTokenSettings) => AuditTokenSettings) =>
    (current: AuditFile): AuditFile => ({ ...current, tokens: change(current.tokens) });
  return (
    <div className="audits-settings">
      {AUDIT_CATEGORIES.map((category) => {
        const ids = AUDIT_CHECK_IDS.filter((id) => AUDIT_CHECKS[id].category === category);
        const on = ids.filter((id) => setting(id).enabled).length;
        const all = on === ids.length;
        return (
          <Section
            key={category}
            title={translate(CATEGORY_KEYS[category])}
            summary={translate('settings.audits.summary', { on, total: ids.length })}
            open={open.has(category)}
            onToggle={() => toggleSection(category)}
            all={{
              checked: all,
              disabled: !editable,
              onToggle: () =>
                void save((current) =>
                  ids.reduce((next, id) => withCheckSetting(next, id, { ...(next.checks[id] ?? DEFAULT_SETTING), enabled: !all }), current),
                ),
            }}
          >
            <div className="app-role-group audits-settings-grid">
              {ids.map((id) => (
                <CheckRow
                  key={id}
                  id={id}
                  setting={setting(id)}
                  editable={editable}
                  onChange={(next) => void save((current) => withCheckSetting(current, id, next))}
                />
              ))}
            </div>
            {category === 'content' && (
              <div className="audits-settings-subpanel">
                <h5>
                  {translate('settings.audits.phrases.title')}
                  <InfoHint text={translate('settings.audits.phrases.info')} />
                </h5>
                <ChipList
                  items={file.placeholders}
                  placeholder={translate('settings.audits.phrases.add')}
                  disabled={!editable}
                  onChange={(placeholders) => void save((current) => ({ ...current, placeholders }))}
                />
              </div>
            )}
            {category === 'tokens' && (
              <div className="audits-settings-subpanel">
                <h5>{translate('settings.audits.rules.title')}</h5>
                <div className="app-role-group audits-settings-grid">
                  <PlainSwitch
                    label={translate('settings.audits.rules.colors')}
                    description={translate('settings.audits.rules.colorsInfo')}
                    checked={file.tokens.colors}
                    disabled={!editable}
                    onToggle={() => void save(tokens((current) => ({ ...current, colors: !file.tokens.colors })))}
                  />
                  <PlainSwitch
                    label={translate('settings.audits.rules.pxLabel')}
                    description={translate('settings.audits.rules.px')}
                    checked={file.tokens.px}
                    disabled={!editable}
                    onToggle={() => void save(tokens((current) => ({ ...current, px: !file.tokens.px })))}
                  />
                  <PlainSwitch
                    label={translate('settings.audits.rules.remLabel')}
                    description={translate('settings.audits.rules.remInfo')}
                    checked={file.tokens.remOutsideVariables}
                    disabled={!editable}
                    onToggle={() => void save(tokens((current) => ({ ...current, remOutsideVariables: !file.tokens.remOutsideVariables })))}
                  />
                  <PlainSwitch
                    label={translate('settings.audits.rules.sizesLabel')}
                    description={translate('settings.audits.rules.sizesInfo')}
                    checked={file.tokens.sizes}
                    disabled={!editable}
                    onToggle={() => void save(tokens((current) => ({ ...current, sizes: !file.tokens.sizes })))}
                  />
                  {/* On means flagged, as Flag px reads: a unit switched off is fine as written on every property. The description
                      says what the switch does as it is set now, so an On switch never sits beside words about Off. */}
                  {AUDIT_UNIT_GROUP_IDS.map((group) => {
                    const flagged = !unitGroupAllowed(file.tokens, group);
                    return (
                      <PlainSwitch
                        key={group}
                        label={translate('settings.audits.rules.unitLabel', { units: unitGroupText(group, 'short') })}
                        description={translate(flagged ? 'settings.audits.rules.unitInfoFlagged' : 'settings.audits.rules.unitInfoAllowed', {
                          units: unitGroupText(group, 'full'),
                        })}
                        checked={flagged}
                        disabled={!editable}
                        onToggle={() => void save(tokens((current) => withUnitGroup(current, group, flagged ? 'allowed' : 'flagged')))}
                      />
                    );
                  })}
                </div>
                <h5>{translate('settings.audits.properties.title')}</h5>
                <ChipList
                  items={file.tokens.properties}
                  placeholder={translate('settings.audits.properties.add')}
                  disabled={!editable}
                  onChange={(properties) => void save(tokens((current) => ({ ...current, properties })))}
                />
                <h5>{translate('settings.audits.allowed.title')}</h5>
                <ChipList
                  items={file.tokens.allowed}
                  placeholder={translate('settings.audits.allowed.add')}
                  disabled={!editable}
                  onChange={(allowed) => void save(tokens((current) => ({ ...current, allowed: allowed.map((item) => item.toLowerCase()) })))}
                />
              </div>
            )}
          </Section>
        );
      })}
    </div>
  );
}

// A collapsible group: its name and count, the "All" switch at the right, the body below.
function Section(props: {
  readonly title: string;
  readonly summary: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly all: { readonly checked: boolean; readonly disabled: boolean; readonly onToggle: () => void } | undefined;
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  return (
    <section className="audits-settings-section" data-open={props.open ? 'true' : 'false'}>
      <div className="app-role-group-heading audits-settings-heading">
        <button type="button" className="audits-settings-disclosure" aria-expanded={props.open} onClick={props.onToggle}>
          <ChevronRightIcon size={12} />
          <h4>{props.title}</h4>
          <span className="audits-settings-summary">{props.summary}</span>
        </button>
        {props.all !== undefined && (
          <span className="app-role-group-all">
            {translate('settings.audits.all')}
            <Switch
              label={translate('settings.audits.allLabel', { title: props.title })}
              checked={props.all.checked}
              disabled={props.all.disabled}
              onToggle={props.all.onToggle}
            />
          </span>
        )}
      </div>
      {props.open && <div className="audits-settings-body">{props.children}</div>}
    </section>
  );
}

function CheckRow(props: {
  readonly id: AuditCheckId;
  readonly setting: AuditCheckSetting;
  readonly editable: boolean;
  readonly onChange: (next: AuditCheckSetting) => void;
}) {
  const check = AUDIT_CHECKS[props.id];
  const translate = useTranslate();
  const auditText = useAuditText();
  const Icon = AUDIT_ICONS[props.id];
  const priority = props.setting.priority;
  return (
    <div className="app-role-toggle audits-settings-row">
      <span className="app-role-toggle-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
      <span className="app-role-app-permission-text">
        <span className="app-role-toggle-label">
          {/* The full name for a cut-off label sits on the name alone: a `title` on the whole label would also title the (i) mark
              inside it, and the browser's box would cover the app's own tip (test/renderer/ui/nativeTitleCollision.test.ts). */}
          <span data-tooltip={auditText.checkTitle(props.id)}>{auditText.checkTitle(props.id)}</span>
          {/* Why the check matters is audit-definition text (shared/page/auditFindings.ts), shown as the (i) tip. */}
          <InfoHint text={auditText.checkWhy(props.id)} />
          {priority !== undefined && <span className="audits-settings-priority">{translate(PRIORITY_KEYS[priority])}</span>}
        </span>
      </span>
      <span className="audits-settings-controls">
        {props.setting.enabled && props.editable && (
          <MoreMenu
            className="audits-icon-button"
            title={translate('settings.audits.priority.title', { name: auditText.checkTitle(props.id) })}
            width={170}
            items={[
              {
                label: translate('settings.audits.priority.default', { priority: translate(PRIORITY_KEYS[check.priority]) }),
                current: priority === undefined,
                onSelect: () => props.onChange({ ...props.setting, priority: undefined }),
              },
              ...(['high', 'medium', 'low'] as const).map((level) => ({
                label: translate(PRIORITY_KEYS[level]),
                current: priority === level,
                onSelect: () => props.onChange({ ...props.setting, priority: level }),
              })),
            ]}
          />
        )}
        <Switch
          label={auditText.checkTitle(props.id)}
          checked={props.setting.enabled}
          disabled={!props.editable}
          onToggle={() => props.onChange({ ...props.setting, enabled: !props.setting.enabled })}
        />
      </span>
    </div>
  );
}

function PlainSwitch(props: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <div className="app-role-toggle audits-settings-row audits-settings-plain">
      <span className="app-role-app-permission-text">
        <span className="app-role-toggle-label" data-tooltip={props.label}>
          {props.label}
        </span>
        <span className="app-role-app-permission-description audits-settings-description">{props.description}</span>
      </span>
      <Switch label={props.label} checked={props.checked} disabled={props.disabled} onToggle={props.onToggle} />
    </div>
  );
}

// A list as chips: each with its remove, and a field that adds one on Enter.
function ChipList(props: {
  readonly items: readonly string[];
  readonly placeholder: string;
  readonly disabled: boolean;
  readonly onChange: (items: readonly string[]) => void;
}) {
  const translate = useTranslate();
  const [draft, setDraft] = useState('');
  const add = (): void => {
    const value = draft.trim();
    if (value.length === 0 || value.length > 120 || props.items.includes(value) || props.items.length >= 200) {
      return;
    }
    props.onChange([...props.items, value]);
    setDraft('');
  };
  return (
    <div className="audits-chips">
      {props.items.map((item) => (
        <span key={item} className="audits-chip-item">
          {item}
          {!props.disabled && (
            <button
              type="button"
              className="audits-chip-remove"
              aria-label={translate('settings.audits.chip.remove', { item })}
              onClick={() => props.onChange(props.items.filter((each) => each !== item))}
            >
              <CloseIcon size={10} />
            </button>
          )}
        </span>
      ))}
      {!props.disabled && (
        <input
          className="audits-chip-input"
          aria-label={props.placeholder}
          placeholder={props.placeholder}
          value={draft}
          maxLength={120}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              add();
            }
          }}
          onBlur={add}
        />
      )}
    </div>
  );
}
