// Variable font axes in plain words: each known OpenType axis tag gets a friendly name (`opsz` is "Optical size")
// and the span its slider covers. The description of a configured font does not say which values its own files
// support, so a slider covers the axis's usual span, widened to take in whatever the config already writes: a
// slider never clamps a written value it cannot show. Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import { ADVANCED_LIMITS, isAxisTag, type AxisRange, type TagSetting } from '../../../../shared/properties/fonts/fontAdvanced';
import type { MessageKey } from '../../../lib/i18n/localeContext';

export interface AxisInfo {
  readonly tag: string;
  readonly name: MessageKey;
  /** The usual span of the axis across the fonts that have it. */
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** The registered axes first, then the custom axes Google Fonts families commonly carry. */
export const AXES: readonly AxisInfo[] = [
  { tag: 'wght', name: 'fonts.advanced.axisName.wght', min: 1, max: 1000, step: 1 },
  { tag: 'wdth', name: 'fonts.advanced.axisName.wdth', min: 25, max: 200, step: 0.5 },
  { tag: 'opsz', name: 'fonts.advanced.axisName.opsz', min: 6, max: 144, step: 1 },
  { tag: 'slnt', name: 'fonts.advanced.axisName.slnt', min: -90, max: 90, step: 1 },
  { tag: 'ital', name: 'fonts.advanced.axisName.ital', min: 0, max: 1, step: 1 },
  { tag: 'GRAD', name: 'fonts.advanced.axisName.grade', min: -200, max: 150, step: 1 },
  { tag: 'SOFT', name: 'fonts.advanced.axisName.softness', min: 0, max: 100, step: 1 },
  { tag: 'WONK', name: 'fonts.advanced.axisName.wonk', min: 0, max: 1, step: 1 },
  { tag: 'CASL', name: 'fonts.advanced.axisName.casual', min: 0, max: 1, step: 0.01 },
  { tag: 'MONO', name: 'fonts.advanced.axisName.monospace', min: 0, max: 1, step: 0.01 },
  { tag: 'CRSV', name: 'fonts.advanced.axisName.cursive', min: 0, max: 1, step: 0.5 },
  { tag: 'FILL', name: 'fonts.advanced.axisName.fill', min: 0, max: 1, step: 0.01 },
];

/** A custom axis Stacki has no table row for: a broad span with whole steps. */
const UNKNOWN_SPAN = { min: 0, max: 1000, step: 1 } as const;

export function axisInfo(tag: string): AxisInfo | undefined {
  return AXES.find((each) => each.tag === tag);
}

export interface SliderSpan {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

/** The span a slider for `tag` covers: the axis's usual span, widened to every value given, within the bounds. */
export function axisSpan(tag: string, values: readonly number[]): SliderSpan {
  assert(values.length <= 2, 'A span is widened by one range at most');
  const known = axisInfo(tag) ?? UNKNOWN_SPAN;
  const finite = values.filter((value) => Number.isFinite(value));
  const min = Math.max(-ADVANCED_LIMITS.axisValueMax, Math.min(known.min, ...finite));
  const max = Math.min(ADVANCED_LIMITS.axisValueMax, Math.max(known.max, ...finite));
  assert(min <= max, 'A slider span runs low to high');
  return { min, max, step: known.step };
}

/** A range with one end moved, kept in order: a low end dragged past the high end takes the high end with it. */
export function movedEnd(range: AxisRange, end: 'min' | 'max', value: number): AxisRange {
  assert(Number.isFinite(value), 'A slider gives a number');
  const next = end === 'min' ? { ...range, min: value, max: Math.max(range.max, value) } : { ...range, max: value, min: Math.min(range.min, value) };
  assert(next.min <= next.max, 'A moved range stays in order');
  return next;
}

/** The registered axes (the first rows of AXES): the ones offered as suggestions; the rest are added by tag. */
export const SUGGESTED_AXES_COUNT = 5;

/** Registered axes not in the list yet, offered as one-tap "Add" suggestions; any other axis is added by its tag. */
export function axisSuggestions(tags: readonly string[]): readonly AxisInfo[] {
  assert(tags.length <= ADVANCED_LIMITS.axisRangesMax, 'Axis lists are bounded');
  const suggested = AXES.slice(0, SUGGESTED_AXES_COUNT).filter((axis) => !tags.includes(axis.tag));
  assert(suggested.length <= SUGGESTED_AXES_COUNT, 'Suggestions are few');
  return suggested;
}

/** A new range for a suggested axis: its whole usual span. */
export function suggestedRange(axis: AxisInfo): AxisRange {
  assert(isAxisTag(axis.tag), 'A suggestion is a four-letter tag');
  return { tag: axis.tag, min: axis.min, max: axis.max };
}

/** A new variation setting for a suggested axis: the middle of its usual span, on its step. */
export function suggestedSetting(axis: AxisInfo): TagSetting {
  const middle = axis.min + Math.round((axis.max - axis.min) / 2 / axis.step) * axis.step;
  assert(middle >= axis.min, 'A suggested value lies on the axis');
  assert(middle <= axis.max, 'A suggested value lies on the axis');
  return { tag: axis.tag, value: middle };
}

/** CSS `font-variation-settings` for a live preview: each axis at the end of its range the person is looking at. */
export function previewVariations(ranges: readonly AxisRange[], end: 'min' | 'max'): string {
  assert(ranges.length <= ADVANCED_LIMITS.axisRangesMax, 'Axis lists are bounded');
  const usable = ranges.filter((range) => isAxisTag(range.tag));
  return usable.length === 0 ? 'normal' : usable.map((range) => `"${range.tag}" ${String(range[end])}`).join(', ');
}
