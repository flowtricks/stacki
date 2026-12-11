// The Audits panel's "Silenced" view (docs/audits.md, "Silencing"): everything the project keeps quiet, in one place,
// so a hidden warning is never a surprise and each one can be restored.
//   - Stacki's own checks, as `.stacki/audits.json` keeps them: findings silenced one by one, and whole files, grouped
//     by file (an entry the audit no longer reports is still listed, so it can be removed). "Restore all" asks first.
//   - Comments in the code: every disable comment the project's ESLint, Oxlint and Stylelint read, whoever wrote it
//     (Stacki, a person or an AI), grouped by file: the rule, how far it reaches, the reason. A click goes to the
//     place as a finding's does; Restore takes exactly that rule out of its comment.
//   - Off everywhere: rules turned off in a config the project or Stacki wrote, and Stacki's checks turned off.
//     Restore turns them back on.
import { useState } from 'react';
import type { AuditCheckId, AuditFinding } from '../../../shared/page/auditFindings';
import { ignoredEntryCount, ignoredGroups, type IgnoredFindingRow } from '../../../shared/properties/auditIgnoreList';
import type { AuditIgnores } from '../../../shared/properties/auditIgnores';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import { chooseLintAuditIcon } from '../../../shared/properties/lintAudits/lintAuditIcon';
import type { LintAudit, LintSilence, LintToolStatus } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { AUDIT_ICONS, LINT_AUDIT_ICON_COMPONENTS } from './AuditIcons';
import { FileKindIcon, type Actions } from './AuditsPanel';
import { GrowingRows } from './GrowingRows';
import { silencedRules } from './lint/lintSilenceActions';
import { auditTitle, toolName } from './lint/lintText';
import { useAuditText } from './useAuditText';

export interface SilencedListProps {
  readonly findings: readonly AuditFinding[];
  readonly ignores: AuditIgnores;
  readonly actions: Actions;
  readonly silences: readonly LintSilence[];
  readonly tools: readonly LintToolStatus[];
  readonly checksOff: readonly AuditCheckId[];
  readonly onGo: (silence: LintSilence) => void;
  readonly onRestore: (silence: LintSilence, title: string) => void;
  readonly onRestoreRule: (audit: LintAudit, title: string) => void;
  readonly onTurnOn: (check: AuditCheckId) => void;
}

/** Files, and entries under a file, drawn at a time. */
const SILENCED_FILES_BATCH = 50;
const SILENCED_ROWS_BATCH = 100;

/** How many things are silenced: Stacki's entries, the rules comments silence, the rules and checks off everywhere. */
export function silencedCount(input: Pick<SilencedListProps, 'ignores' | 'silences' | 'tools' | 'checksOff'>): number {
  const rules = input.tools.reduce((sum, tool) => sum + silencedRules(tool.audits).length, 0);
  return ignoredEntryCount(input.ignores) + input.silences.length + rules + input.checksOff.length;
}

export function SilencedList(props: SilencedListProps) {
  const translate = useTranslate();
  const groups = ignoredGroups(props.findings, props.ignores);
  const offRules = props.tools.flatMap((tool) => silencedRules(tool.audits).map((audit) => ({ audit, tool })));
  const files = byFile(props.silences);
  if (groups.length === 0 && files.length === 0 && offRules.length === 0 && props.checksOff.length === 0) {
    return <p className="audits-note">{translate('auditsUi.silenced.empty')}</p>;
  }
  return (
    <div className="audits-ignored">
      {groups.length > 0 && <BuiltinSection groups={groups} ignores={props.ignores} actions={props.actions} />}
      {files.length > 0 && (
        <section className="audits-silenced-section" aria-label={translate('auditsUi.silenced.inCode')}>
          <div className="audits-silenced-heading">{translate('auditsUi.silenced.inCode')}</div>
          <GrowingRows listKey="in-code" items={files} batch={SILENCED_FILES_BATCH}>
            {([file, silences]) => (
              <div key={file} className="audits-ignored-group">
                <div className="list-item audits-row audits-group-row">
                  <FileKindIcon file={file} kind={undefined} />
                  <span className="label audits-title" data-tooltip={file}>
                    {file.split('/').pop() ?? file}
                  </span>
                </div>
                <GrowingRows listKey={file} items={silences} batch={SILENCED_ROWS_BATCH}>
                  {(silence, index) => (
                    <SilenceRow key={`${silence.tool}:${silence.ruleId ?? ''}:${silence.lines.join(',')}:${index}`} silence={silence} {...props} />
                  )}
                </GrowingRows>
              </div>
            )}
          </GrowingRows>
        </section>
      )}
      {(offRules.length > 0 || props.checksOff.length > 0) && (
        <section className="audits-silenced-section" aria-label={translate('auditsUi.silenced.everywhere')}>
          <div className="audits-silenced-heading">{translate('auditsUi.silenced.everywhere')}</div>
          {offRules.map(({ audit, tool }) => (
            <OffRuleRow
              key={`${audit.tool}:${audit.ruleId}`}
              audit={audit}
              title={auditTitle(audit, tool.recommended)}
              busy={props.actions.busy}
              onRestore={props.onRestoreRule}
            />
          ))}
          {props.checksOff.map((check) => (
            <OffCheckRow key={check} check={check} busy={props.actions.busy} onTurnOn={props.onTurnOn} />
          ))}
        </section>
      )}
    </div>
  );
}

function BuiltinSection(props: { readonly groups: ReturnType<typeof ignoredGroups>; readonly ignores: AuditIgnores; readonly actions: Actions }) {
  const translate = useTranslate();
  const [confirming, setConfirming] = useState(false);
  const total = ignoredEntryCount(props.ignores);
  return (
    <section className="audits-silenced-section" aria-label={translate('auditsUi.silenced.stacki')}>
      <div className="audits-silenced-heading">
        <span>{translate('auditsUi.silenced.stacki')}</span>
        <button className="audits-link" disabled={props.actions.busy} onClick={() => setConfirming(true)}>
          {translate('auditsUi.silenced.restoreAll')}
        </button>
      </div>
      {confirming && (
        <div className="audits-inset audits-actions" role="alertdialog" aria-label={translate('auditsUi.silenced.restoreAll')}>
          <span>{translate('auditsUi.silenced.restoreAllConfirm', { count: total })}</span>
          <button
            className="audits-link"
            onClick={() => {
              setConfirming(false);
              void props.actions.unignoreAll();
            }}
          >
            {translate('auditsUi.silenced.restoreAll')}
          </button>
          <button className="audits-link muted" onClick={() => setConfirming(false)}>
            {translate('ui.cancel')}
          </button>
        </div>
      )}
      <GrowingRows listKey="stacki" items={props.groups} batch={SILENCED_FILES_BATCH}>
        {(group) => (
          <div key={group.file} className="audits-ignored-group" aria-label={group.file}>
            <div className="list-item audits-row audits-group-row">
              <FileKindIcon file={group.file} kind={undefined} />
              <span className="label audits-title" data-tooltip={group.file}>
                {group.file}
              </span>
            </div>
            {group.page !== undefined && (
              <BuiltinRow
                title={translate('auditsUi.silenced.pageWhole')}
                note={[
                  ...(group.page.reason === undefined ? [] : [group.page.reason]),
                  group.page.count === 0 ? translate('auditsUi.silenced.stale') : translate('auditsUi.silenced.pageCount', { count: group.page.count }),
                ].join(' · ')}
                busy={props.actions.busy}
                onRestore={() => void props.actions.unignorePage(group.file)}
              />
            )}
            <GrowingRows listKey={group.file} items={group.findings} batch={SILENCED_ROWS_BATCH}>
              {(row) => (
                <BuiltinRow
                  key={row.id}
                  title={row.label}
                  note={rowNote(row, translate('auditsUi.silenced.stale'))}
                  busy={props.actions.busy}
                  onRestore={() => void props.actions.unignoreIds([row.id])}
                />
              )}
            </GrowingRows>
          </div>
        )}
      </GrowingRows>
    </section>
  );
}

/** One of Stacki's own entries: what it hides over its reason and whether the audit still reports it, and Restore. */
function BuiltinRow(props: { readonly title: string; readonly note: string | undefined; readonly busy: boolean; readonly onRestore: () => void }) {
  const translate = useTranslate();
  return (
    <div className="list-item audits-row audits-silenced-row">
      <span className="audits-occurrence-text">
        <span className="label audits-title" data-tooltip={props.title}>
          {props.title}
        </span>
        {props.note !== undefined && (
          <span className="audits-note-line" data-tooltip={props.note}>
            {props.note}
          </span>
        )}
      </span>
      <button className="audits-link" disabled={props.busy} onClick={props.onRestore}>
        {translate('auditsUi.silence.restore')}
      </button>
    </div>
  );
}

function SilenceRow(props: SilencedListProps & { readonly silence: LintSilence }) {
  const translate = useTranslate();
  const { silence } = props;
  const audit = props.tools.find((tool) => tool.tool === silence.tool)?.audits.find((candidate) => candidate.ruleId === silence.ruleId);
  const recommended = props.tools.find((tool) => tool.tool === silence.tool)?.recommended ?? [];
  const title = silence.ruleId === undefined ? translate('auditsUi.silenced.everyRule') : audit === undefined ? silence.ruleId : auditTitle(audit, recommended);
  const icon =
    audit?.icon ??
    chooseLintAuditIcon({ tool: silence.tool, ruleId: silence.ruleId ?? '', category: silence.tool === 'stylelint' ? 'css' : 'code', title }).icon;
  const Icon = LINT_AUDIT_ICON_COMPONENTS[icon];
  const reach = reachText(silence, translate);
  const note = silence.reason === undefined ? reach : `${reach} · ${silence.reason}`;
  const go = (): void => props.onGo(silence);
  return (
    <div className="list-item audits-row audits-silenced-row" role="button" tabIndex={0} onClick={go} onKeyDown={onKey(go)}>
      <span className="icon audits-icon">
        <Icon size={14} />
      </span>
      <span className="audits-occurrence-text">
        <span className="label audits-title" data-tooltip={silence.ruleId === undefined ? title : `${title} (${silence.ruleId})`}>
          {title}
        </span>
        <span className="audits-note-line" data-tooltip={note}>
          {note}
        </span>
      </span>
      <span className="lint-source-tag">{toolName(silence.tool)}</span>
      <button
        className="audits-link"
        disabled={props.actions.busy}
        onClick={(event) => {
          event.stopPropagation();
          props.onRestore(silence, title);
        }}
      >
        {translate('auditsUi.silence.restore')}
      </button>
    </div>
  );
}

function OffRuleRow(props: {
  readonly audit: LintAudit;
  readonly title: string;
  readonly busy: boolean;
  readonly onRestore: (audit: LintAudit, title: string) => void;
}) {
  const translate = useTranslate();
  const Icon = LINT_AUDIT_ICON_COMPONENTS[props.audit.icon];
  const note = translate('auditsUi.silenced.offIn', { file: props.audit.source.file });
  return (
    <div className="list-item audits-row audits-silenced-row">
      <span className="icon audits-icon">
        <Icon size={14} />
      </span>
      <span className="audits-occurrence-text">
        <span className="label audits-title" data-tooltip={`${props.title} (${props.audit.ruleId})`}>
          {props.title}
        </span>
        <span className="audits-note-line" data-tooltip={note}>
          {note}
        </span>
      </span>
      <span className="lint-source-tag">{toolName(props.audit.tool)}</span>
      <button className="audits-link" disabled={props.busy} onClick={() => props.onRestore(props.audit, props.title)}>
        {translate('auditsUi.silence.restore')}
      </button>
    </div>
  );
}

function OffCheckRow(props: { readonly check: AuditCheckId; readonly busy: boolean; readonly onTurnOn: (check: AuditCheckId) => void }) {
  const translate = useTranslate();
  const auditText = useAuditText();
  const Icon = AUDIT_ICONS[props.check];
  const title = auditText.checkTitle(props.check);
  return (
    <div className="list-item audits-row audits-silenced-row">
      <span className="icon audits-icon">
        <Icon size={14} />
      </span>
      <span className="audits-occurrence-text">
        <span className="label audits-title" data-tooltip={title}>
          {title}
        </span>
        <span className="audits-note-line">{translate('auditsUi.silenced.checkOff')}</span>
      </span>
      <span className="lint-source-tag">{translate('auditsUi.silenced.stackiTag')}</span>
      <button className="audits-link" disabled={props.busy} onClick={() => props.onTurnOn(props.check)}>
        {translate('auditsUi.silence.restore')}
      </button>
    </div>
  );
}

/** How far a comment reaches, in plain words. */
export function reachText(silence: Pick<LintSilence, 'kind' | 'fromLine' | 'toLine'>, translate: Translator): string {
  switch (silence.kind) {
    case 'spot':
      return translate('auditsUi.silenced.reach.spot', { line: silence.fromLine });
    case 'range':
      return translate('auditsUi.silenced.reach.range', { from: silence.fromLine, to: silence.toLine ?? silence.fromLine });
    case 'file':
      return translate('auditsUi.silenced.reach.file');
    case 'rest':
      return translate('auditsUi.silenced.reach.rest', { line: silence.fromLine });
    default: {
      const exhaustive: never = silence.kind;
      return exhaustive;
    }
  }
}

/** The silences by file, in file order; the walk is over the list once. */
function byFile(silences: readonly LintSilence[]): readonly (readonly [string, readonly LintSilence[]])[] {
  const files = new Map<string, LintSilence[]>();
  for (const silence of silences) {
    const list = files.get(silence.file);
    if (list === undefined) {
      files.set(silence.file, [silence]);
    } else {
      list.push(silence);
    }
  }
  return [...files].sort(([first], [second]) => first.localeCompare(second));
}

/** A row's quiet line: the reason someone left, and whether the audit still reports it; nothing for a plain, live entry. */
function rowNote(row: Pick<IgnoredFindingRow, 'reason' | 'live'>, stale: string): string | undefined {
  const parts = [...(row.reason === undefined ? [] : [row.reason]), ...(row.live ? [] : [stale])];
  return parts.length === 0 ? undefined : parts.join(' · ');
}

function onKey(activate: () => void): (event: React.KeyboardEvent) => void {
  return (event) => {
    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      activate();
    }
  };
}
