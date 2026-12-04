// One setting as a plain row, in one layout for every setting at every width (the Props panel's field language): the
// label sits on top and the control below it at full width, so every control shares one left edge and one width; a
// switch is the only control beside its label. The label is plain text; its help is the app's one "?" tip right after it
// (src/ui/PropTip.tsx, the same one prop labels carry), so a designer sees there is an explanation; small cues (a
// "changed" dot, a version chip) follow the label, and small actions (reset, "Open") end the label's line. `below`
// sits under the control: chips, a value as written. The row is a labelled group, so keyboard focus moves row by
// row and a screen reader names the row before its control.
import { useId, type ReactNode } from 'react';
import PropTip from '../PropTip';
import { HighlightedLabel } from './settingsQuery';
import './settingsList.css';

/** Markers a caller keeps on the row for tests and requests (`data-field`, `data-state`). */
export type SettingsRowAttributes = Readonly<Record<`data-${string}`, string>>;

export interface SettingsRowProps {
  readonly label: string;
  /** The setting's explanation, one or two plain sentences, shown by the "?" after the label. */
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
  /** Draws the label inside the caller's own wrapper (a set value's blue label with its reset menu). */
  readonly labelAs?: ((label: ReactNode) => ReactNode) | undefined;
}

export function SettingsRow({ label, help, cues, actions, control, controlKind, below, attributes, labelAs }: SettingsRowProps) {
  const labelId = useId();
  const kind = control === undefined ? 'none' : (controlKind ?? 'field');
  return (
    <div {...attributes} className="settings-row" data-control={kind} role="group" aria-labelledby={labelId}>
      <div className="settings-row-head">
        <span className="settings-row-label" id={labelId}>
          {labelAs === undefined ? <HighlightedLabel text={label} /> : labelAs(<HighlightedLabel text={label} />)}
          {help !== undefined && help !== '' && (
            <span className="settings-row-tip" data-help="">
              <PropTip text={help} />
            </span>
          )}
        </span>
        {cues !== undefined && <span className="settings-row-cues">{cues}</span>}
        {actions !== undefined && kind !== 'switch' && <span className="settings-row-actions">{actions}</span>}
      </div>
      {control !== undefined && <div className="settings-row-control">{control}</div>}
      {/* A switch row's actions follow the switch, so `{}` ends every row at the same right edge. */}
      {actions !== undefined && kind === 'switch' && <span className="settings-row-actions">{actions}</span>}
      {below !== undefined && <div className="settings-row-below">{below}</div>}
    </div>
  );
}
