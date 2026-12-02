// OpenType features in plain words: the common feature tags get a friendly name ("Small caps" for `smcp`) and a
// chip that steps through not set, on and off. A feature some fonts turn on by themselves (ligatures, kerning,
// contextual alternates) starts at off when tapped, since turning it on changes nothing. Any other tag stays a
// custom row with its tag and value. Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { ADVANCED_LIMITS, type TagSetting } from '../../../../shared/properties/fonts/fontAdvanced';
import type { MessageKey } from '../../../lib/i18n/localeContext';

export interface FeatureInfo {
  readonly tag: string;
  readonly name: MessageKey;
  /** Fonts that have it usually turn it on already, so the useful first step is off. */
  readonly onByDefault: boolean;
}

export const FEATURES: readonly FeatureInfo[] = [
  { tag: 'liga', name: 'fonts.advanced.featureName.liga', onByDefault: true },
  { tag: 'dlig', name: 'fonts.advanced.featureName.dlig', onByDefault: false },
  { tag: 'calt', name: 'fonts.advanced.featureName.calt', onByDefault: true },
  { tag: 'kern', name: 'fonts.advanced.featureName.kern', onByDefault: true },
  { tag: 'smcp', name: 'fonts.advanced.featureName.smcp', onByDefault: false },
  { tag: 'c2sc', name: 'fonts.advanced.featureName.c2sc', onByDefault: false },
  { tag: 'tnum', name: 'fonts.advanced.featureName.tnum', onByDefault: false },
  { tag: 'pnum', name: 'fonts.advanced.featureName.pnum', onByDefault: false },
  { tag: 'lnum', name: 'fonts.advanced.featureName.lnum', onByDefault: false },
  { tag: 'onum', name: 'fonts.advanced.featureName.onum', onByDefault: false },
  { tag: 'frac', name: 'fonts.advanced.featureName.frac', onByDefault: false },
  { tag: 'zero', name: 'fonts.advanced.featureName.zero', onByDefault: false },
  { tag: 'case', name: 'fonts.advanced.featureName.case', onByDefault: false },
  { tag: 'swsh', name: 'fonts.advanced.featureName.swsh', onByDefault: false },
  { tag: 'ss01', name: 'fonts.advanced.featureName.ss01', onByDefault: false },
  { tag: 'ss02', name: 'fonts.advanced.featureName.ss02', onByDefault: false },
  { tag: 'ss03', name: 'fonts.advanced.featureName.ss03', onByDefault: false },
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

/** The rows with one known feature stepped: not set → on (or off, for one fonts already turn on) → the other → not set. */
export function steppedFeature(rows: readonly TagSetting[], tag: string): readonly TagSetting[] {
  const info = FEATURES.find((each) => each.tag === tag);
  assert(info !== undefined, 'Only a known feature is stepped');
  const state = featureState(rows, tag);
  const first: FeatureState = info.onByDefault ? 'off' : 'on';
  const next: FeatureState = state === 'unset' ? first : state === first ? (first === 'on' ? 'off' : 'on') : 'unset';
  const others = rows.filter((row) => row.tag !== tag);
  if (next === 'unset') {
    return others;
  }
  if (others.length >= ADVANCED_LIMITS.settingsMax) {
    return rows;
  }
  const value = next === 'on' ? 1 : 0;
  const existing = rows.findIndex((row) => row.tag === tag);
  // A feature already listed keeps its place, so the written order changes only where it must.
  const stepped = existing === -1 ? [...rows, { tag, value }] : rows.map((row) => (row.tag === tag ? { tag, value } : row));
  assert(stepped.length <= ADVANCED_LIMITS.settingsMax, 'Settings stay within their bound');
  return stepped;
}

/** The rows that are not a known feature: shown as custom tag and value rows. */
export function customIndexes(rows: readonly TagSetting[]): readonly number[] {
  assert(rows.length <= ADVANCED_LIMITS.settingsMax * 2, 'Rows are bounded');
  return rows.flatMap((row, index) => (FEATURES.some((each) => each.tag === row.tag) ? [] : [index]));
}
