// A row's box, and the header's box for every shown row. The app has no shared
// styled checkbox (controls.css only tints the native one, which draws a bright
// white square on this dark table), so the box is drawn here as a filled square
// in the app's colours with the app's own check icon, over a real checkbox that
// stays transparent on top of it: the keyboard, screen readers and the click all
// reach the native control. The label fills the box column, so a finger has the
// whole 44px cell to hit.
import { CheckIcon } from '../../../ui/Icons';

export function TableCheck(props: {
  readonly label: string;
  readonly state: 'on' | 'off' | 'mixed';
  /** Rows are chosen with the pointer; the grid itself holds keyboard focus. */
  readonly focusable: boolean;
  readonly onChange: () => void;
}) {
  return (
    <label className={`cms-table-check is-${props.state}`}>
      <input
        type="checkbox"
        className="cms-table-check-input"
        aria-label={props.label}
        tabIndex={props.focusable ? 0 : -1}
        checked={props.state === 'on'}
        ref={(element) => {
          if (element !== null) {
            element.indeterminate = props.state === 'mixed';
          }
        }}
        onChange={props.onChange}
      />
      <span className="cms-table-check-box" aria-hidden="true">
        {props.state === 'on' && <CheckIcon size={10} />}
        {props.state === 'mixed' && <span className="cms-table-check-dash" />}
      </span>
    </label>
  );
}
