// The fallbacks list as a draft: reordering by drag or by the up and down buttons, the one picker's choices (the
// generic families, then the fonts nearly every computer has, minus those already listed), and the CSS stack the
// live preview draws. Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { FALLBACK_GENERICS, isFallbackName } from '../../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../../shared/properties/fonts/fontLimits';
import { SYSTEM_FONTS } from '../../../../shared/properties/fonts/fontNames';

/** The list with the item at `from` moved to `to`; the same list for a move outside it. */
export function reordered(values: readonly string[], from: number, to: number): readonly string[] {
  assert(values.length <= FONT_LIMITS.valuesMax, 'Fallbacks are bounded');
  if (from < 0 || from >= values.length || to < 0 || to >= values.length || from === to) {
    return values;
  }
  const next = [...values];
  const [item] = next.splice(from, 1);
  assert(item !== undefined, 'A moved item exists');
  next.splice(to, 0, item);
  assert(next.length === values.length, 'A move keeps every fallback');
  return next;
}

export interface FallbackChoice {
  readonly name: string;
  readonly kind: 'generic' | 'system';
}

/** What the picker offers: generic families first, then system fonts, none already in the list. */
export function fallbackChoices(values: readonly string[]): readonly FallbackChoice[] {
  const listed = new Set(values.map((value) => value.toLowerCase()));
  const generics = FALLBACK_GENERICS.filter((name) => !listed.has(name)).map((name): FallbackChoice => ({ name, kind: 'generic' }));
  const system = SYSTEM_FONTS.filter((name) => !listed.has(name.toLowerCase())).map((name): FallbackChoice => ({ name, kind: 'system' }));
  const choices = [...generics, ...system];
  assert(
    choices.every((choice) => isFallbackName(choice.name)),
    'Every offered fallback is one the config accepts',
  );
  return choices;
}

/** A typed name's problem before it joins the list; undefined when it may. */
export function typedFallbackProblem(values: readonly string[], typed: string): 'invalid' | 'duplicate' | 'too-many' | undefined {
  const name = typed.trim();
  if (!isFallbackName(name)) {
    return 'invalid';
  }
  if (values.some((value) => value.toLowerCase() === name.toLowerCase())) {
    return 'duplicate';
  }
  return values.length < FONT_LIMITS.valuesMax ? undefined : 'too-many';
}

/** The CSS stack of the fallbacks alone, for the preview of what shows while the font loads. */
export function fallbackStack(values: readonly string[]): string {
  assert(values.length <= FONT_LIMITS.valuesMax, 'Fallbacks are bounded');
  const quoted = values.map((value) => (FALLBACK_GENERICS.some((generic) => generic === value) ? value : `"${value.replace(/["\\]/g, '')}"`));
  return quoted.length === 0 ? 'serif' : quoted.join(', ');
}
