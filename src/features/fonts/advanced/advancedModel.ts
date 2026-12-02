// The rules behind the "Advanced" rows, kept apart from the rows so they can be tested without drawing: which
// rows a font shows (only the keys its provider takes, in the installed Astro), the words each row's tip
// says, the Review changes request an edit becomes, and the checks a draft must pass before it can be sent. Every
// check is the shared one (shared/properties/fonts/fontAdvanced.ts) the host applies again.
import {
  advancedKeysFor,
  axisRangeProblem,
  fallbacksProblem,
  isSubsetName,
  isUnicodeRange,
  type AdvancedEdit,
  type AdvancedKey,
  type AxisRange,
  type TagSetting,
} from '../../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../../shared/properties/fonts/fontLimits';
import type { MessageKey, Translator } from '../../../lib/i18n/localeContext';
import type { FontAction } from '../fontActions';
import type { CardContext, Family } from '../card/cardContext';

/** The rows in the order a designer meets them: what shows while loading, then what is downloaded, then fine tuning. */
export const ROW_ORDER: readonly AdvancedKey[] = [
  'fallbacks',
  'optimizedFallbacks',
  'display',
  'subsets',
  'formats',
  'variableAxis',
  'unicodeRange',
  'featureSettings',
  'variationSettings',
  'stretch',
];

export const ROW_KEYS: Readonly<Record<AdvancedKey, { readonly label: MessageKey; readonly help: MessageKey }>> = {
  fallbacks: { label: 'fonts.advanced.fallbacks', help: 'fonts.advanced.fallbacksHelp' },
  optimizedFallbacks: { label: 'fonts.advanced.optimizedFallbacks', help: 'fonts.advanced.optimizedFallbacksHelp' },
  display: { label: 'fonts.advanced.display', help: 'fonts.advanced.displayHelp' },
  subsets: { label: 'fonts.advanced.subsets', help: 'fonts.advanced.subsetsHelp' },
  formats: { label: 'fonts.advanced.formats', help: 'fonts.advanced.formatsHelp' },
  unicodeRange: { label: 'fonts.advanced.unicodeRange', help: 'fonts.advanced.unicodeRangeHelp' },
  featureSettings: { label: 'fonts.advanced.featureSettings', help: 'fonts.advanced.featureSettingsHelp' },
  variationSettings: { label: 'fonts.advanced.variationSettings', help: 'fonts.advanced.variationSettingsHelp' },
  stretch: { label: 'fonts.advanced.stretch', help: 'fonts.advanced.stretchHelp' },
  variableAxis: { label: 'fonts.advanced.variableAxis', help: 'fonts.advanced.variableAxisHelp' },
};

/** The rows a font shows: the keys its provider takes, in reading order. */
export function advancedRows(family: Family): readonly AdvancedKey[] {
  const allowed = advancedKeysFor(family.provider);
  return ROW_ORDER.filter((key) => allowed.includes(key));
}

/** A row's tip: what the setting does, and that the installed Astro reads it. */
export function rowTip(translate: Translator, key: AdvancedKey, version: string | undefined): string {
  const help = translate(ROW_KEYS[key].help);
  return version === undefined ? help : `${help} ${translate('fonts.advanced.supported', { version })}`;
}

/** The Review changes window an edit opens: one key of one entry, one undo step. */
export function advancedAction(translate: Translator, context: CardContext, family: Family, edit: AdvancedEdit): FontAction {
  const setting = translate(ROW_KEYS[edit.key].label);
  return {
    kind: 'review',
    title: translate(edit.value === undefined ? 'fonts.change.advancedResetTitle' : 'fonts.change.advancedTitle', { setting, family: family.name }),
    deleteSwitch: false,
    state: context.state,
    changeOf: (current) => ({ kind: 'advanced', revision: current.revision, cssVariable: family.cssVariable, edit }),
  };
}

/** The subsets a family can be asked for: the catalog's list when known, else the common ones, plus those written. */
export const COMMON_SUBSETS = ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'greek-ext', 'vietnamese'] as const;

export function subsetChoices(catalogSubsets: readonly string[] | undefined, written: readonly string[]): readonly string[] {
  const base = catalogSubsets ?? COMMON_SUBSETS;
  const all = [...new Set([...base, ...written])].filter(isSubsetName);
  return all.slice(0, FONT_LIMITS.valuesMax * 2);
}

/** The registered variation axes, offered first when adding one; any four-letter tag may be typed. */
export const KNOWN_AXES = ['wght', 'wdth', 'opsz', 'slnt', 'ital'] as const;

export type DraftProblem = 'duplicate' | 'invalid' | 'too-many' | 'order' | 'empty' | undefined;

export function fallbacksDraftProblem(values: readonly string[]): DraftProblem {
  return fallbacksProblem(values);
}

export function unicodeDraft(text: string): { readonly values: readonly string[]; readonly problem: DraftProblem } {
  const values = text
    .split(/[\s,]+/)
    .map((each) => each.trim())
    .filter((each) => each.length > 0);
  if (values.length === 0) {
    return { values, problem: 'empty' };
  }
  if (values.length > 64) {
    return { values, problem: 'too-many' };
  }
  if (!values.every(isUnicodeRange)) {
    return { values, problem: 'invalid' };
  }
  return { values, problem: new Set(values.map((each) => each.toUpperCase())).size === values.length ? undefined : 'duplicate' };
}

export function axesDraftProblem(ranges: readonly AxisRange[]): DraftProblem {
  if (ranges.length === 0) {
    return 'empty';
  }
  for (const range of ranges) {
    const problem = axisRangeProblem(range);
    if (problem === 'order') {
      return 'order';
    }
    if (problem !== undefined) {
      return 'invalid';
    }
  }
  const keys = ranges.map((range) => `${range.tag}:${String(range.min)}:${String(range.max)}`);
  return new Set(keys).size === keys.length ? undefined : 'duplicate';
}

export function tagSettingsProblem(settings: readonly TagSetting[]): DraftProblem {
  if (settings.some((setting) => !/^[A-Za-z0-9 ]{4}$/.test(setting.tag) || !Number.isFinite(setting.value) || Math.abs(setting.value) > 100_000)) {
    return 'invalid';
  }
  return new Set(settings.map((setting) => setting.tag)).size === settings.length ? undefined : 'duplicate';
}

export const DRAFT_PROBLEM_KEYS: Readonly<Record<Exclude<DraftProblem, undefined>, MessageKey>> = {
  duplicate: 'fonts.advanced.problem.duplicate',
  invalid: 'fonts.advanced.problem.invalid',
  'too-many': 'fonts.advanced.problem.tooMany',
  order: 'fonts.advanced.problem.order',
  empty: 'fonts.advanced.problem.empty',
};

/** Two lists hold the same values in the same order. */
export function sameList<T>(first: readonly T[], second: readonly T[]): boolean {
  return first.length === second.length && first.every((value, index) => JSON.stringify(value) === JSON.stringify(second[index]));
}
