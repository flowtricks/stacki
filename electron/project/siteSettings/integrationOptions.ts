// astro.config's `integrations` array read as a syntax tree (never run) for Settings > Site's Add-ons rows, and the
// two edits those rows make: one option's literal replaced, or one entry taken out of the array (with its import,
// when nothing else uses it). Every edit touches only the bytes it owns, is read back, and is refused (undefined)
// when it cannot be confirmed. Generic config reading is ../astroConfig/configAst.ts; this file only knows add-ons.
//
// A value written as code is traced by the shared setting trace (../settingTrace/traceResolve.ts), the same one
// Settings rows use: names, imports, keys and .env files, never run. This file keeps only what is add-on specific:
// which options are plain data Stacki may rewrite, and the shape the Add-ons rows read.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { packageNameOf } from '../../../shared/properties/packages/packageNames';
import {
  SITE_INTEGRATIONS_LIMITS,
  type IntegrationEdit,
  type IntegrationEntry,
  type IntegrationOption,
  type OptionValue,
} from '../../../shared/properties/siteIntegrations';
import type { TraceValue } from '../../../shared/properties/settingTrace/settingTraceContract';
import { effectiveProperty, identifierUses, literalOf, propertyName, readConfigTree, type ConfigTree } from '../astroConfig/configAst';
import { applied, quoted, styleOf, type TextEdit } from '../astroConfig/configEdit';
import { innermost } from '../astroConfig/configPaths';
import { textDigest } from '../seo/seoFiles';
import { traceExpression } from '../settingTrace/traceResolve';
import { spanOf, type TraceFiles, type TraceModule } from '../settingTrace/traceModules';

interface ArrayOf {
  readonly array: ts.ArrayLiteralExpression;
  /** False when a spread or later code may replace the array. */
  readonly effective: boolean;
}

function integrationsArray(tree: ConfigTree): ArrayOf | undefined {
  const options = tree.options;
  if (options === undefined) {
    return undefined;
  }
  const found = effectiveProperty(tree, options, 'integrations');
  const property = found.kind === 'property' ? found.property : undefined;
  const array = property !== undefined && ts.isPropertyAssignment(property) ? innermost(property.initializer) : undefined;
  return array !== undefined && ts.isArrayLiteralExpression(array) ? { array, effective: true } : undefined;
}

/** What reading the options needs: the config as a syntax tree and as the trace's module, and the project's files. */
interface Reading {
  readonly tree: ConfigTree;
  readonly module: TraceModule;
  readonly files: TraceFiles;
}

/** The lines a node covers, 1-based and inclusive: what `{}` opens and bands. */
function linesOf(reading: Reading, node: ts.Node): { readonly line: number; readonly lineLast: number } {
  const span = spanOf(reading.module, node);
  return { line: span.line, lineLast: span.lineLast };
}

function clipped(code: string): string {
  const flat = code.replace(/\s+/g, ' ');
  return flat.length > SITE_INTEGRATIONS_LIMITS.codeCharsMax ? `${flat.slice(0, SITE_INTEGRATIONS_LIMITS.codeCharsMax - 1)}…` : flat;
}

/** The value a literal holds, when Stacki can write it back: text, a number, a switch, a list of text. */
function optionValueOf(expression: ts.Expression): OptionValue | undefined {
  const literal = literalOf(expression);
  if (literal === undefined) {
    return undefined;
  }
  const value = literal.value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return typeof value === 'string' && value.length > SITE_INTEGRATIONS_LIMITS.valueCharsMax ? undefined : value;
  }
  if (Array.isArray(value) && value.length <= SITE_INTEGRATIONS_LIMITS.listItemsMax) {
    const items = value.filter((item): item is string => typeof item === 'string');
    return items.length === value.length ? items : undefined;
  }
  return undefined;
}

// The value code leads to, as the shared trace finds it: shown beside the code only when following it reached
// somewhere else (a name, an import, a key), since code with no hop already shows its own value.
function resolvedOf(reading: Reading, expression: ts.Expression): string | undefined {
  const outcome = traceExpression(reading.files, reading.module, expression, [], textDigest);
  if (outcome.hops.length === 0) {
    return undefined;
  }
  return shownOf(outcome.value);
}

function shownOf(value: TraceValue): string | undefined {
  switch (value.kind) {
    case 'literal':
      return clipped(JSON.stringify(value.value));
    case 'data':
      return clipped(value.summary);
    case 'env':
      // Unset, or a name that looks secret: the trace sends no value, and the code already names the variable.
      return value.value === undefined ? undefined : clipped(JSON.stringify(value.value));
    case 'unresolved':
      return undefined;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

// `take` counts every option read against the add-on's `optionsMax`, nested ones included; false once it is spent.
function optionsOf(reading: Reading, object: ts.ObjectLiteralExpression, path: readonly string[], take: () => boolean): readonly IntegrationOption[] {
  const tree = reading.tree;
  const depth = path.length;
  assert(depth < SITE_INTEGRATIONS_LIMITS.depthMax, 'Integration options: nesting is bounded');
  const found: IntegrationOption[] = [];
  for (const property of object.properties) {
    if (!take()) {
      break;
    }
    const name = propertyName(property);
    const key = name ?? clipped(property.getText(tree.source));
    const at = [...path, key.slice(0, SITE_INTEGRATIONS_LIMITS.keyCharsMax)];
    const lines = linesOf(reading, property);
    // A spread, a method or a shorthand is code: shown as written; a shorthand's name is traced like any other.
    if (name === undefined || !ts.isPropertyAssignment(property)) {
      const resolved = ts.isShorthandPropertyAssignment(property) ? resolvedOf(reading, property.name) : undefined;
      found.push({ kind: 'code', key: at.at(-1) ?? key, path: at, ...lines, code: clipped(property.getText(tree.source)), resolved });
      continue;
    }
    const initializer = innermost(property.initializer);
    const value = optionValueOf(initializer);
    if (value !== undefined) {
      found.push({ kind: 'value', key: name, path: at, ...lines, value });
    } else if (ts.isObjectLiteralExpression(initializer) && at.length < SITE_INTEGRATIONS_LIMITS.depthMax) {
      found.push({ kind: 'group', key: name, path: at, ...lines, options: optionsOf(reading, initializer, at, take) });
    } else {
      found.push({ kind: 'code', key: name, path: at, ...lines, code: clipped(initializer.getText(tree.source)), resolved: resolvedOf(reading, initializer) });
    }
  }
  return found;
}

function budgetOf(max: number): () => boolean {
  let left = max;
  return () => {
    if (left <= 0) {
      return false;
    }
    left -= 1;
    return true;
  };
}

/**
 * One entry per item of the written-out `integrations` array of `config` (its project-relative file and text), at
 * most `entriesMax`. `files` is the project as the setting trace reads it, for the values code options lead to.
 */
export function readIntegrations(
  config: { readonly file: string; readonly text: string },
  files: TraceFiles,
): { readonly entries: readonly IntegrationEntry[]; readonly more: number } {
  const tree = readConfigTree(config.text);
  const found = tree === undefined ? undefined : integrationsArray(tree);
  if (tree === undefined || found === undefined) {
    return { entries: [], more: 0 };
  }
  const reading: Reading = { tree, module: { file: config.file, text: config.text, source: tree.source, json: undefined }, files };
  const modules = new Map(tree.imports.map((each) => [each.local, each.module]));
  const entries: IntegrationEntry[] = [];
  const elements = found.array.elements.slice(0, SITE_INTEGRATIONS_LIMITS.entriesMax);
  elements.forEach((element, index) => {
    const call = innermost(element);
    const direct = found.effective && ts.isCallExpression(call) && ts.isIdentifier(call.expression);
    const name = ts.isCallExpression(call) && ts.isIdentifier(call.expression) ? call.expression.text : clipped(element.getText(tree.source));
    const module = modules.get(name);
    const first = ts.isCallExpression(call) ? call.arguments[0] : undefined;
    const object = first === undefined ? undefined : innermost(first);
    const options =
      object !== undefined && ts.isObjectLiteralExpression(object) ? optionsOf(reading, object, [], budgetOf(SITE_INTEGRATIONS_LIMITS.optionsMax)) : [];
    const optionsCode =
      first !== undefined && (object === undefined || !ts.isObjectLiteralExpression(object))
        ? { code: clipped(first.getText(tree.source)), ...linesOf(reading, first) }
        : undefined;
    entries.push({
      index,
      packageName: module === undefined ? undefined : packageNameOf(module),
      name: name.slice(0, SITE_INTEGRATIONS_LIMITS.keyCharsMax),
      direct,
      ...linesOf(reading, element),
      options,
      optionsCode,
    });
  });
  assert(entries.length <= SITE_INTEGRATIONS_LIMITS.entriesMax, 'Integrations: entries are bounded');
  return { entries, more: found.array.elements.length - elements.length };
}

// The options object's property at `path` of entry `index`, when every step is written out.
function propertyAt(tree: ConfigTree, array: ts.ArrayLiteralExpression, index: number, path: readonly string[]): ts.PropertyAssignment | undefined {
  const call = array.elements[index] === undefined ? undefined : innermost(array.elements[index]);
  const first = call !== undefined && ts.isCallExpression(call) ? call.arguments[0] : undefined;
  let object = first === undefined ? undefined : innermost(first);
  let property: ts.PropertyAssignment | undefined;
  for (const key of path) {
    if (object === undefined || !ts.isObjectLiteralExpression(object)) {
      return undefined;
    }
    // The last property named `key` decides it, unless a spread after it may set it again.
    const named = [...object.properties].reverse().find((each) => propertyName(each) === key);
    const after = named === undefined ? [] : object.properties.slice(object.properties.indexOf(named) + 1);
    if (named === undefined || !ts.isPropertyAssignment(named) || after.some(ts.isSpreadAssignment)) {
      return undefined;
    }
    property = named;
    object = innermost(named.initializer);
  }
  return property;
}

function sameKind(before: OptionValue, after: OptionValue): boolean {
  if (Array.isArray(before)) {
    return Array.isArray(after);
  }
  return typeof before === typeof after && !Array.isArray(after);
}

function literalText(value: OptionValue, style: ReturnType<typeof styleOf>, quote: '"' | "'"): string {
  const own = { ...style, quote };
  if (typeof value === 'string') {
    return quoted(value, own);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return `[${value.map((item) => quoted(item, own)).join(', ')}]`;
}

/** The config with `edit` made, or undefined when it cannot be made with certainty. Nothing else changes. */
export function editIntegrations(text: string, edit: IntegrationEdit): string | undefined {
  const tree = readConfigTree(text);
  const found = tree === undefined ? undefined : integrationsArray(tree);
  if (tree === undefined || found === undefined) {
    return undefined;
  }
  const element = found.array.elements[edit.index];
  const call = element === undefined ? undefined : innermost(element);
  if (element === undefined || call === undefined || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) {
    return undefined;
  }
  switch (edit.kind) {
    case 'set': {
      if (typeof edit.value === 'number' && !Number.isFinite(edit.value)) {
        return undefined;
      }
      const property = propertyAt(tree, found.array, edit.index, edit.path);
      const literal = property === undefined ? undefined : innermost(property.initializer);
      const before = literal === undefined ? undefined : optionValueOf(literal);
      if (literal === undefined || before === undefined || !sameKind(before, edit.value)) {
        return undefined;
      }
      // The literal keeps its own quote mark, so the line reads as the person wrote it.
      const own = literal.getText(tree.source).trimStart().startsWith('"') ? '"' : "'";
      const replacement: TextEdit = { start: literal.getStart(tree.source), end: literal.end, text: literalText(edit.value, styleOf(text), own) };
      const after = applied(text, [replacement]);
      const check = readConfigTree(after);
      const back = check === undefined ? undefined : integrationsArray(check);
      const read = back === undefined || check === undefined ? undefined : propertyAt(check, back.array, edit.index, edit.path);
      const value = read === undefined ? undefined : optionValueOf(innermost(read.initializer));
      return value !== undefined && JSON.stringify(value) === JSON.stringify(edit.value) ? after : undefined;
    }
    case 'remove':
      return removedEntry(text, tree, found.array, edit.index, call.expression.text);
    default: {
      const exhaustive: never = edit;
      return exhaustive;
    }
  }
}

function removedEntry(text: string, tree: ConfigTree, array: ts.ArrayLiteralExpression, index: number, binding: string): string | undefined {
  const element = array.elements[index];
  assert(element !== undefined, 'A removed entry exists');
  const elements = array.elements;
  const next = elements[index + 1];
  const previous = elements[index - 1];
  // The entry and the comma after it (or, for the last one, the comma before it), so the list stays well formed.
  let start = element.getFullStart();
  let end = element.end;
  if (next !== undefined) {
    end = next.getFullStart();
    const comma = text.indexOf(',', element.end);
    assert(comma >= 0, 'Array items are separated by commas');
    assert(comma < next.getStart(tree.source), 'The comma after an item comes before the next one');
    end = comma + 1;
    start = element.getStart(tree.source);
    // The line the entry was on goes with it when it stood alone.
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    if (/^[ \t]*$/.test(text.slice(lineStart, start)) && /^[ \t]*\r?\n/.test(text.slice(end))) {
      start = lineStart;
      end += /^[ \t]*\r?\n/.exec(text.slice(end))?.[0].length ?? 0;
    }
  } else if (previous !== undefined) {
    start = previous.end;
    const trailing = /^\s*,/.exec(text.slice(element.end))?.[0].length ?? 0;
    end = element.end + trailing;
  } else {
    start = element.getStart(tree.source);
    const trailing = /^\s*,/.exec(text.slice(element.end))?.[0].length ?? 0;
    end = element.end + trailing;
  }
  const edits: TextEdit[] = [{ start, end, text: '' }];
  const declaration = tree.source.statements.find(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) && statement.importClause?.name?.text === binding && statement.importClause.namedBindings === undefined,
  );
  if (declaration !== undefined && identifierUses(tree, binding) === 2) {
    const lineEnd = /^[ \t]*\r?\n/.exec(text.slice(declaration.end))?.[0].length ?? 0;
    edits.push({ start: declaration.getStart(tree.source), end: declaration.end + lineEnd, text: '' });
  }
  const after = applied(text, edits);
  const check = readConfigTree(after);
  const back = check === undefined ? undefined : integrationsArray(check);
  return back !== undefined && back.array.elements.length === elements.length - 1 ? after : undefined;
}
