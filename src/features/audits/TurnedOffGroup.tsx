// The Audits panel's "Turned off (N)" group: the audits the project turned off, gathered at the bottom of the list so the
// list above holds only what runs. A disclosure button opens it in place (closed by default, remembered per project); each
// row is the audit's icon and name with its switch at the end to turn it back on. A custom audit keeps its ⋯ (edit,
// duplicate, delete after a confirmation); a built-in one says in its tooltip why it cannot be deleted. No audit off, no group.
import { useId, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import { AUDIT_ICONS, ruleIcon } from './AuditIcons';
import { deleteAudit, duplicateAudit } from './CustomAuditDialog';
import MoreMenu from '../../ui/MoreMenu';
import { Switch } from '../../ui/Switch';
import { ChevronRightIcon } from '../../ui/Icons';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useAuditText } from './useAuditText';
import { auditRefKey, offAuditRef, storedOffOpen, storeOffOpen, type AuditRef, type OffAudit } from './auditSwitches';
import type { CustomAudit } from '../../../shared/properties/customAudits';

type Toast = (message: string, kind?: 'info' | 'success' | 'error') => void;

export interface TurnedOffGroupProps {
  readonly projectPath: string;
  readonly audits: readonly OffAudit[];
  /** Turns the audit back on. */
  readonly onTurnOn: (ref: AuditRef) => void;
  /** Opens the editor on custom audit `id`. */
  readonly onEdit: (id: string) => void;
  /** Changes the custom audit list in one write; true once saved. */
  readonly onSave: (change: (audits: readonly CustomAudit[]) => readonly CustomAudit[]) => Promise<boolean>;
  readonly showToast: Toast;
}

export function TurnedOffGroup(props: TurnedOffGroupProps) {
  const translate = useTranslate();
  const [open, setOpen] = useState(() => storedOffOpen(props.projectPath));
  const bodyId = useId();
  if (props.audits.length === 0) {
    return undefined;
  }
  const toggle = (): void => {
    setOpen(!open);
    storeOffOpen(props.projectPath, open ? 'closed' : 'open');
  };
  return (
    <div className={`audits-off ${open ? 'open' : ''}`}>
      <button
        type="button"
        className="audits-off-toggle"
        aria-expanded={open}
        aria-controls={bodyId}
        data-tooltip={translate('auditsUi.off.groupTitle')}
        onClick={toggle}
      >
        <span className="audits-chevron" aria-hidden="true">
          <ChevronRightIcon size={10} />
        </span>
        {translate('auditsUi.off.group', { count: props.audits.length })}
      </button>
      {open && (
        <div id={bodyId} className="audits-off-body" role="list">
          {props.audits.map((audit) => (
            <OffRow key={auditRefKey(offAuditRef(audit))} audit={audit} {...props} />
          ))}
        </div>
      )}
    </div>
  );
}

function OffRow(props: TurnedOffGroupProps & { readonly audit: OffAudit }) {
  const translate = useTranslate();
  const auditText = useAuditText();
  const { audit } = props;
  const name = audit.kind === 'builtin' ? auditText.checkTitle(audit.check) : audit.audit.name;
  assert(name.length > 0, 'OffRow: an audit has a name');
  const Icon = audit.kind === 'builtin' ? AUDIT_ICONS[audit.check] : ruleIcon({ check: 'custom', custom: { ...audit.audit, message: audit.audit.message } });
  return (
    <div className="audits-off-row" role="listitem">
      <span className="audits-off-icon">
        <Icon size={14} />
      </span>
      <span className="audits-off-name" data-tooltip={name}>
        {name}
      </span>
      {audit.kind === 'builtin' ? (
        <span className="audits-off-builtin" data-tooltip={translate('auditsUi.off.builtInTitle')}>
          {translate('auditsUi.off.builtIn')}
        </span>
      ) : (
        <MoreMenu
          className="audits-icon-button"
          title={translate('auditsUi.more')}
          width={180}
          items={[
            { label: translate('customAudits.row.edit'), onSelect: () => props.onEdit(audit.audit.id) },
            { label: translate('customAudits.row.duplicate'), onSelect: () => void duplicateAudit(audit.audit, props, translate) },
            { label: translate('customAudits.row.delete'), danger: true, onSelect: () => void deleteAudit(audit.audit, props, translate) },
          ]}
        />
      )}
      <Switch label={translate('customAudits.list.enabled', { name })} checked={false} onToggle={() => props.onTurnOn(offAuditRef(audit))} />
    </div>
  );
}
