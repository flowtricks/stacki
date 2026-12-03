// The values a bound field's control takes, as the top rows of its chip's
// menu (propBindings.tsx): "Set a value" and one button per value. Picking one
// writes that value in place of the expression; nothing is written until then.

import { useTranslate } from '../../lib/i18n/useTranslate';
import PropTip from '../../ui/PropTip';
import type { Attr } from '../../../shared/page/pageNode';
import type { BoundValueChoice } from './boundValueModel';

export function BoundValueChoices({
  choices,
  expression,
  forwardedFrom,
  onPick,
}: {
  readonly choices: readonly BoundValueChoice[];
  readonly expression: string;
  readonly forwardedFrom: string | undefined;
  readonly onPick: (value: Attr) => void;
}) {
  const translate = useTranslate();
  const tip = translate('props.binding.setValueTip', { expression });
  return (
    <div className="dp-values">
      <div className="dp-values-head">
        {translate('props.binding.setValue')}
        <PropTip text={forwardedFrom === undefined ? tip : `${tip}\n${translate('props.field.optionsFrom', { component: forwardedFrom })}`} />
      </div>
      <div className="dp-values-list" role="group" aria-label={translate('props.binding.setValue')}>
        {choices.map((choice) => (
          <button key={choice.label} type="button" className="dp-value" onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(choice.value)}>
            {choice.label}
          </button>
        ))}
      </div>
    </div>
  );
}
