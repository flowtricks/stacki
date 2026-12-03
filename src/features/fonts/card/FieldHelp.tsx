// The "?" after a font field's name, as the Props panel's (styles.css `.prop-tip-icon`, the same icon and colour),
// holding one or two plain sentences on a term a designer may not know: weight, style, provider, fallbacks, character
// sets… The tip is the app's own (TipAnchor), shown on hover and on keyboard focus. Why not the Props panel's own
// component: features do not import each other (eslint.config.mjs), so the look is shared through its class.
import { assert } from '../../../../shared/core/assert';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { HelpCircleIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';

export function FieldHelp({ text }: { readonly text: string }) {
  const translate = useTranslate();
  assert(text.length > 0, 'FieldHelp: the explanation is not empty');
  return (
    <TipAnchor text={text} className="fonts-field-help">
      <span className="prop-tip-icon" tabIndex={0} role="img" aria-label={translate('fonts.help.label')} data-field-help="">
        <HelpCircleIcon size={13} />
      </span>
    </TipAnchor>
  );
}
