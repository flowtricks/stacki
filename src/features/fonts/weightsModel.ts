// What a font card's Weights and Styles fields list, as plain data (WeightsControl.tsx). An online font: the weights
// the font comes in (never the ones it lacks), which of them the site loads, whether italic can be turned on, and the
// list a toggle writes back. An uploaded font is its files: the weights and styles they hold, and the files a new
// choice leaves out. Pure and bounded, so the fields and their tests share one rule; a variable range is shown,
// never rewritten here.
import { assert } from '../../../shared/core/assert';
import type { CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { NAMED_WEIGHTS } from './fontWords';

/** Weights one strip can show: a provider lists at most this many (fontCatalog.ts bounds its list the same way). */
export const STRIP_WEIGHTS_MAX = 18;

export interface WeightRange {
  readonly low: number;
  readonly high: number;
}

export type ItalicState = 'on' | 'off' | 'unavailable';

export interface WeightsStrip {
  /** The weights shown as chips, lightest first: the ones the font comes in. */
  readonly offered: readonly number[];
  /** Weights kept behind "+N" because the provider's list is not known: they may or may not exist. */
  readonly unknown: readonly number[];
  /** The single weights the site loads, lightest first. */
  readonly loaded: readonly number[];
  /** Variable ranges the site loads (`"300 700"`); while there is one, the chips are read-only. */
  readonly ranges: readonly WeightRange[];
  readonly italic: ItalicState;
  /** Whether a press may write: the person may change the project, and the entry lists single weights. */
  readonly editable: boolean;
}

export interface StripInput {
  /** The weights as written in the entry: `"400"`, or a range `"300 700"`. */
  readonly written: readonly string[];
  readonly italic: boolean;
  /** The provider's own list for this family, when it is known. */
  readonly catalog: Pick<CatalogFamily, 'weights' | 'styles'> | undefined;
  /** Whether the person may change the project and the provider is one Stacki writes. */
  readonly canChange: boolean;
}

function isWeight(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1 && value <= 1000;
}

function ascending(values: Iterable<number>): readonly number[] {
  return [...new Set(values)].sort((first, second) => first - second);
}

/** A written weight as a single weight or a range; undefined for anything else, which the strip leaves alone. */
function readWritten(
  written: string,
): { readonly kind: 'single'; readonly weight: number } | { readonly kind: 'range'; readonly range: WeightRange } | undefined {
  const parts = written.trim().split(/\s+/).map(Number);
  const [low, high] = parts;
  if (low === undefined || !isWeight(low) || parts.length > 2) {
    return undefined;
  }
  if (high === undefined) {
    return { kind: 'single', weight: low };
  }
  if (isWeight(high) && low <= high) {
    return { kind: 'range', range: { low, high } };
  }
  return undefined;
}

export function weightsStrip(input: StripInput): WeightsStrip {
  assert(input.written.length <= STRIP_WEIGHTS_MAX, 'weightsStrip: an entry lists a bounded number of weights');
  const singles: number[] = [];
  const ranges: WeightRange[] = [];
  for (const written of input.written) {
    const read = readWritten(written);
    if (read?.kind === 'single') {
      singles.push(read.weight);
    } else if (read?.kind === 'range') {
      ranges.push(read.range);
    }
  }
  const loaded = ascending(singles);
  const inRange = (weight: number): boolean => ranges.some((range) => weight >= range.low && weight <= range.high);
  const catalogWeights = input.catalog?.weights.filter(isWeight) ?? [];
  // A known list is the truth; without one, the loaded weights show and the named rest wait behind "+N".
  const base = input.catalog === undefined ? NAMED_WEIGHTS.filter((weight) => loaded.includes(weight) || inRange(weight)) : catalogWeights;
  const offered = ascending([...base, ...loaded]).slice(0, STRIP_WEIGHTS_MAX);
  const unknown = input.catalog === undefined ? NAMED_WEIGHTS.filter((weight) => !offered.includes(weight)) : [];
  const italicOffered = input.catalog === undefined || input.catalog.styles.includes('italic') || input.italic;
  const italic: ItalicState = input.italic ? 'on' : italicOffered ? 'off' : 'unavailable';
  const editable = input.canChange && loaded.length > 0 && ranges.length === 0;
  assert(
    loaded.every((weight) => offered.includes(weight)),
    'weightsStrip: every loaded weight is shown',
  );
  assert(offered.length + unknown.length <= STRIP_WEIGHTS_MAX + NAMED_WEIGHTS.length, 'weightsStrip: the strip is bounded');
  return { offered, unknown, loaded, ranges, italic, editable };
}

/** Whether the site loads a weight: listed by itself, or inside a loaded range. */
export function isLoaded(strip: WeightsStrip, weight: number): boolean {
  return strip.loaded.includes(weight) || strip.ranges.some((range) => weight >= range.low && weight <= range.high);
}

/** Whether a weight is the only one loaded, so it cannot be turned off: a font always loads at least one. */
export function isLastWeight(strip: WeightsStrip, weight: number): boolean {
  return strip.loaded.length === 1 && strip.loaded[0] === weight && strip.ranges.length === 0;
}

/** The weights written after a press on `weight`: added in order, or taken out. */
export function toggledWeights(strip: WeightsStrip, weight: number): readonly number[] {
  assert(strip.editable, 'toggledWeights: only an editable strip writes');
  assert(isWeight(weight), 'toggledWeights: a weight is between 1 and 1000');
  assert(!isLastWeight(strip, weight), 'toggledWeights: the last weight stays');
  const next = strip.loaded.includes(weight) ? strip.loaded.filter((each) => each !== weight) : ascending([...strip.loaded, weight]);
  assert(next.length > 0, 'toggledWeights: a font keeps at least one weight');
  return next;
}

/** The lightest and heaviest weight loaded, ranges included, for "Light to Bold"; undefined when none is. */
export function loadedSpan(strip: WeightsStrip): WeightRange | undefined {
  const ends = [...strip.loaded, ...strip.ranges.flatMap((range) => [range.low, range.high])];
  if (ends.length === 0) {
    return undefined;
  }
  const span = { low: Math.min(...ends), high: Math.max(...ends) };
  assert(span.low <= span.high, 'loadedSpan: the lightest is not heavier than the heaviest');
  return span;
}

/** One face of an uploaded font, as the fields read it. */
export interface FaceChoice {
  readonly file: string;
  /** As written: `"700"`, or a range `"100 900"`. */
  readonly weight: string;
  readonly style: FaceStyle;
}

export type FaceStyle = 'normal' | 'italic';

/** The faces' weights, once each, lightest first (a range sorts by its lightest end). */
export function faceWeights(faces: readonly FaceChoice[]): readonly string[] {
  assert(faces.length <= FONT_LIMITS.facesMax, 'faceWeights: an upload holds a bounded number of faces');
  const weights = [...new Set(faces.map((face) => face.weight))].sort((first, second) => Number(first.split(' ')[0]) - Number(second.split(' ')[0]));
  assert(weights.length <= faces.length, 'faceWeights: never more weights than faces');
  return weights;
}

/** The faces' styles, normal before italic. */
export function faceStyles(faces: readonly FaceChoice[]): readonly FaceStyle[] {
  assert(faces.length <= FONT_LIMITS.facesMax, 'faceStyles: an upload holds a bounded number of faces');
  const styles = (['normal', 'italic'] as const).filter((style) => faces.some((face) => face.style === style));
  assert(styles.length <= faces.length, 'faceStyles: never more styles than faces');
  return styles;
}

/** The files a choice of weights and styles leaves out: every face whose weight or style is no longer chosen. */
export function droppedFiles(faces: readonly FaceChoice[], weights: readonly string[], styles: readonly FaceStyle[]): readonly string[] {
  const dropped = faces.filter((face) => !weights.includes(face.weight) || !styles.includes(face.style)).map((face) => face.file);
  assert(dropped.length < faces.length, 'droppedFiles: a font keeps at least one file');
  assert(new Set(dropped).size === dropped.length, 'droppedFiles: each file is left out once');
  return dropped;
}

/** Whether taking `value` out of `chosen` would leave nothing: a font keeps at least one weight and one style. */
export function isLastChoice<T>(chosen: readonly T[], value: T): boolean {
  assert(chosen.length > 0, 'isLastChoice: a field always holds a choice');
  return chosen.length === 1 && Object.is(chosen[0], value);
}
