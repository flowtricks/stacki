// The app's own checkbox: a button with `role="checkbox"`, drawn by the app rather than the operating system, so it
// looks and behaves the same in every theme and window. Its box is a fill (no border): a soft fill when clear, the
// accent with a white check when ticked, the accent with a dash when only some of what it stands for is (`'mixed'`). A disabled box that is ticked reads as "already chosen": the accent, dimmed.
// Space and Enter toggle it, as a native checkbox; the label is the button's accessible name.
import type { ReactNode } from 'react';
import { CheckIcon } from './Icons';
import './checkBox.css';

export function CheckBox(props: {
  /** `'mixed'` is for a box over a group, when only some of the group is ticked. */
  readonly checked: boolean | 'mixed';
  readonly disabled?: boolean;
  /** The accessible name; drawn beside the box unless `children` draws the row's content instead. */
  readonly label: string;
  readonly onToggle: () => void;
  /** What the row shows beside the box; the label alone when absent. */
  readonly children?: ReactNode;
  readonly className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={props.checked}
      aria-label={props.children === undefined ? undefined : props.label}
      disabled={props.disabled === true}
      className={`ui-check${props.className === undefined ? '' : ` ${props.className}`}`}
      onClick={props.onToggle}
    >
      <span className="ui-check-box" aria-hidden="true">
        {props.checked === true && <CheckIcon size={10} />}
        {props.checked === 'mixed' && <span className="ui-check-dash" />}
      </span>
      {props.children ?? <span className="ui-check-label">{props.label}</span>}
    </button>
  );
}
