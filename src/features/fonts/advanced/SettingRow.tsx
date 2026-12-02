// The frame of one advanced setting inside its group: its name (what it does is the name's tip, with the Astro
// version that reads it), and either its control or, when astro.config writes it as code, a quiet "Set in code"
// chip whose tip says the `{}` view shows it. Resetting is the group's one reset (AdvancedGroup.tsx), not a
// button per setting.
import type { ReactNode } from 'react';
import type { AdvancedKey } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import TipAnchor from '../../../ui/TipAnchor';
import { ROW_KEYS, rowTip } from './advancedModel';

export type RowStatus = 'unset' | 'value' | 'code';

export function SettingRow({
  name,
  status,
  version,
  layout,
  children,
}: {
  readonly name: AdvancedKey;
  readonly status: RowStatus;
  readonly version: string | undefined;
  /** `inline`: the control sits at the row's end (a switch, a dropdown); `stacked`: it takes the row's width below. */
  readonly layout: 'inline' | 'stacked';
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  const label = translate(ROW_KEYS[name].label);
  return (
    <div className={`fonts-setting fonts-setting-${layout}`} data-setting={name} data-status={status}>
      <div className="fonts-setting-head">
        <TipAnchor text={rowTip(translate, name, version)} className="fonts-setting-name">
          <span tabIndex={0}>{label}</span>
        </TipAnchor>
        {status === 'code' && (
          <TipAnchor text={translate('fonts.advanced.codeHelp')} className="fonts-setting-code">
            <span tabIndex={0} className="fonts-code-chip">
              {translate('fonts.advanced.setInCode')}
            </span>
          </TipAnchor>
        )}
        {layout === 'inline' && status !== 'code' && <span className="fonts-setting-control">{children}</span>}
      </div>
      {layout === 'stacked' && status !== 'code' && <div className="fonts-setting-body">{children}</div>}
    </div>
  );
}

/**
 * A draft's Review changes button: shown only once the draft differs (ten idle buttons would crowd the section),
 * off while it does not pass, the reason in its tip.
 */
export function DraftReview({
  problem,
  changed,
  onReview,
}: {
  readonly problem: string | undefined;
  readonly changed: boolean;
  readonly onReview: () => void;
}) {
  const translate = useTranslate();
  if (!changed) {
    return undefined;
  }
  return (
    <TipAnchor text={problem}>
      <button type="button" className="fonts-draft-review" disabled={!changed || problem !== undefined} data-draft-review="" onClick={onReview}>
        {translate('fonts.addDialog.review')}
      </button>
    </TipAnchor>
  );
}
