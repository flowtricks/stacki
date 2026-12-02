// One setting as one compact line: a small icon, the label, and the control at the line's end (a switch, a compact
// dropdown showing the current value, a small input or a quiet value). The help text is the label's tip, never a
// paragraph and never an info mark. A control that needs width (a list of domains, a web address) is `wide`: it sits
// beside the label when the group is wide and drops under the label in a narrow panel. `below` always sits under the
// label, aligned with its text (chips, a value written in code). The row is a labelled group, so keyboard focus moves
// row by row through its controls and a screen reader names the row before its control.
import { useId, type ReactNode } from 'react';
import { useHelpTip } from './useHelpTip';
import './settingsList.css';

/** Markers a caller keeps on the row for tests and requests (`data-field`, `data-state`). */
export type SettingsRowAttributes = Readonly<Record<`data-${string}`, string>>;

export interface SettingsRowProps {
  /** The row's small icon; a `follow` row has none, so its label lines up under the label above. */
  readonly icon?: ReactNode;
  readonly label: string;
  /** The setting's explanation, shown as a tip on the label. */
  readonly help?: string;
  /** The control at the line's end. */
  readonly control?: ReactNode;
  /** A control that needs width: beside the label when there is room, under it when there is not. */
  readonly wide?: ReactNode;
  /** What always sits under the label: chips, a value as written. */
  readonly below?: ReactNode;
  /** `follow` indents the row under the one before it, for a setting that only applies once that one is on. */
  readonly tone?: 'plain' | 'follow';
  readonly attributes?: SettingsRowAttributes;
}

export function SettingsRow({ icon, label, help, control, wide, below, tone, attributes }: SettingsRowProps) {
  const labelId = useId();
  const tip = useHelpTip(help);
  return (
    <div
      {...attributes}
      className="settings-row"
      data-tone={tone ?? 'plain'}
      role="group"
      aria-labelledby={labelId}
      aria-describedby={tip.describedBy}
      {...tip.rowHandlers}
    >
      {icon !== undefined && (
        <span className="settings-row-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="settings-row-label" id={labelId}>
        <span ref={tip.anchorRef} className="settings-help-anchor" data-help={help === undefined ? undefined : ''} {...tip.labelHandlers}>
          {label}
        </span>
      </span>
      {control !== undefined && <span className="settings-row-control">{control}</span>}
      {wide !== undefined && <span className="settings-row-wide">{wide}</span>}
      {below !== undefined && <span className="settings-row-below">{below}</span>}
      {tip.node}
    </div>
  );
}
