// OpenType features in plain words: the common feature tags get a friendly name ("Small caps" for `smcp`) and a group
// (Ligatures, Numbers…), and are chosen in one multi-select where a check means the feature is on as readers see it.
// A feature some fonts turn on by themselves (ligatures, kerning, contextual alternates) is checked while nothing is
// written; unchecking it writes it off. Any other tag stays a custom row with its tag and value. Pure, so the card
// and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { ADVANCED_LIMITS, type TagSetting } from '../../../../shared/properties/fonts/fontAdvanced';
import type { MessageKey } from '../../../lib/i18n/localeContext';

export const FEATURE_GROUPS = ['ligatures', 'spacing', 'capitals', 'numbers', 'alternates'] as const;
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

/** Each group's heading in the features menu. */
export const FEATURE_GROUP_KEYS: Readonly<Record<FeatureGroup, MessageKey>> = {
  ligatures: 'fonts.advanced.featureGroup.ligatures',
  spacing: 'fonts.advanced.featureGroup.spacing',
  capitals: 'fonts.advanced.featureGroup.capitals',
  numbers: 'fonts.advanced.featureGroup.numbers',
  alternates: 'fonts.advanced.featureGroup.alternates',
};

export interface FeatureInfo {
  readonly tag: string;
  readonly group: FeatureGroup;
  readonly name: MessageKey;
  /** Fonts that have it usually turn it on already, so the useful first step is off. */
  readonly onByDefault: boolean;
}

export const FEATURES: readonly FeatureInfo[] = [
  { tag: 'liga', group: 'ligatures', name: 'fonts.advanced.featureName.liga', onByDefault: true },
  { tag: 'dlig', group: 'ligatures', name: 'fonts.advanced.featureName.dlig', onByDefault: false },
  { tag: 'kern', group: 'spacing', name: 'fonts.advanced.featureName.kern', onByDefault: true },
  { tag: 'smcp', group: 'capitals', name: 'fonts.advanced.featureName.smcp', onByDefault: false },
  { tag: 'c2sc', group: 'capitals', name: 'fonts.advanced.featureName.c2sc', onByDefault: false },
  { tag: 'case', group: 'capitals', name: 'fonts.advanced.featureName.case', onByDefault: false },
  { tag: 'tnum', group: 'numbers', name: 'fonts.advanced.featureName.tnum', onByDefault: false },
  { tag: 'pnum', group: 'numbers', name: 'fonts.advanced.featureName.pnum', onByDefault: false },
  { tag: 'lnum', group: 'numbers', name: 'fonts.advanced.featureName.lnum', onByDefault: false },
  { tag: 'onum', group: 'numbers', name: 'fonts.advanced.featureName.onum', onByDefault: false },
  { tag: 'frac', group: 'numbers', name: 'fonts.advanced.featureName.frac', onByDefault: false },
  { tag: 'zero', group: 'numbers', name: 'fonts.advanced.featureName.zero', onByDefault: false },
  { tag: 'calt', group: 'alternates', name: 'fonts.advanced.featureName.calt', onByDefault: true },
  { tag: 'swsh', group: 'alternates', name: 'fonts.advanced.featureName.swsh', onByDefault: false },
  { tag: 'ss01', group: 'alternates', name: 'fonts.advanced.featureName.ss01', onByDefault: false },
  { tag: 'ss02', group: 'alternates', name: 'fonts.advanced.featureName.ss02', onByDefault: false },
  { tag: 'ss03', group: 'alternates', name: 'fonts.advanced.featureName.ss03', onByDefault: false },
];

export const FEATURE_STATES = ['unset', 'on', 'off'] as const;
export type FeatureState = (typeof FEATURE_STATES)[number];

export function featureState(rows: readonly TagSetting[], tag: string): FeatureState {
  const row = rows.find((each) => each.tag === tag);
  if (row === undefined) {
    return 'unset';
  }
  return row.value === 0 ? 'off' : 'on';
}

/** The rows that are not a known feature: shown as custom tag and value rows. */
export function customIndexes(rows: readonly TagSetting[]): readonly number[] {
  assert(rows.length <= ADVANCED_LIMITS.settingsMax * 2, 'Rows are bounded');
  return rows.flatMap((row, index) => (FEATURES.some((each) => each.tag === row.tag) ? [] : [index]));
}

/** Whether a known feature is on as readers see it: written on, or not written and on in fonts by default. */
export function featureOn(rows: readonly TagSetting[], info: FeatureInfo): boolean {
  const state = featureState(rows, info.tag);
  return state === 'unset' ? info.onByDefault : state === 'on';
}

/** The known features on as readers see them, in the menu's order. */
export function featuresOn(rows: readonly TagSetting[]): readonly string[] {
  return FEATURES.filter((info) => featureOn(rows, info)).map((info) => info.tag);
}

/**
 * The rows after a new choice of features: a feature whose side did not change keeps its row (or its absence); one
 * turned on is written on (or, for one fonts turn on by themselves, taken out); one turned off is taken out (or, for
 * one fonts turn on by themselves, written off). Custom rows are kept as they are.
 */
export function rowsWithFeatures(rows: readonly TagSetting[], chosen: readonly string[]): readonly TagSetting[] {
  assert(
    chosen.every((tag) => FEATURES.some((info) => info.tag === tag)),
    'Only known features are chosen',
  );
  let next = rows;
  for (const info of FEATURES) {
    const wanted = chosen.includes(info.tag);
    if (wanted !== featureOn(next, info)) {
      const others = next.filter((row) => row.tag !== info.tag);
      const written = wanted === info.onByDefault ? undefined : { tag: info.tag, value: wanted ? 1 : 0 };
      if (written === undefined) {
        next = others;
      } else if (others.length < ADVANCED_LIMITS.settingsMax) {
        next = [...others, written];
      }
      // A full list takes no more: the feature keeps its side, and the menu shows it as it is.
    }
  }
  assert(next.length <= Math.max(rows.length, ADVANCED_LIMITS.settingsMax), 'Settings stay within their bound');
  return next;
}
