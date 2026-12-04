// What the card's Advanced fields may offer for one font, from what it supports (fontCapabilities.ts): only the
// character sets it ships, the Unicode presets its characters cover, its own variable axes with their real ranges,
// the OpenType features its files contain. Each offer is known, unknown (the field stays whole, with "Couldn't check"),
// or still being checked (the field stays whole, quietly). A field is hidden only when the font is known to lack it
// and the config writes nothing for it; a written value the font lacks is never hidden, it is flagged with its remove.
// Pure, so the card and its tests share one rule.
import { assert } from '../../../../shared/core/assert';
import type { AdvancedKey, FontAdvancedView } from '../../../../shared/properties/fonts/fontAdvanced';
import { mappedIn, type AxisCapability, type FontCapabilities } from '../../../../shared/properties/fonts/fontCapabilities';
import { rangeBounds, UNICODE_PRESETS, type UnicodePreset } from './unicodeModel';

export type Offer<T> = { readonly kind: 'known'; readonly values: readonly T[] } | { readonly kind: 'unknown' } | { readonly kind: 'checking' };

export interface FieldSupport {
  readonly subsets: Offer<string>;
  /** Unicode preset ids (unicodeModel.ts) the font covers. */
  readonly presets: Offer<string>;
  readonly axes: Offer<AxisCapability>;
  readonly features: Offer<string>;
}

export const CHECKING: FieldSupport = {
  subsets: { kind: 'checking' },
  presets: { kind: 'checking' },
  axes: { kind: 'checking' },
  features: { kind: 'checking' },
};

/** The share of a preset's characters a font must map to be said to cover it: its letters, not every symbol. */
export const PRESET_COVERAGE_MIN = 0.25;

/** Which presets each provider character set stands for. */
const SUBSET_PRESETS: Readonly<Record<string, readonly string[]>> = {
  latin: ['latin', 'numbers'],
  'latin-ext': ['latin-ext'],
  greek: ['greek'],
  cyrillic: ['cyrillic'],
  hebrew: ['hebrew'],
  arabic: ['arabic'],
  vietnamese: ['vietnamese'],
};

export function presetCovered(spans: Parameters<typeof mappedIn>[0], preset: UnicodePreset): boolean {
  let size = 0;
  let mapped = 0;
  for (const range of preset.ranges) {
    const bounds = rangeBounds(range);
    assert(bounds !== undefined, 'A preset is made of valid ranges');
    size += bounds.high - bounds.low + 1;
    mapped += mappedIn(spans, bounds.low, bounds.high);
  }
  assert(size > 0, 'A preset covers characters');
  return mapped / size >= PRESET_COVERAGE_MIN;
}

/** The offers for one font, from its capabilities (undefined while they are being checked) and the card's catalog. */
export function fieldSupportOf(capabilities: FontCapabilities | undefined, catalogSubsets: readonly string[] | undefined): FieldSupport {
  if (capabilities === undefined) {
    return CHECKING;
  }
  const subsets: Offer<string> =
    capabilities.subsets.kind === 'known'
      ? { kind: 'known', values: capabilities.subsets.value }
      : catalogSubsets === undefined
        ? { kind: 'unknown' }
        : { kind: 'known', values: catalogSubsets };
  let presets: Offer<string> = { kind: 'unknown' };
  if (capabilities.characters.kind === 'known') {
    const spans = capabilities.characters.value;
    presets = { kind: 'known', values: UNICODE_PRESETS.filter((preset) => presetCovered(spans, preset)).map((preset) => preset.id) };
  } else if (subsets.kind === 'known') {
    presets = { kind: 'known', values: [...new Set(subsets.values.flatMap((subset) => SUBSET_PRESETS[subset] ?? []))] };
  }
  return {
    subsets,
    presets,
    axes: capabilities.axes.kind === 'known' ? { kind: 'known', values: capabilities.axes.value } : { kind: 'unknown' },
    features: capabilities.features.kind === 'known' ? { kind: 'known', values: capabilities.features.value } : { kind: 'unknown' },
  };
}

/** The values written that the font is known not to support, in the order written. */
export function unsupportedOf<T>(offer: Offer<T>, written: readonly T[], same: (offered: T, value: T) => boolean = Object.is): readonly T[] {
  if (offer.kind !== 'known') {
    return [];
  }
  return written.filter((value) => !offer.values.some((offered) => same(offered, value)));
}

/** The choices a field lists: what the font has, then what is written though it lacks it; everything while unknown. */
export function offeredChoices<T>(offer: Offer<T>, all: readonly T[], written: readonly T[]): readonly T[] {
  if (offer.kind !== 'known') {
    return [...new Set([...all, ...written])];
  }
  return [...new Set([...all.filter((value) => offer.values.includes(value)), ...offer.values.filter((value) => !all.includes(value)), ...written])];
}

/**
 * Fields the font is known to lack and the config does not write: a static font's axes and variations, and the width
 * of a font with no width axis. A written one stays, flagged, so nothing the config says is hidden.
 */
export function hiddenFields(support: FieldSupport, advanced: FontAdvancedView): readonly AdvancedKey[] {
  if (support.axes.kind !== 'known') {
    return [];
  }
  const tags = support.axes.values.map((axis) => axis.tag);
  const hidden: AdvancedKey[] = [];
  if (tags.length === 0 && advanced.variableAxis.kind === 'unset') {
    hidden.push('variableAxis');
  }
  if (tags.length === 0 && advanced.variationSettings.kind === 'unset') {
    hidden.push('variationSettings');
  }
  if (!tags.includes('wdth') && advanced.stretch.kind === 'unset') {
    hidden.push('stretch');
  }
  assert(
    hidden.every((key) => advanced[key].kind === 'unset'),
    'Only a field the config leaves unwritten is hidden',
  );
  return hidden;
}

/** A font's own axis, for its real range and default; undefined while unknown or when it lacks the axis. */
export function axisOf(support: FieldSupport, tag: string): AxisCapability | undefined {
  return support.axes.kind === 'known' ? support.axes.values.find((axis) => axis.tag === tag) : undefined;
}

/** Unknown when any part of what the font supports could not be checked (the section says so once); else known. */
export function unknownOf(support: FieldSupport): Offer<never> {
  const parts = [support.subsets, support.presets, support.axes, support.features];
  return parts.some((part) => part.kind === 'unknown') ? { kind: 'unknown' } : { kind: 'known', values: [] };
}
