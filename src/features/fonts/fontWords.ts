// Plain words for a font's technical facts, so a card reads "Regular, Bold · Italic" and "Used for headings,
// body" instead of numbers and variable names. Pure: the card and its tests share one rule.
import type { FontFamilyView, FontsState, RolePurpose } from '../../../shared/properties/fonts/fontsContract';
import type { MessageKey, Translator } from '../../lib/i18n/localeContext';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

export const NAMED_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

const WEIGHT_KEYS: Readonly<Record<(typeof NAMED_WEIGHTS)[number], MessageKey>> = {
  100: 'fonts.weight.thin',
  200: 'fonts.weight.extraLight',
  300: 'fonts.weight.light',
  400: 'fonts.weight.regular',
  500: 'fonts.weight.medium',
  600: 'fonts.weight.semibold',
  700: 'fonts.weight.bold',
  800: 'fonts.weight.extraBold',
  900: 'fonts.weight.black',
};

/** The nearest named weight's word: 400 → Regular, 650 → Semibold. */
export function weightWord(translate: Translator, weight: number): string {
  const nearest = NAMED_WEIGHTS.reduce((best, each) => (Math.abs(each - weight) < Math.abs(best - weight) ? each : best), 400);
  return translate(WEIGHT_KEYS[nearest]);
}

/** One weight as written (`700`) or a variable range (`100 900`), in words. */
export function weightText(translate: Translator, weight: string): string {
  const [low, high] = weight.split(' ').map(Number);
  if (low === undefined || !Number.isFinite(low)) {
    return weight;
  }
  if (high === undefined || high === low) {
    return weightWord(translate, low);
  }
  return translate('fonts.weight.range', { from: weightWord(translate, low), to: weightWord(translate, high) });
}

/** The weights a font loads: as written, else its files', else Astro's default (Regular). */
export function weightsOf(family: Family): readonly string[] {
  const fromFaces = family.faces.flatMap((face) => (face.weight === undefined ? [] : [face.weight]));
  const listed = family.provider === 'local' ? fromFaces : (family.weights ?? ['400']);
  return [...new Set(listed)].sort((first, second) => Number(first.split(' ')[0]) - Number(second.split(' ')[0]));
}

export function hasItalic(family: Family): boolean {
  if (family.provider === 'local') {
    return family.faces.some((face) => face.style === 'italic');
  }
  // Astro loads normal and italic when no styles are written.
  return family.styles === undefined || family.styles.includes('italic');
}

/** "Regular, Bold · Italic". */
export function weightsLine(translate: Translator, family: Family, list: (values: readonly string[]) => string): string {
  const words = list(weightsOf(family).map((weight) => weightText(translate, weight)));
  return hasItalic(family) ? `${words} · ${translate('fonts.card.italic')}` : words;
}

const PURPOSE_KEYS: Readonly<Record<Exclude<RolePurpose, 'other'>, MessageKey>> = {
  heading: 'fonts.purpose.heading',
  body: 'fonts.purpose.body',
  code: 'fonts.purpose.code',
  display: 'fonts.purpose.display',
};

/** "Used for headings, body text", from the roles that point at the font; else "Used in 6 places". */
export function usageLine(translate: Translator, state: FontsState, family: Family, list: (values: readonly string[]) => string): string {
  const purposes = new Set(state.roles.filter((role) => role.target === family.cssVariable).map((role) => role.purpose));
  const named = (['heading', 'body', 'display', 'code'] as const).filter((purpose) => purposes.has(purpose)).map((purpose) => translate(PURPOSE_KEYS[purpose]));
  if (named.length > 0) {
    return translate('fonts.card.usedFor', { purposes: list(named) });
  }
  const places = family.uses.filter((use) => use.kind === 'css').length + state.roles.filter((role) => role.target === family.cssVariable).length;
  return places === 0 ? translate('fonts.card.noUses') : translate('fonts.card.usedIn', { count: places });
}

/** How many places the site asks for a weight, for "Bold is used in 12 places". */
export function usesOfWeight(state: FontsState, weight: number): number {
  return state.weightUses.find((use) => use.weight === weight)?.uses ?? 0;
}
