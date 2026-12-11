// Settings → Audits, one of the project's tools (ESLint, Stylelint or Lighthouse CI): its setup row (the next step, as in
// the panel), then every audit the tool runs, by category, in collapsible groups. A row is the audit's icon, its plain
// title (the tool's words, or Stacki's for a recommended rule) over its rule id, the tool's description behind (i), a
// link to the tool's docs, and how loud it is: Error (fails a build), Warning (does not) or Off, as the red, orange or
// neutral tag with its icon, switched in the app's dropdown (SeverityTag.tsx); read-only rules show the same tag.
// Its ⋯ renames it, edits the options (friendly fields where the shape is plain, else JSON) or removes it.
//
// Every change is a dry run first (the plan dialog: the file and the lines that change), then a toast with Undo. A rule
// written in a config as code is shown read-only, with where to change it: Stacki never rewrites that file. It can still
// be renamed: a name is kept in Stacki's own file (lintRename.ts), written without a dry run. Rules that
// are off are tucked behind "Show off", so a tool with hundreds of registered rules is not a wall of controls. Long
// groups draw in batches; nothing is left out.
import { useState } from 'react';
import {
  LINT_CATEGORIES,
  LINT_SEVERITIES,
  type LintAudit,
  type LintCategory,
  type LintSeverity,
  type LintTool,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { openExternalURL } from '../../../ipc/appBridge';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { reportActionToast } from '../../../ui/errorNotices';
import { ChevronRightIcon, ExternalIcon, LockIcon, PlusIcon } from '../../../ui/Icons';
import InfoHint from '../../../ui/InfoHint';
import MoreMenu from '../../../ui/MoreMenu';
import { SearchField } from '../../../ui/SearchField';
import { LINT_AUDIT_ICON_COMPONENTS } from '../AuditIcons';
import { lintToolStatus, useLintAuditsState } from './lintAuditsStore';
import { LintCustomRuleDialog } from './LintCustomRuleDialog';
import { LintOptionsDialog } from './LintOptionsDialog';
import { renameLintAudit } from './lintRename';
import { LintRenameDialog } from './LintRenameDialog';
import { LINT_ROWS_BATCH } from './LintRuleRow';
import { LintToolsSection } from './LintToolsSection';
import { RecommendedPicker } from './RecommendedPicker';
import { auditDescription, auditTitle, LINT_CATEGORY_KEYS, originalAuditTitle, SEVERITY_HINT_KEYS, SEVERITY_KEYS, toolName } from './lintText';
import { SeverityDropdown, SeverityTag } from './SeverityTag';
import { useLintChange } from './useLintChange';
import './lint.css';

export function LintToolSettings(props: { readonly projectPath: string; readonly tool: LintTool; readonly editable: boolean }) {
  const translate = useTranslate();
  const lint = useLintAuditsState();
  const status = lintToolStatus(lint, props.tool);
  const { dialog, change } = useLintChange(props.projectPath);
  const [search, setSearch] = useState('');
  const [showOff, setShowOff] = useState(false);
  const [closed, setClosed] = useState<ReadonlySet<LintCategory>>(new Set());
  const [editing, setEditing] = useState<LintAudit | undefined>(undefined);
  const [renaming, setRenaming] = useState<LintAudit | undefined>(undefined);
  const [custom, setCustom] = useState(false);
  const [picking, setPicking] = useState(false);
  const audits = status?.audits ?? [];
  const recommended = status?.recommended ?? [];
  const words = search
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const offCount = audits.filter((audit) => !audit.enabled).length;
  const shown = audits.filter((audit) => (showOff || audit.enabled) && matches(audit, auditTitle(audit, recommended), words));
  const runs = status?.setup.state === 'configured' || status?.setup.state === 'needs-wiring';
  const name = toolName(props.tool);
  const actions: AuditRowActions = {
    editable: props.editable,
    setSeverity: (audit, severity) =>
      void change({
        operation: { kind: 'set-severity', tool: props.tool, ruleId: audit.ruleId, severity },
        title: translate('auditsUi.lint.severityChange.title', { title: auditTitle(audit, recommended), severity: translate(SEVERITY_KEYS[severity]) }),
        summary: translate(SEVERITY_HINT_KEYS[severity]),
        applyLabel: translate('ui.apply'),
        done: translate('auditsUi.lint.severityChange.done', { title: auditTitle(audit, recommended), severity: translate(SEVERITY_KEYS[severity]) }),
      }),
    rename: setRenaming,
    editOptions: setEditing,
    remove: (audit) =>
      void change({
        operation: { kind: 'remove-rule', tool: props.tool, ruleId: audit.ruleId },
        title: translate('auditsUi.lint.remove.title', { title: auditTitle(audit, recommended) }),
        summary: translate('auditsUi.lint.remove.summary', { file: audit.source.file, tool: name }),
        applyLabel: translate('auditsUi.lint.remove.apply'),
        danger: true,
        done: translate('auditsUi.lint.remove.done', { title: auditTitle(audit, recommended) }),
      }),
    openDocs: (url) =>
      void openExternalURL(url).catch((error: unknown) => reportActionToast(error instanceof Error ? error.message : String(error), 'error', [])),
  };
  return (
    <div className="lint-settings" data-lint-settings={props.tool}>
      <LintToolsSection projectPath={props.projectPath} tools={[props.tool]} emptyCard="rows" />
      {status !== undefined && runs && (
        <>
          <div className="lint-settings-toolbar">
            <SearchField label={translate('auditsUi.lint.settings.search', { tool: name })} value={search} onChange={setSearch} />
            {offCount > 0 && (
              <button
                className={`audits-pill-toggle ${showOff ? 'on' : ''}`}
                role="switch"
                aria-checked={showOff}
                onClick={() => setShowOff((value) => !value)}
              >
                {translate('auditsUi.lint.settings.showOff', { count: offCount })}
              </button>
            )}
            {props.editable && (
              <MoreMenu
                className="lint-add-button"
                title={translate('auditsUi.add.button')}
                icon={
                  <>
                    <PlusIcon size={12} />
                    {translate('auditsUi.add.button')}
                  </>
                }
                width={240}
                items={[
                  {
                    label: translate('auditsUi.lint.addRecommendedMenu'),
                    disabled: !recommended.some((entry) => entry.state === 'available'),
                    onSelect: () => setPicking(true),
                  },
                  { label: translate('auditsUi.lint.custom.menu'), onSelect: () => setCustom(true) },
                ]}
              />
            )}
          </div>
          {shown.length === 0 && <p className="audits-note">{translate(audits.length === 0 ? 'auditsUi.lint.settings.none' : 'auditsUi.empty.nothing')}</p>}
          {LINT_CATEGORIES.map((category) => {
            const inCategory = shown.filter((audit) => audit.category === category);
            if (inCategory.length === 0) {
              return undefined;
            }
            const open = !closed.has(category) || words.length > 0;
            return (
              <CategoryGroup
                key={category}
                title={translate(LINT_CATEGORY_KEYS[category])}
                summary={translate('auditsUi.lint.settings.on', { on: inCategory.filter((audit) => audit.enabled).length, total: inCategory.length })}
                open={open}
                onToggle={() =>
                  setClosed((current) => {
                    const next = new Set(current);
                    if (!next.delete(category)) {
                      next.add(category);
                    }
                    return next;
                  })
                }
                audits={inCategory}
                recommended={recommended}
                actions={actions}
              />
            );
          })}
        </>
      )}
      {renaming !== undefined && (
        <LintRenameDialog
          ruleId={renaming.ruleId}
          title={auditTitle(renaming, recommended)}
          original={originalAuditTitle(renaming, recommended)}
          onClose={() => setRenaming(undefined)}
          onSubmit={(newName) =>
            void renameLintAudit(
              props.projectPath,
              renaming,
              newName,
              newName === undefined
                ? translate('auditsUi.lint.rename.restored', { title: originalAuditTitle(renaming, recommended) })
                : translate('auditsUi.lint.rename.done', { title: newName }),
              translate,
            )
          }
        />
      )}
      {editing !== undefined && (
        <LintOptionsDialog
          audit={editing}
          title={translate('auditsUi.lint.options.title', { title: auditTitle(editing, recommended) })}
          onClose={() => setEditing(undefined)}
          onSubmit={(options) =>
            void change({
              operation: { kind: 'set-options', tool: props.tool, ruleId: editing.ruleId, options },
              title: translate('auditsUi.lint.options.title', { title: auditTitle(editing, recommended) }),
              applyLabel: translate('ui.apply'),
              done: translate('auditsUi.lint.options.done', { title: auditTitle(editing, recommended) }),
            })
          }
        />
      )}
      {custom && (
        <LintCustomRuleDialog
          tool={props.tool}
          audits={audits}
          onClose={() => setCustom(false)}
          onSubmit={(operation, title) =>
            void change({
              operation,
              title,
              applyLabel: translate('auditsUi.lint.custom.apply'),
              done: translate('auditsUi.lint.custom.done', { tool: name }),
            })
          }
        />
      )}
      {picking && <RecommendedPicker projectPath={props.projectPath} tools={[props.tool]} onClose={() => setPicking(false)} />}
      {dialog}
    </div>
  );
}

function matches(audit: LintAudit, title: string, words: readonly string[]): boolean {
  const haystack = `${title} ${audit.ruleId} ${audit.description ?? ''}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

interface AuditRowActions {
  readonly editable: boolean;
  readonly setSeverity: (audit: LintAudit, severity: LintSeverity) => void;
  readonly rename: (audit: LintAudit) => void;
  readonly editOptions: (audit: LintAudit) => void;
  readonly remove: (audit: LintAudit) => void;
  readonly openDocs: (url: string) => void;
}

function CategoryGroup(props: {
  readonly title: string;
  readonly summary: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly audits: readonly LintAudit[];
  readonly recommended: Parameters<typeof auditTitle>[1];
  readonly actions: AuditRowActions;
}) {
  const translate = useTranslate();
  const [shown, setShown] = useState(LINT_ROWS_BATCH);
  return (
    <section className="audits-settings-section lint-settings-group" data-open={props.open ? 'true' : 'false'}>
      <div className="app-role-group-heading audits-settings-heading">
        <button type="button" className="audits-settings-disclosure" aria-expanded={props.open} onClick={props.onToggle}>
          <ChevronRightIcon size={12} />
          <h4>{props.title}</h4>
          <span className="audits-settings-summary">{props.summary}</span>
        </button>
      </div>
      {props.open && (
        <div className="audits-settings-body lint-settings-rows">
          {props.audits.slice(0, shown).map((audit) => (
            <AuditRow key={audit.ruleId} audit={audit} recommended={props.recommended} actions={props.actions} />
          ))}
          {props.audits.length > shown && (
            <button type="button" className="audits-link lint-more" onClick={() => setShown((count) => count + LINT_ROWS_BATCH)}>
              {translate('auditsUi.lint.showMore', { count: Math.min(props.audits.length - shown, LINT_ROWS_BATCH), rest: props.audits.length - shown })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function AuditRow(props: { readonly audit: LintAudit; readonly recommended: Parameters<typeof auditTitle>[1]; readonly actions: AuditRowActions }) {
  const translate = useTranslate();
  const { audit, actions } = props;
  const Icon = LINT_AUDIT_ICON_COMPONENTS[audit.icon];
  const title = auditTitle(audit, props.recommended);
  const description = auditDescription(audit, props.recommended);
  const docs = audit.docsUrl;
  const inCode = audit.source.kind === 'code';
  return (
    <div className={`lint-audit-row ${audit.enabled ? '' : 'off'}`} data-lint-rule={audit.ruleId}>
      <span className="lint-audit-icon" aria-hidden="true">
        <Icon size={14} />
      </span>
      <span className="lint-audit-text">
        <span className="lint-audit-title">
          <span data-tooltip={title}>{title}</span>
          {description !== undefined && description !== title && <InfoHint text={description} />}
        </span>
        <span className="lint-audit-id" data-tooltip={audit.ruleId}>
          {audit.ruleId}
        </span>
      </span>
      {docs !== undefined && (
        <button
          type="button"
          className="ghost audits-icon-button"
          aria-label={translate('auditsUi.lint.docsFor', { title })}
          data-tooltip={translate('auditsUi.lint.docs')}
          onClick={() => actions.openDocs(docs)}
        >
          <ExternalIcon size={12} />
        </button>
      )}
      {inCode || !actions.editable ? (
        <span
          className="lint-readonly"
          role="note"
          aria-label={inCode ? translate('auditsUi.lint.inCode', { file: audit.source.file }) : translate(SEVERITY_KEYS[audit.severity])}
          data-tooltip={inCode ? translate('auditsUi.lint.inCode', { file: audit.source.file }) : undefined}
        >
          <SeverityTag severity={audit.severity} />
          {inCode && <LockIcon size={11} />}
        </span>
      ) : (
        <SeverityDropdown<LintSeverity>
          ariaLabel={translate('auditsUi.lint.severityFor', { title })}
          value={audit.severity}
          choices={LINT_SEVERITIES}
          onChange={(severity) => actions.setSeverity(audit, severity)}
        />
      )}
      {actions.editable ? (
        <MoreMenu
          className="audits-icon-button"
          title={translate('auditsUi.more')}
          width={190}
          items={[
            { label: translate('auditsUi.lint.rename.menu'), onSelect: () => actions.rename(audit) },
            // A rule set in code keeps its config as it is: only its name, which is Stacki's own, changes from here.
            !inCode && { label: translate('auditsUi.lint.options.menu'), onSelect: () => actions.editOptions(audit) },
            !inCode && { label: translate('auditsUi.lint.remove.menu'), danger: true, onSelect: () => actions.remove(audit) },
          ]}
        />
      ) : (
        <span className="lint-audit-menu-space" aria-hidden="true" />
      )}
    </div>
  );
}
