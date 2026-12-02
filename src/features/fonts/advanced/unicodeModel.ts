// Unicode ranges in plain words: presets for the common scripts that add or take out their ranges in one tap,
// the typed ranges checked as they are typed (the shared rule, fontAdvanced.ts), and how many characters the
// list covers, overlaps counted once. Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { ADVANCED_LIMITS, isUnicodeRange } from '../../../../shared/properties/fonts/fontAdvanced';
import type { MessageKey } from '../../../lib/i18n/localeContext';

export interface UnicodePreset {
  readonly id: string;
  readonly name: MessageKey;
  readonly ranges: readonly string[];
}

export const UNICODE_PRESETS: readonly UnicodePreset[] = [
  { id: 'latin', name: 'fonts.advanced.unicodePreset.latin', ranges: ['U+0000-00FF'] },
  { id: 'latin-ext', name: 'fonts.advanced.unicodePreset.latinExt', ranges: ['U+0100-024F'] },
  { id: 'numbers', name: 'fonts.advanced.unicodePreset.numbers', ranges: ['U+0030-0039'] },
  { id: 'greek', name: 'fonts.advanced.unicodePreset.greek', ranges: ['U+0370-03FF'] },
  { id: 'cyrillic', name: 'fonts.advanced.unicodePreset.cyrillic', ranges: ['U+0400-04FF'] },
  { id: 'hebrew', name: 'fonts.advanced.unicodePreset.hebrew', ranges: ['U+0590-05FF'] },
  { id: 'arabic', name: 'fonts.advanced.unicodePreset.arabic', ranges: ['U+0600-06FF'] },
  { id: 'vietnamese', name: 'fonts.advanced.unicodePreset.vietnamese', ranges: ['U+0102-0103', 'U+0110-0111', 'U+1EA0-1EF9'] },
];

const upper = (values: readonly string[]): readonly string[] => values.map((each) => each.toUpperCase());

/** Whether every range of a preset is in the list. */
export function presetOn(values: readonly string[], preset: UnicodePreset): boolean {
  const listed = upper(values);
  return preset.ranges.every((range) => listed.includes(range.toUpperCase()));
}

/** The list with a preset's ranges added (at the end) or, when it is on, taken out. */
export function toggledPreset(values: readonly string[], preset: UnicodePreset): readonly string[] {
  assert(preset.ranges.every(isUnicodeRange), 'A preset is made of valid ranges');
  const presetRanges = upper(preset.ranges);
  if (presetOn(values, preset)) {
    return values.filter((value) => !presetRanges.includes(value.toUpperCase()));
  }
  const listed = upper(values);
  const next = [...values, ...preset.ranges.filter((range) => !listed.includes(range.toUpperCase()))];
  return next.slice(0, ADVANCED_LIMITS.unicodeRangesMax);
}

/** One range as its first and last code point; a wildcard (`U+4??`) spans every digit it leaves open. */
export function rangeBounds(value: string): { readonly low: number; readonly high: number } | undefined {
  if (!isUnicodeRange(value)) {
    return undefined;
  }
  const body = value.slice(2);
  if (body.includes('?')) {
    return { low: Number.parseInt(body.replace(/\?/g, '0'), 16), high: Number.parseInt(body.replace(/\?/g, 'F'), 16) };
  }
  const [low, high] = body.split('-');
  const first = Number.parseInt(low ?? '', 16);
  const last = high === undefined ? first : Number.parseInt(high, 16);
  assert(first <= last, 'A valid range runs low to high');
  return { low: first, high: last };
}

/** How many characters the valid ranges cover, each counted once however the ranges overlap. */
export function characterCount(values: readonly string[]): number {
  assert(values.length <= ADVANCED_LIMITS.unicodeRangesMax * 2, 'Range lists are bounded');
  const bounds = values.flatMap((value) => {
    const range = rangeBounds(value);
    return range === undefined ? [] : [range];
  });
  const sorted = [...bounds].sort((first, second) => first.low - second.low);
  let count = 0;
  let reached = -1;
  for (const range of sorted) {
    const start = Math.max(range.low, reached + 1);
    if (start <= range.high) {
      count += range.high - start + 1;
      reached = range.high;
    }
  }
  assert(count <= ADVANCED_LIMITS.codePointMax + 1, 'No more characters than Unicode has');
  return count;
}
