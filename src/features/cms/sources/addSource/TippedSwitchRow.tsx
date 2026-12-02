// A source step's switch with its label and a tooltip on the label, laid out the same in every kind's step (the
// saved-copy switch of a sheet, an API and a feed): the label first, filling the row, a gap, then the switch at the
// end. The tooltip sits on the label text only, so the row itself stays one flex row whatever wraps it; a wrapper
// around the whole row used to collapse it to its content and leave the label against the switch.
import type { SwitchProps } from '../../../../ui/Switch';
import { Switch } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import { assert } from '../../../../../shared/core/assert';

export function TippedSwitchRow(props: SwitchProps & { readonly tip: string }) {
  assert(props.label.length > 0, 'A switch row shows its label');
  assert(props.tip.length > 0, 'A switch row’s tooltip says something');
  return (
    <label className="ui-switch-row source-switch-row">
      <TipAnchor text={props.tip}>
        <span className="ui-switch-row-label">{props.label}</span>
      </TipAnchor>
      <Switch label={props.label} checked={props.checked} disabled={props.disabled ?? false} onToggle={props.onToggle} />
    </label>
  );
}
