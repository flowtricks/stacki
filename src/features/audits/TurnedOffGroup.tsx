// The Audits panel's "Turned off (N)" group: the checks the project turned off, gathered at the bottom of the list so the
// list above holds only what runs. A disclosure button opens it in place (closed by default, remembered per project); each
// row is the check's icon and name with its switch at the end to turn it back on. No check off, no group.
import { useId, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import type { AuditCheckId } from '../../../shared/page/auditFindings';
import { AUDIT_ICONS } from './AuditIcons';
import { Switch } from '../../ui/Switch';
import { ChevronRightIcon } from '../../ui/Icons';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { useAuditText } from './useAuditText';
import { storedOffOpen, storeOffOpen } from './auditSwitches';

export interface TurnedOffGroupProps {
  readonly projectPath: string;
  readonly checks: readonly AuditCheckId[];
  /** Turns the check back on. */
  readonly onTurnOn: (check: AuditCheckId) => void;
}

export function TurnedOffGroup(props: TurnedOffGroupProps) {
  const translate = useTranslate();
  const [open, setOpen] = useState(() => storedOffOpen(props.projectPath));
  const bodyId = useId();
  if (props.checks.length === 0) {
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
        {translate('auditsUi.off.group', { count: props.checks.length })}
      </button>
      {open && (
        <div id={bodyId} className="audits-off-body" role="list">
          {props.checks.map((check) => (
            <OffRow key={check} check={check} onTurnOn={props.onTurnOn} />
          ))}
        </div>
      )}
    </div>
  );
}

function OffRow(props: { readonly check: AuditCheckId; readonly onTurnOn: (check: AuditCheckId) => void }) {
  const translate = useTranslate();
  const auditText = useAuditText();
  const name = auditText.checkTitle(props.check);
  assert(name.length > 0, 'OffRow: a check has a name');
  const Icon = AUDIT_ICONS[props.check];
  return (
    <div className="audits-off-row" role="listitem">
      <span className="audits-off-icon">
        <Icon size={14} />
      </span>
      <span className="audits-off-name" data-tooltip={name}>
        {name}
      </span>
      <Switch label={translate('auditsUi.off.run', { name })} checked={false} onToggle={() => props.onTurnOn(props.check)} />
    </div>
  );
}
