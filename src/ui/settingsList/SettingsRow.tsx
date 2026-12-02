// One setting as a plain row, in one layout for every setting. In a narrow group the label sits on top and the
// control below it at full width, so every control shares one left edge and one width; a switch is the only
// control beside its label. In a wide group (560px and up) the label and the control are two aligned columns, the
// control column a fixed width. The label is plain text (no icon); its help is the label's tip; small cues (a
// "changed" dot, a version chip) follow the label, and small actions (reset, "Open") end the label's line. `below`
// sits under the control: chips, a value as written. The row is a labelled group, so keyboard focus moves row by
// row and a screen reader names the row before its control.
import { useId, type ReactNode } from 'react';
import { HighlightedLabel } from './settingsQuery';
import { useHelpTip } from './useHelpTip';
import './settingsList.css';

/** Markers a caller keeps on the row for tests and requests (`data-field`, `data-state`). */
export type SettingsRowAttributes = Readonly<Record<`data-${string}`, string>>;

export interface SettingsRowProps {
  readonly label: string;
  /** The setting's explanation, shown as a tip on the label. */
  readonly help?: string;
  /** Small marks after the label: a changed dot, a chip. */
  readonly cues?: ReactNode;
  /** Small actions at the end of the label's line: reset, "Open", "Manage". */
  readonly actions?: ReactNode;
  /** The control: a field (full width under the label, or the fixed control column) or a switch (beside the label). */
  readonly control?: ReactNode;
  readonly controlKind?: 'field' | 'switch';
  /** What sits under the control: chips, a value as written. */
  readonly below?: ReactNode;
  readonly attributes?: SettingsRowAttributes;
}

export function SettingsRow({ label, help, cues, actions, control, controlKind, below, attributes }: SettingsRowProps) {
  const labelId = useId();
  const tip = useHelpTip(help);
  const kind = control === undefined ? 'none' : (controlKind ?? 'field');
  return (
    <div
      {...attributes}
      className="settings-row"
      data-control={kind}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={tip.describedBy}
      {...tip.rowHandlers}
    >
      <div className="settings-row-head">
        <span className="settings-row-label" id={labelId}>
          <span ref={tip.anchorRef} className="settings-help-anchor" data-help={help === undefined ? undefined : ''} {...tip.labelHandlers}>
            <HighlightedLabel text={label} />
          </span>
        </span>
        {cues !== undefined && <span className="settings-row-cues">{cues}</span>}
        {actions !== undefined && <span className="settings-row-actions">{actions}</span>}
      </div>
      {control !== undefined && <div className="settings-row-control">{control}</div>}
      {below !== undefined && <div className="settings-row-below">{below}</div>}
      {tip.node}
    </div>
  );
}
