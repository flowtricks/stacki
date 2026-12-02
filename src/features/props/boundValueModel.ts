// What a field bound to an expression can still offer: the values its own
// control takes. A child's `theme={theme}` inside FaqSection keeps the binding
// as a chip, and its chip's menu lists Section's themes beside the data, so the
// designer sees what the prop takes and can set one in place of the binding.
// Pure, so each kind of field is pinned by a table (boundValueModel.test.js).

import type { Attr } from '../../../shared/page/pageNode';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import type { FieldDefinition } from './propRules';
import { optionAttr } from './propKinds';

/** One value a bound field's control takes: its label and what picking it writes. */
export interface BoundValueChoice {
  readonly label: string;
  readonly value: Attr;
}

/**
 * The values a bound field's control takes, or undefined when its control is
 * not a list of values (text, a number, code): a choice's options as its
 * control writes them, a switch's True and False.
 */
export function boundValueChoices(field: FieldDefinition | undefined, translate: Translator): readonly BoundValueChoice[] | undefined {
  if (field === undefined) {
    return undefined;
  }
  if (field.type === 'boolean') {
    return [
      { label: translate('props.newProp.form.true'), value: { type: 'expr', value: 'true' } },
      { label: translate('props.newProp.form.false'), value: { type: 'expr', value: 'false' } },
    ];
  }
  const options = field.type === 'enum' ? (field.options ?? []) : [];
  if (options.length === 0) {
    return undefined;
  }
  assert(options.length <= LIMITS.propOptionsMax, 'boundValueChoices: options are bounded');
  const choices = options.filter((option) => option !== '').map((option) => ({ label: option, value: optionAttr(field, option) }));
  assert(choices.length <= options.length, 'boundValueChoices: one choice per option');
  return choices;
}

/** A field's tooltip with the component its options come from said last, when it takes them from one. */
export function withForwardedNote(tooltip: string, forwardedFrom: string | undefined, translate: Translator): string {
  if (forwardedFrom === undefined) {
    return tooltip;
  }
  const note = translate('props.field.optionsFrom', { component: forwardedFrom });
  return tooltip === '' ? note : `${tooltip}\n${note}`;
}
