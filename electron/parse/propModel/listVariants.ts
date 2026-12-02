// The kinds of item a list of a union holds, read from the controls of the
// union's parts (propTypes.ts listControl). `(string | { src: string; alt:
// string })[]` holds words and images; `({ type: "text"; text: string } |
// { type: "image"; src: string })[]` holds two kinds of object. Each part is
// words (`text`) or an object (`group`); a union with anything else in it (a
// number, a nested list, a type only code can give) is not offered as kinds,
// and the list stays what its item control says. Repeated words (`"a" | "b" |
// { … }`) are one kind. Pure, so the rule is pinned by tests without a parser.

import { assert } from '../../../shared/core/assert';
import { PROP_MODEL_LIMITS, type PropControl } from '../../../shared/properties/propModel';

/** The kinds of item, two to the bound, or undefined when the parts are not such a union. */
export function listVariantsOf(controls: readonly PropControl[]): readonly PropControl[] | undefined {
  if (controls.length < 2) {
    return undefined;
  }
  const variants: PropControl[] = [];
  for (const control of controls) {
    if (control.kind === 'group') {
      variants.push(control);
    } else if (control.kind === 'text') {
      // Words are one kind however many literals spell them.
      if (!variants.some((variant) => variant.kind === 'text')) {
        variants.push({ kind: 'text' });
      }
    } else {
      return undefined;
    }
  }
  if (!variants.some((variant) => variant.kind === 'group')) {
    return undefined;
  }
  if (variants.length < 2) {
    return undefined;
  }
  if (variants.length > PROP_MODEL_LIMITS.listVariantsMax) {
    return undefined;
  }
  assert(variants.length <= controls.length, 'listVariantsOf: kinds never outnumber the parts');
  return variants;
}
