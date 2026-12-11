// The chip a prop field holds where a spread passes (or may pass) its value:
// the spread as the file writes it, in the fill a connected value wears. Its
// tooltip says what the spread does to this prop. It stands directly before the
// control, and the two are drawn as one field (spreadMark.css), so the control
// stays the one it always is: typing or choosing writes the tag's own value,
// which takes the chip out, and clearing it brings the chip back.

import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { FieldDefinition } from '../propRules';
import { spreadInField, type SpreadView } from './spreadDisplay';
import './spreadMark.css';

export function SpreadChip({ view, field }: { readonly view: SpreadView | undefined; readonly field: FieldDefinition }) {
  const translate = useTranslate();
  const mark = spreadInField(view);
  if (mark === undefined) {
    return undefined;
  }
  const tip = translate(mark.tip, { source: mark.source });
  const unknown = view?.unknown === true;
  // A list or an object with rows to show takes the field's whole width, under the chip.
  const stacked = !unknown && (field.type === 'code' || field.type === 'attrs');
  return (
    <div className={`prop-spread-slot${unknown ? ' is-unknown' : ''}${stacked ? ' is-stacked' : ''}`} onClick={(event) => enterControl(event.currentTarget)}>
      <span className={`prop-spread ${mark.tone}`} role="img" tabIndex={0} aria-label={tip} data-tooltip={tip}>
        {mark.source}
      </span>
    </div>
  );
}

// What a press on the chip's part of the field goes into: the box that takes typing, or the dropdown it opens.
const ENTERABLE = 'input:not([type="color"]), textarea, [contenteditable="true"], button.dd-trigger';

function enterControl(slot: HTMLElement): void {
  // Bounded by the field's own children.
  for (let sibling = slot.nextElementSibling; sibling !== null; sibling = sibling.nextElementSibling) {
    const target = sibling.matches(ENTERABLE) ? sibling : sibling.querySelector(ENTERABLE);
    if (target instanceof HTMLElement) {
      if (target.matches('button')) {
        target.click();
      } else {
        target.focus();
      }
      return;
    }
  }
}
