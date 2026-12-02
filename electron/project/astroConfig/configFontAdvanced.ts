// A font entry's advanced settings (shared/properties/fonts/fontAdvanced.ts), read from and written to the
// entry's syntax tree. Each key is read on its own: a value written as plain data that passes the shared rules
// is data; an expression, or data Stacki cannot vouch for, is code for that key only, so one computed setting
// never hides the rest of the entry. The Google provider's `options.experimental.variableAxis` is reached
// through plain objects only. An edit sets or removes exactly one key as a splice at the parser's positions;
// the caller (configFontEdit.ts) reads the result back and refuses anything it cannot confirm.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import {
  ADVANCED_LIMITS,
  axisRangeProblem,
  fallbacksProblem,
  FONT_DISPLAYS,
  FONT_FILE_FORMATS,
  isStretch,
  isSubsetName,
  isUnicodeRange,
  parseTagSettings,
  type AdvancedEdit,
  type AdvancedSetting,
  type AxisRange,
  type FontAdvancedView,
} from '../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import { hasSpread, literalOf, propertyName, type ConfigTree, type Literal } from './configAst';
import { lineIndent, quoted, removeProperty, type TextEdit, type TextStyle } from './configEdit';

/** The top-level keys of an entry read here; `options` is read for `variableAxis` only. */
export const ADVANCED_ENTRY_KEYS = [
  'fallbacks',
  'optimizedFallbacks',
  'display',
  'subsets',
  'formats',
  'unicodeRange',
  'featureSettings',
  'variationSettings',
  'stretch',
] as const;
type EntryKey = (typeof ADVANCED_ENTRY_KEYS)[number];

export function isAdvancedEntryKey(key: string): key is EntryKey {
  return ADVANCED_ENTRY_KEYS.some((each) => each === key);
}

const UNSET = { kind: 'unset' } as const;
const CODE = { kind: 'code' } as const;

function lastProperty(object: ts.ObjectLiteralExpression, key: string): ts.ObjectLiteralElementLike | undefined {
  return [...object.properties].reverse().find((property) => propertyName(property) === key);
}

function stringList(value: Literal, max: number): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length > max) {
    return undefined;
  }
  const items = value.filter((item): item is string => typeof item === 'string');
  return items.length === value.length ? items : undefined;
}

function unique<T>(values: readonly T[]): boolean {
  return new Set(values.map((value) => JSON.stringify(value))).size === values.length;
}

/** One key's literal as the shared rules accept it; undefined when they do not. */
function valueOf(key: EntryKey, value: Literal): AdvancedSetting<unknown> | undefined {
  switch (key) {
    case 'fallbacks': {
      const list = stringList(value, FONT_LIMITS.valuesMax);
      return list !== undefined && fallbacksProblem(list) === undefined ? { kind: 'value', value: list } : undefined;
    }
    case 'subsets': {
      const list = stringList(value, FONT_LIMITS.valuesMax);
      return list !== undefined && list.length > 0 && list.every(isSubsetName) && unique(list) ? { kind: 'value', value: list } : undefined;
    }
    case 'formats': {
      const list = stringList(value, FONT_FILE_FORMATS.length);
      const known = list?.every((item) => FONT_FILE_FORMATS.some((format) => format === item)) ?? false;
      return list !== undefined && list.length > 0 && known && unique(list) ? { kind: 'value', value: list } : undefined;
    }
    case 'unicodeRange': {
      const list = stringList(value, ADVANCED_LIMITS.unicodeRangesMax);
      return list !== undefined && list.length > 0 && list.every(isUnicodeRange) && unique(list) ? { kind: 'value', value: list } : undefined;
    }
    case 'optimizedFallbacks':
      return typeof value === 'boolean' ? { kind: 'value', value } : undefined;
    case 'display':
      return FONT_DISPLAYS.some((display) => display === value) ? { kind: 'value', value } : undefined;
    case 'featureSettings':
    case 'variationSettings':
      return typeof value === 'string' && parseTagSettings(value) !== undefined ? { kind: 'value', value } : undefined;
    case 'stretch':
      return typeof value === 'string' && isStretch(value) ? { kind: 'value', value } : undefined;
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

function settingOfKey(element: ts.ObjectLiteralExpression, key: EntryKey): AdvancedSetting<unknown> {
  const property = lastProperty(element, key);
  if (property === undefined) {
    return UNSET;
  }
  const literal = ts.isPropertyAssignment(property) ? literalOf(property.initializer) : undefined;
  return (literal === undefined ? undefined : valueOf(key, literal.value)) ?? CODE;
}

/** A property's value as a plain object literal without spreads; `missing` when the key is not written. */
function plainObject(object: ts.ObjectLiteralExpression, key: string): ts.ObjectLiteralExpression | 'missing' | 'code' {
  const property = lastProperty(object, key);
  if (property === undefined) {
    return 'missing';
  }
  if (!ts.isPropertyAssignment(property) || !ts.isObjectLiteralExpression(property.initializer) || hasSpread(property.initializer)) {
    return 'code';
  }
  return property.initializer;
}

function isList(value: Literal): value is readonly Literal[] {
  return Array.isArray(value);
}

function isRecord(value: Literal): value is { readonly [key: string]: Literal } {
  return typeof value === 'object' && !Array.isArray(value);
}

function axisBound(value: Literal | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** `9`, `[9, 144]` or `{ min: 9, max: 144 }` as a range; strings and other shapes are not read. */
function axisValue(tag: string, value: Literal): AxisRange | undefined {
  const single = axisBound(value);
  if (single !== undefined) {
    return { tag, min: single, max: single };
  }
  if (isList(value)) {
    const min = axisBound(value[0]);
    const max = axisBound(value[1]);
    return value.length === 2 && min !== undefined && max !== undefined ? { tag, min, max } : undefined;
  }
  if (isRecord(value)) {
    const min = axisBound(value['min']);
    const max = axisBound(value['max']);
    return Object.keys(value).length === 2 && min !== undefined && max !== undefined ? { tag, min, max } : undefined;
  }
  return undefined;
}

function axesOf(value: Literal): readonly AxisRange[] | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const ranges: AxisRange[] = [];
  for (const [tag, values] of Object.entries(value)) {
    if (!isList(values) || values.length === 0) {
      return undefined;
    }
    for (const each of values) {
      const range = axisValue(tag, each);
      if (range === undefined || axisRangeProblem(range) !== undefined || ranges.length >= ADVANCED_LIMITS.axisRangesMax) {
        return undefined;
      }
      ranges.push(range);
    }
  }
  return ranges.length > 0 && unique(ranges) ? ranges : undefined;
}

/** Where `variableAxis` sits: the objects on the way, as far as they are plain. */
interface AxisPath {
  readonly options: ts.ObjectLiteralExpression | 'missing' | 'code';
  readonly experimental: ts.ObjectLiteralExpression | 'missing' | 'code';
  readonly property: ts.ObjectLiteralElementLike | undefined;
}

function axisPath(element: ts.ObjectLiteralExpression): AxisPath {
  const options = plainObject(element, 'options');
  const experimental = typeof options === 'string' ? options : plainObject(options, 'experimental');
  const property = typeof experimental === 'string' ? undefined : lastProperty(experimental, 'variableAxis');
  return { options, experimental, property };
}

function variableAxisOf(element: ts.ObjectLiteralExpression): AdvancedSetting<readonly AxisRange[]> {
  const found = axisPath(element);
  if (found.options === 'missing' || found.experimental === 'missing') {
    return UNSET;
  }
  if (found.options === 'code' || found.experimental === 'code') {
    return CODE;
  }
  if (found.property === undefined) {
    return UNSET;
  }
  const literal = ts.isPropertyAssignment(found.property) ? literalOf(found.property.initializer) : undefined;
  const ranges = literal === undefined ? undefined : axesOf(literal.value);
  return ranges === undefined ? CODE : { kind: 'value', value: ranges };
}

// The view's own type for each key, checked by the shared rules above before it is narrowed here.
function typed<T>(setting: AdvancedSetting<unknown>, check: (value: unknown) => value is T): AdvancedSetting<T> {
  if (setting.kind !== 'value') {
    return setting;
  }
  return check(setting.value) ? { kind: 'value', value: setting.value } : CODE;
}

const isStrings = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');
const isString = (value: unknown): value is string => typeof value === 'string';
const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isDisplay = (value: unknown): value is (typeof FONT_DISPLAYS)[number] => FONT_DISPLAYS.some((display) => display === value);
const isFormats = (value: unknown): value is readonly (typeof FONT_FILE_FORMATS)[number][] =>
  Array.isArray(value) && value.every((item) => FONT_FILE_FORMATS.some((format) => format === item));

/** Every advanced setting of one written-out entry. */
export function readAdvanced(element: ts.ObjectLiteralExpression): FontAdvancedView {
  const view: FontAdvancedView = {
    fallbacks: typed(settingOfKey(element, 'fallbacks'), isStrings),
    optimizedFallbacks: typed(settingOfKey(element, 'optimizedFallbacks'), isBoolean),
    display: typed(settingOfKey(element, 'display'), isDisplay),
    subsets: typed(settingOfKey(element, 'subsets'), isStrings),
    formats: typed(settingOfKey(element, 'formats'), isFormats),
    unicodeRange: typed(settingOfKey(element, 'unicodeRange'), isStrings),
    featureSettings: typed(settingOfKey(element, 'featureSettings'), isString),
    variationSettings: typed(settingOfKey(element, 'variationSettings'), isString),
    stretch: typed(settingOfKey(element, 'stretch'), isString),
    variableAxis: variableAxisOf(element),
  };
  assert(Object.keys(view).length === ADVANCED_ENTRY_KEYS.length + 1, 'Every advanced key is read');
  return view;
}

// ---------------------------------------------------------------------------
// Writing one key
// ---------------------------------------------------------------------------

/** Ranges grouped by tag in the order each tag first appears: how they are written and how they read back. */
export function groupedAxes(ranges: readonly AxisRange[]): readonly AxisRange[] {
  const tags = [...new Set(ranges.map((range) => range.tag))];
  return tags.flatMap((tag) => ranges.filter((range) => range.tag === tag));
}

function numberCode(value: number): string {
  assert(Number.isFinite(value), 'Axis values are finite');
  return String(value);
}

function axesCode(ranges: readonly AxisRange[]): string {
  assert(ranges.length > 0, 'variableAxis lists at least one range');
  assert(ranges.length <= ADVANCED_LIMITS.axisRangesMax, 'variableAxis is bounded');
  const grouped = groupedAxes(ranges);
  const tags = [...new Set(grouped.map((range) => range.tag))];
  const parts = tags.map((tag) => {
    const values = grouped
      .filter((range) => range.tag === tag)
      .map((range) => (range.min === range.max ? numberCode(range.min) : `[${numberCode(range.min)}, ${numberCode(range.max)}]`));
    return `${tag}: [${values.join(', ')}]`;
  });
  return `{ ${parts.join(', ')} }`;
}

/** The code of a value, in the config's own quotes; undefined when the edit removes the key. */
export function advancedValueCode(edit: AdvancedEdit, style: TextStyle): string | undefined {
  const list = (values: readonly string[]): string => `[${values.map((value) => quoted(value, style)).join(', ')}]`;
  switch (edit.key) {
    case 'fallbacks':
    case 'subsets':
    case 'formats':
    case 'unicodeRange':
      return edit.value === undefined ? undefined : list(edit.value);
    case 'optimizedFallbacks':
      return edit.value === undefined ? undefined : String(edit.value);
    case 'display':
    case 'featureSettings':
    case 'variationSettings':
    case 'stretch':
      return edit.value === undefined ? undefined : quoted(edit.value, style);
    case 'variableAxis':
      return edit.value === undefined ? undefined : axesCode(edit.value);
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

/** Sets `key` of `object` to `code`: its value replaced where written, else added after the last key. */
export function setObjectKey(text: string, tree: ConfigTree, object: ts.ObjectLiteralExpression, key: string, code: string, style: TextStyle): TextEdit {
  const existing = lastProperty(object, key);
  if (existing !== undefined && ts.isPropertyAssignment(existing)) {
    return { start: existing.initializer.getStart(tree.source), end: existing.initializer.end, text: code };
  }
  const last = object.properties.at(-1);
  if (last === undefined) {
    const inner = text.slice(object.getStart(tree.source) + 1, object.end - 1);
    assert(inner.trim() === '', 'An object without properties holds at most a blank');
    return { start: object.getStart(tree.source), end: object.end, text: `{ ${key}: ${code} }` };
  }
  const comma = /^\s*,/.exec(text.slice(last.end))?.[0];
  const at = last.end + (comma?.length ?? 0);
  const multiline = text.slice(object.getStart(tree.source), last.getStart(tree.source)).includes('\n');
  const indent = lineIndent(text, last.getStart(tree.source));
  const lead = multiline ? `${style.eol}${indent}` : ' ';
  return { start: at, end: at, text: `${comma === undefined ? ',' : ''}${lead}${key}: ${code}${comma === undefined ? '' : ','}` };
}

function variableAxisEdit(
  text: string,
  tree: ConfigTree,
  element: ts.ObjectLiteralExpression,
  code: string | undefined,
  style: TextStyle,
): TextEdit | undefined {
  const found = axisPath(element);
  if (found.options === 'code' || found.experimental === 'code') {
    return undefined;
  }
  if (code === undefined) {
    if (found.property === undefined || found.options === 'missing' || found.experimental === 'missing') {
      return undefined;
    }
    // An object the removal would leave empty goes with it, outermost first.
    if (found.experimental.properties.length === 1) {
      const experimental = lastProperty(found.options, 'experimental');
      assert(experimental !== undefined, 'A plain experimental object is a property of options');
      if (found.options.properties.length === 1) {
        const options = lastProperty(element, 'options');
        assert(options !== undefined, 'A plain options object is a property of the entry');
        return removeProperty(text, element, tree, options);
      }
      return removeProperty(text, found.options, tree, experimental);
    }
    return removeProperty(text, found.experimental, tree, found.property);
  }
  if (found.options === 'missing') {
    return setObjectKey(text, tree, element, 'options', `{ experimental: { variableAxis: ${code} } }`, style);
  }
  if (found.experimental === 'missing') {
    return setObjectKey(text, tree, found.options, 'experimental', `{ variableAxis: ${code} }`, style);
  }
  return setObjectKey(text, tree, found.experimental, 'variableAxis', code, style);
}

/** The splice that makes one advanced edit; undefined when the place it goes is not plain data. */
export function advancedEdit(text: string, tree: ConfigTree, element: ts.ObjectLiteralExpression, edit: AdvancedEdit, style: TextStyle): TextEdit | undefined {
  const code = advancedValueCode(edit, style);
  if (edit.key === 'variableAxis') {
    return variableAxisEdit(text, tree, element, code, style);
  }
  const existing = lastProperty(element, edit.key);
  if (code !== undefined) {
    return setObjectKey(text, tree, element, edit.key, code, style);
  }
  return existing === undefined ? undefined : removeProperty(text, element, tree, existing);
}

/** What an edit should read back as. */
export function expectedSetting(edit: AdvancedEdit): AdvancedSetting<unknown> {
  if (edit.value === undefined) {
    return UNSET;
  }
  return { kind: 'value', value: edit.key === 'variableAxis' ? groupedAxes(edit.value) : edit.value };
}
