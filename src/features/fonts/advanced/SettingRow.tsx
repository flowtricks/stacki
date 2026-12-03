// The frame of one advanced setting, drawn as the Props panel draws a field (styles.css `.props-field`): its name
// above with its "?" (what it does, and the Astro version that reads it; FieldHelp.tsx), its control below at the full width
// of the card, or, when astro.config writes it as code, a quiet "Set in code" chip whose tip says the `{}` view shows
// it. A switch is the one control that sits at the end of the name's line, as the Props panel's switches do. What a
// field may carry at the end of its name's line (a changed mark and its undo) is the caller's `end`.
import type { ReactNode } from 'react';
import type { AdvancedKey } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import TipAnchor from '../../../ui/TipAnchor';
import { FieldHelp } from '../card/FieldHelp';
import { ROW_KEYS, rowTip } from './advancedModel';

export type RowStatus = 'unset' | 'value' | 'code';

export function SettingRow({
  name,
  status,
  version,
  layout,
  end,
  children,
}: {
  readonly name: AdvancedKey;
  readonly status: RowStatus;
  readonly version: string | undefined;
  /** `switch`: the control ends the name's line; `field`: it takes the card's width below the name. */
  readonly layout: 'switch' | 'field';
  /** What ends the name's line besides a switch: a changed mark and its undo. */
  readonly end?: ReactNode;
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  const label = translate(ROW_KEYS[name].label);
  return (
    <div className={`props-field fonts-setting is-${layout}`} data-setting={name} data-status={status}>
      <div className="props-label-row fonts-setting-head">
        <span className="prop-label fonts-setting-name">{label}</span>
        <FieldHelp text={rowTip(translate, name, version)} />
        {status === 'code' && (
          <TipAnchor text={translate('fonts.advanced.codeHelp')} className="fonts-setting-code">
            <span tabIndex={0} className="fonts-code-chip">
              {translate('fonts.advanced.setInCode')}
            </span>
          </TipAnchor>
        )}
        {end}
        {layout === 'switch' && status !== 'code' && <span className="fonts-setting-switch">{children}</span>}
      </div>
      {layout === 'field' && status !== 'code' && <div className="fonts-setting-body">{children}</div>}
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
      <button type="button" className="fonts-draft-review" disabled={problem !== undefined} data-draft-review="" onClick={onReview}>
        {translate('fonts.addDialog.review')}
      </button>
    </TipAnchor>
  );
}
