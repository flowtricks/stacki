// Nested settings of an astro.config, read and written by their path (`['build', 'format']`), as text and
// never run (configAst.ts reads, configEdit.ts splices). A path is followed only through objects written out
// in full: a step that is code, set again by a later spread, or changed after the object is written stops the
// walk and the setting is code, which is shown read-only and left exactly as it is. A write replaces only the
// value it owns, adds only the property it needs, or removes only that property; every other byte stays.
// Generic: the site settings, redirects and config screens build on it, and so may any later feature.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { ASTRO_CONFIG_LIMITS, effectiveProperty, literalOf, readConfigTree, writtenProperty, type ConfigTree, type Literal } from './configAst';
import { addProperties, applied, lineIndent, quoted, removeProperty, styleOf, type TextEdit, type TextStyle } from './configEdit';

export const CONFIG_PATH_LIMITS = {
  /** `['i18n', 'routing', 'prefixDefaultLocale']` is the deepest path any screen asks for. */
  segmentsMax: 4,
  keyCharsMax: 512,
  /** Items of one written value: a list of locales, or the entries of one small object. */
  valueItemsMax: 256,
} as const satisfies Record<string, number>;

export type ConfigPath = readonly string[];

export type PathSetting = { readonly kind: 'unset' } | { readonly kind: 'code' } | { readonly kind: 'value'; readonly value: Literal };

export type PathEdit = { readonly kind: 'written'; readonly text: string } | { readonly kind: 'refused'; readonly reason: 'code' | 'unusual' };

function checkPath(path: ConfigPath): void {
  assert(path.length > 0, 'A config path names a setting');
  assert(path.length <= CONFIG_PATH_LIMITS.segmentsMax, 'A config path is short');
  for (const segment of path) {
    assert(segment.length > 0, 'A config path segment is a name');
    assert(segment.length <= CONFIG_PATH_LIMITS.keyCharsMax, 'A config path segment is bounded');
  }
}

/** The expression inside `x as const`, `x satisfies T` and parentheses: what the value is. */
export function innermost(expression: ts.Expression): ts.Expression {
  let current = expression;
  for (let depth = 0; depth < ASTRO_CONFIG_LIMITS.depthMax; depth += 1) {
    if (ts.isAsExpression(current) || ts.isSatisfiesExpression(current) || ts.isParenthesizedExpression(current)) {
      current = current.expression;
    } else {
      return current;
    }
  }
  return current;
}

type Step =
  | { readonly kind: 'unset'; readonly object: ts.ObjectLiteralExpression; readonly index: number }
  | { readonly kind: 'code' }
  | { readonly kind: 'found'; readonly object: ts.ObjectLiteralExpression; readonly property: ts.PropertyAssignment };

// Follows the path through written-out objects. `unset` names the object where the walk ran out and how many
// segments it had already passed; `found` is the property that decides the last segment.
function walk(tree: ConfigTree, path: ConfigPath): Step {
  checkPath(path);
  let object = tree.options;
  if (object === undefined) {
    return { kind: 'code' };
  }
  for (let index = 0; index < path.length; index += 1) {
    const key = path[index];
    assert(key !== undefined, 'A path segment exists inside its bounds');
    const found = effectiveProperty(tree, object, key);
    if (found.kind === 'code') {
      return found;
    }
    if (found.kind === 'unset') {
      return { kind: 'unset', object, index };
    }
    // A shorthand (`site,`) or a method is code: its value is not written here.
    if (!ts.isPropertyAssignment(found.property)) {
      return { kind: 'code' };
    }
    if (index === path.length - 1) {
      return { kind: 'found', object, property: found.property };
    }
    const inner = innermost(found.property.initializer);
    if (!ts.isObjectLiteralExpression(inner)) {
      return { kind: 'code' };
    }
    object = inner;
  }
  assert(false, 'A walk returns from inside its loop');
}

/** What the config says at `path`: plain data, code, or nothing. */
export function settingAt(tree: ConfigTree | undefined, path: ConfigPath): PathSetting {
  if (tree === undefined) {
    return { kind: 'code' };
  }
  const step = walk(tree, path);
  if (step.kind !== 'found') {
    return { kind: step.kind };
  }
  const value = literalOf(step.property.initializer);
  return value === undefined ? { kind: 'code' } : { kind: 'value', value: value.value };
}

/**
 * The code that decides `path`, exactly as written: the property itself (`cssTarget: 'safari15.4'`), or, where a
 * step is code (`vite: viteConfig`, a spread after it), the code that stands in its way. Undefined when nothing
 * written decides it. Shown to people ("Set in code" and the `{}` view); never parsed again or rewritten.
 */
export function sourceAt(tree: ConfigTree | undefined, path: ConfigPath): string | undefined {
  const deciding = decidingNodeAt(tree, path);
  return tree === undefined || deciding === undefined ? undefined : deciding.node.getText(tree.source);
}

/**
 * The node `sourceAt` shows, and how many segments of `path` it already passed: the property of the last
 * segment (`passed` is the whole path), or the property or spread that stands in the way (fewer). Where a step
 * is code (`vite: viteConfig`), the rest of the path is what remains to follow inside its value.
 */
export function decidingNodeAt(
  tree: ConfigTree | undefined,
  path: ConfigPath,
): { readonly node: ts.ObjectLiteralElementLike; readonly passed: number } | undefined {
  checkPath(path);
  let object = tree?.options;
  if (tree === undefined || object === undefined) {
    return undefined;
  }
  for (let index = 0; index < path.length; index += 1) {
    const key = path[index];
    assert(key !== undefined, 'A path segment exists inside its bounds');
    const property = writtenProperty(object, key);
    const after = property === undefined ? object.properties : object.properties.slice(object.properties.indexOf(property) + 1);
    const spread = after.find((each) => ts.isSpreadAssignment(each) || (each.name !== undefined && ts.isComputedPropertyName(each.name)));
    if (spread !== undefined) {
      return { node: spread, passed: index };
    }
    if (property === undefined) {
      return undefined;
    }
    const inner = ts.isPropertyAssignment(property) ? innermost(property.initializer) : undefined;
    if (index === path.length - 1 || inner === undefined || !ts.isObjectLiteralExpression(inner)) {
      assert(index < path.length, 'A deciding property is on the path');
      return { node: property, passed: index + 1 };
    }
    object = inner;
  }
  return undefined;
}

function keyCode(key: string, style: TextStyle): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : quoted(key, style);
}

function isList(value: Literal): value is readonly Literal[] {
  return Array.isArray(value);
}

// A plain value, or a short list of plain values (`cssTarget: ['safari15.4', 'chrome100']`): one line reads best.
function isFlat(value: Literal): boolean {
  if (isList(value)) {
    return value.length <= 8 && value.every((item) => typeof item !== 'object');
  }
  return typeof value !== 'object';
}

/** The longest object written on one line; a longer one takes a line per entry. */
const ONE_LINE_CHARS_MAX = 100;

/**
 * A value as code in the config's own quoting. A list and a small object of plain values stay on one line; a
 * larger object takes one line per entry at `indent` plus one step, the way people write configs.
 */
export function literalCode(value: Literal, style: TextStyle, indent: string, depth = 0): string {
  assert(depth < ASTRO_CONFIG_LIMITS.depthMax, 'A written value is shallow');
  if (typeof value === 'string') {
    return quoted(value, style);
  }
  if (typeof value === 'number') {
    assert(Number.isFinite(value), 'A written number is finite');
    return String(value);
  }
  if (typeof value === 'boolean') {
    return String(value);
  }
  if (isList(value)) {
    assert(value.length <= CONFIG_PATH_LIMITS.valueItemsMax, 'A written list is bounded');
    return `[${value.map((item) => literalCode(item, style, indent, depth + 1)).join(', ')}]`;
  }
  const entries = Object.entries(value);
  assert(entries.length <= CONFIG_PATH_LIMITS.valueItemsMax, 'A written object is bounded');
  if (entries.length === 0) {
    return '{}';
  }
  if (entries.length <= 3 && entries.every(([, item]) => isFlat(item))) {
    const line = `{ ${entries.map(([key, item]) => `${keyCode(key, style)}: ${literalCode(item, style, indent, depth + 1)}`).join(', ')} }`;
    if (line.length <= ONE_LINE_CHARS_MAX) {
      return line;
    }
  }
  const inner = indent + style.step;
  const lines = entries.map(
    ([key, item], index) =>
      `${inner}${keyCode(key, style)}: ${literalCode(item, style, inner, depth + 1)}${index === entries.length - 1 ? style.trailingComma : ','}`,
  );
  return `{${style.eol}${lines.join(style.eol)}${style.eol}${indent}}`;
}

// The indentation a new property of `object` takes: its first property's, or one step past the brace's line.
function propertyIndent(text: string, tree: ConfigTree, object: ts.ObjectLiteralExpression, style: TextStyle): string {
  const first = object.properties[0];
  if (first !== undefined && text.slice(object.getStart(tree.source), first.getStart(tree.source)).includes('\n')) {
    return lineIndent(text, first.getStart(tree.source));
  }
  return lineIndent(text, object.getStart(tree.source)) + style.step;
}

function nested(path: ConfigPath, value: Literal): Literal {
  let built = value;
  for (const segment of [...path].reverse()) {
    built = { [segment]: built };
  }
  return built;
}

function same(first: Literal, second: Literal): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

/** The edit that makes `path` hold `value`, or removes it when `value` is undefined; undefined when nothing changes. */
function editAt(text: string, tree: ConfigTree, path: ConfigPath, value: Literal | undefined): TextEdit | 'refused-code' | 'none' {
  const step = walk(tree, path);
  const style = styleOf(text);
  switch (step.kind) {
    case 'code':
      return 'refused-code';
    case 'unset': {
      if (value === undefined) {
        return 'none';
      }
      const key = path[step.index];
      assert(key !== undefined, 'An unset step names its segment');
      const indent = propertyIndent(text, tree, step.object, style);
      const built = nested(path.slice(step.index + 1), value);
      return addProperties(text, step.object, tree, [`${keyCode(key, style)}: ${literalCode(built, style, indent)}`], style);
    }
    case 'found': {
      const current = literalOf(step.property.initializer);
      // Never rewrite code: only a value written as plain data is replaced or taken out.
      if (current === undefined) {
        return 'refused-code';
      }
      if (value === undefined) {
        return removeProperty(text, step.object, tree, step.property);
      }
      if (same(current.value, value)) {
        return 'none';
      }
      const target = innermost(step.property.initializer);
      const indent = lineIndent(text, step.property.getStart(tree.source));
      return { start: target.getStart(tree.source), end: target.end, text: literalCode(value, style, indent) };
    }
    default: {
      const exhaustive: never = step;
      return exhaustive;
    }
  }
}

/**
 * The config with `path` set to `value` (removed when undefined). Refused when any step is code, or when the
 * result does not read back as exactly that value. Setting what is already there returns the text unchanged.
 */
export function setAt(text: string, path: ConfigPath, value: Literal | undefined): PathEdit {
  const tree = readConfigTree(text);
  if (tree?.options === undefined) {
    return { kind: 'refused', reason: 'unusual' };
  }
  const edit = editAt(text, tree, path, value);
  if (edit === 'refused-code') {
    return { kind: 'refused', reason: 'code' };
  }
  if (edit === 'none') {
    return { kind: 'written', text };
  }
  const written = applied(text, [edit]);
  assert(written !== text, 'A config edit changes the text');
  const after = settingAt(readConfigTree(written), path);
  const confirmed = value === undefined ? after.kind === 'unset' : after.kind === 'value' && same(after.value, value);
  return confirmed ? { kind: 'written', text: written } : { kind: 'refused', reason: 'unusual' };
}
