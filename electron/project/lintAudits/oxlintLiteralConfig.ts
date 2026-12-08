// Oxlint's configs that Stacki edits in place (docs/lint-audits.md, "Oxlint"): `.oxlintrc.json`, which Oxlint reads as
// JSON with comments and trailing commas, and the `lint` block of a Vite+ `vite.config.*`. Both are read with
// TypeScript's own parser (a runtime dependency already, lintWiring.ts), so a comment, a trailing comma or a quote
// style never stops a read, and an edit replaces only the span of the one property it changes: every other byte of the
// file stays as written.
//
// A Vite+ config is code, so it is edited only while the path being changed is plain values written out: the default
// export (`export default defineConfig({ … })`, `export default { … }`, `module.exports = …`) is an object literal with
// no spread, its `lint` an object literal with no spread, and `lint.rules` an object literal whose keys are names or
// strings and whose values are strings, numbers, booleans, null, and lists and objects of them. Anything else (a
// variable, a call, a spread, a function config) is `code`: read through the tool itself, never rewritten.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Data, DataRecord } from '../../../shared/core/boundary';
import { err, ok, type Result } from '../../../shared/core/result';
import type { LintDataEdit } from '../../../shared/properties/lintAudits/lintRulePlan';

/** The two kinds of Oxlint config Stacki edits. */
export type OxlintLiteralKind = 'jsonc' | 'vite-lint';

/**
 * A config as Stacki reads it. `data`: plain values, `value` the config object (for Vite+, the `lint` block, holding
 * only its `rules`). `no-lint`: a Vite+ config with no `lint` block; `editable` when one may be added. `code`: the path
 * Stacki would edit is not plain values.
 */
export type OxlintLiteralReading =
  { readonly kind: 'data'; readonly value: DataRecord } | { readonly kind: 'no-lint'; readonly editable: boolean } | { readonly kind: 'code' };

/** Why an edit was refused: the path it changes is not plain values (the file was read as code). */
export interface OxlintLiteralRefusal {
  readonly code: 'not-literal';
  readonly detail: string;
}

/** Reads a `.oxlintrc.json` or a Vite+ config. */
export function readOxlintLiteral(text: string, kind: OxlintLiteralKind, fileName: string): OxlintLiteralReading {
  const root = rootObject(text, kind, fileName);
  if (root === undefined) {
    return { kind: 'code' };
  }
  if (kind === 'jsonc') {
    const value = literalValue(root.object, root.source, 0);
    return value.ok && isRecord(value.value) ? { kind: 'data', value: value.value } : { kind: 'code' };
  }
  if (hasSpread(root.object)) {
    return { kind: 'code' };
  }
  const lint = propertyNamed(root.object, 'lint', root.source);
  if (lint === undefined) {
    return { kind: 'no-lint', editable: true };
  }
  if (lint.kind === 'not-literal') {
    return { kind: 'code' };
  }
  const block = lint.property.initializer;
  if (!ts.isObjectLiteralExpression(block) || hasSpread(block)) {
    return { kind: 'code' };
  }
  const rules = propertyNamed(block, 'rules', root.source);
  if (rules === undefined) {
    return { kind: 'data', value: {} };
  }
  if (rules.kind === 'not-literal') {
    return { kind: 'code' };
  }
  const value = literalValue(rules.property.initializer, root.source, 0);
  return value.ok && isRecord(value.value) ? { kind: 'data', value: { rules: value.value } } : { kind: 'code' };
}

/**
 * Applies key edits to a config's text, one at a time, each re-reading the text the one before left. `path` starts at
 * the config object (for Vite+, `prefix` is `["lint"]`, so `["lint", "rules", id]`). A set replaces the value's span,
 * or adds the property (and any object on the way to it) after the last one, in the object's own layout; a remove takes
 * the property's line out. An edit that meets anything but plain values on its path is refused.
 */
export function editOxlintLiteral(
  text: string,
  kind: OxlintLiteralKind,
  fileName: string,
  prefix: readonly string[],
  edits: readonly LintDataEdit[],
): Result<string, OxlintLiteralRefusal> {
  let current = text;
  for (const edit of edits) {
    const path = [...prefix, ...edit.path].map(String);
    const next = editOnce(current, kind, fileName, path, 'remove' in edit ? undefined : edit.value);
    if (!next.ok) {
      return next;
    }
    current = next.value;
  }
  return ok(current);
}

// ----- reading -----

interface Root {
  readonly source: ts.SourceFile;
  readonly object: ts.ObjectLiteralExpression;
}

function rootObject(text: string, kind: OxlintLiteralKind, fileName: string): Root | undefined {
  if (kind === 'jsonc') {
    const source = ts.parseJsonText(fileName, text);
    // A JSON file whose text does not parse has diagnostics; Oxlint will say what is wrong (config-error).
    if (parseDiagnostics(source) > 0) {
      return undefined;
    }
    const statement = source.statements[0];
    const expression = statement?.expression;
    return expression !== undefined && ts.isObjectLiteralExpression(expression) ? { source, object: expression } : undefined;
  }
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKindOf(fileName));
  if (parseDiagnostics(source) > 0) {
    return undefined;
  }
  const exported = exportedValue(source);
  if (exported === undefined) {
    return undefined;
  }
  const value = unwrapped(exported);
  return ts.isObjectLiteralExpression(value) ? { source, object: value } : undefined;
}

function parseDiagnostics(source: ts.SourceFile): number {
  // `parseDiagnostics` is the parser's own list; it is internal in TypeScript's typings, so it is read as unknown.
  const listed: unknown = Reflect.get(source, 'parseDiagnostics');
  return Array.isArray(listed) ? listed.length : 0;
}

function scriptKindOf(fileName: string): ts.ScriptKind {
  return /\.[cm]?ts$/.test(fileName) ? ts.ScriptKind.TS : ts.ScriptKind.JS;
}

/** The exported config value: `export default <value>` or `module.exports = <value>`. */
function exportedValue(source: ts.SourceFile): ts.Expression | undefined {
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement) && statement.isExportEquals !== true) {
      return statement.expression;
    }
    if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression)) {
      const { left, right, operatorToken } = statement.expression;
      if (operatorToken.kind === ts.SyntaxKind.EqualsToken && left.getText(source) === 'module.exports') {
        return right;
      }
    }
  }
  return undefined;
}

/**
 * The object a config exports, past `defineConfig(…)` with that one argument, parentheses, `satisfies` and `as`. A
 * function config (`defineConfig(() => …)`) is not an object, so it stays code.
 */
function unwrapped(expression: ts.Expression): ts.Expression {
  let current = expression;
  // Each pass removes one wrapper from a finite tree, so the walk ends within the node count of the expression.
  for (let pass = 0; pass <= expression.getFullWidth(); pass += 1) {
    if (ts.isParenthesizedExpression(current) || ts.isSatisfiesExpression(current) || ts.isAsExpression(current)) {
      current = current.expression;
    } else if (ts.isCallExpression(current) && current.arguments.length === 1 && isDefineConfig(current.expression)) {
      const argument = current.arguments[0];
      assert(argument !== undefined, 'unwrapped: a call with one argument has it');
      current = argument;
    } else {
      return current;
    }
  }
  return current;
}

function isDefineConfig(callee: ts.Expression): boolean {
  return ts.isIdentifier(callee) && callee.text === 'defineConfig';
}

function hasSpread(object: ts.ObjectLiteralExpression): boolean {
  return object.properties.some((property) => ts.isSpreadAssignment(property));
}

/** A property's name when it is written out: an identifier, a string or a number. */
function literalName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

type Found = { readonly kind: 'property'; readonly property: ts.PropertyAssignment } | { readonly kind: 'not-literal' };

/**
 * The last property of an object with this name (the one JavaScript keeps). A shorthand (`{ lint }`), a method, an
 * accessor or a computed name that could be it make the object `not-literal`.
 */
function propertyNamed(object: ts.ObjectLiteralExpression, name: string, source: ts.SourceFile): Found | undefined {
  let found: Found | undefined;
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property)) {
      const written = literalName(property.name);
      if (written === undefined) {
        found = { kind: 'not-literal' }; // A computed name could be this one.
      } else if (written === name) {
        found = { kind: 'property', property };
      }
    } else if (ts.isSpreadAssignment(property)) {
      found = { kind: 'not-literal' };
    } else if (property.name !== undefined && literalName(property.name) === name) {
      found = { kind: 'not-literal' };
    } else if (property.name === undefined || literalName(property.name) === undefined) {
      found = { kind: 'not-literal' };
    }
  }
  assert(source.text.length >= object.getEnd(), 'propertyNamed: the object is inside its file');
  return found;
}

function isRecord(value: Data): value is DataRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A plain value written out, or not-literal. A rule's options cross to the panel over IPC, so they nest no deeper than
 * IPC carries (LIMITS.ipcDepthMax, the outside world's bound); a deeper value reads as code: shown, never rewritten.
 */
function literalValue(node: ts.Expression, source: ts.SourceFile, depth: number): Result<Data, 'not-literal'> {
  if (depth > LIMITS.ipcDepthMax) {
    return err('not-literal');
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return ok(node.text);
  }
  if (ts.isNumericLiteral(node)) {
    return ok(Number(node.text));
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return ok(-Number(node.operand.text));
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return ok(true);
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return ok(false);
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    // eslint-disable-next-line stacki/no-null -- a config's JSON null is a value the tool reads
    return ok(null);
  }
  if (ts.isArrayLiteralExpression(node)) {
    const items: Data[] = [];
    for (const element of node.elements) {
      if (ts.isSpreadElement(element) || ts.isOmittedExpression(element)) {
        return err('not-literal');
      }
      const item = literalValue(element, source, depth + 1);
      if (!item.ok) {
        return item;
      }
      items.push(item.value);
    }
    return ok(items);
  }
  if (ts.isObjectLiteralExpression(node)) {
    const entries: Record<string, Data> = {};
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property)) {
        return err('not-literal');
      }
      const name = literalName(property.name);
      if (name === undefined) {
        return err('not-literal');
      }
      const value = literalValue(property.initializer, source, depth + 1);
      if (!value.ok) {
        return value;
      }
      entries[name] = value.value;
    }
    return ok(entries);
  }
  return err('not-literal');
}

// ----- editing -----

interface Style {
  /** The quote a string is written with: `"` in JSON, else the file's own (its first string's). */
  readonly quote: '"' | "'";
  /** JSON names every key in quotes; code only those that are not identifiers. */
  readonly quoteKeys: 'always' | 'as-needed';
  /** One level of indentation, from the file. */
  readonly unit: string;
}

function styleOf(root: Root, kind: OxlintLiteralKind): Style {
  const unit = indentUnit(root.source.text);
  if (kind === 'jsonc') {
    return { quote: '"', quoteKeys: 'always', unit };
  }
  // The file's first string decides, an import's included: a config with no string of its own still matches its file.
  const firstString = findFirst(root.source, (node) => ts.isStringLiteral(node));
  const quote = firstString !== undefined && root.source.text.charAt(firstString.getStart(root.source)) === '"' ? '"' : "'";
  return { quote, quoteKeys: 'as-needed', unit };
}

/** The smallest indentation any line has: the file's unit (two spaces when no line is indented). */
function indentUnit(text: string): string {
  let unit: string | undefined;
  for (const line of text.split('\n')) {
    const indent = /^[ \t]+(?=\S)/.exec(line)?.[0];
    if (indent !== undefined && (unit === undefined || indent.length < unit.length)) {
      unit = indent;
    }
  }
  return unit ?? '  ';
}

function findFirst(node: ts.Node, test: (node: ts.Node) => boolean): ts.Node | undefined {
  // Iterative depth-first walk; the stack never holds more nodes than the tree has.
  const stack: ts.Node[] = [node];
  for (let visited = 0; stack.length > 0; visited += 1) {
    const next = stack.pop();
    assert(next !== undefined, 'findFirst: a non-empty stack has a top');
    if (test(next)) {
      return next;
    }
    const children = next.getChildren();
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) {
        stack.push(child);
      }
    }
    assert(visited <= node.getFullWidth() * 4 + 16, 'findFirst: the walk visits each node once');
  }
  return undefined;
}

function editOnce(
  text: string,
  kind: OxlintLiteralKind,
  fileName: string,
  path: readonly string[],
  value: Data | undefined,
): Result<string, OxlintLiteralRefusal> {
  assert(path.length > 0, 'editOnce: an edit names a key');
  const root = rootObject(text, kind, fileName);
  if (root === undefined) {
    return err({ code: 'not-literal', detail: fileName });
  }
  const style = styleOf(root, kind);
  let object = root.object;
  for (const [index, key] of path.entries()) {
    if (hasSpread(object)) {
      return err({ code: 'not-literal', detail: fileName });
    }
    const found = propertyNamed(object, key, root.source);
    const last = index === path.length - 1;
    if (found === undefined) {
      if (value === undefined) {
        return ok(text); // Nothing to remove.
      }
      return ok(insertProperty(root.source, object, path.slice(index), value, style));
    }
    if (found.kind === 'not-literal') {
      return err({ code: 'not-literal', detail: fileName });
    }
    if (last) {
      if (value === undefined) {
        return ok(removeProperty(root.source, object, found.property));
      }
      const initializer = found.property.initializer;
      const start = initializer.getStart(root.source);
      return ok(`${text.slice(0, start)}${valueText(value, style, 0)}${text.slice(initializer.getEnd())}`);
    }
    const inner = found.property.initializer;
    if (!ts.isObjectLiteralExpression(inner)) {
      return err({ code: 'not-literal', detail: fileName });
    }
    object = inner;
  }
  assert(false, 'editOnce: the last key returns');
}

function indentOfLine(text: string, position: number): string {
  const lineStart = text.lastIndexOf('\n', position - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
}

/** The index of the next character that is not white space or inside a comment, from `from`. */
function nextSignificant(text: string, from: number): number {
  let at = from;
  // Each pass moves forward by at least one character, so the walk ends within the text.
  while (at < text.length) {
    const char = text.charAt(at);
    if (/\s/.test(char)) {
      at += 1;
    } else if (text.startsWith('//', at)) {
      const end = text.indexOf('\n', at);
      at = end < 0 ? text.length : end + 1;
    } else if (text.startsWith('/*', at)) {
      const end = text.indexOf('*/', at + 2);
      at = end < 0 ? text.length : end + 2;
    } else {
      return at;
    }
  }
  return at;
}

// Whether a line's rest holds only whitespace and comments complete on it: block comments, then at most one line
// comment. A scan, not a regular expression: the pattern it replaced could split a run like `/**//**/` into comments in
// exponentially many ways, so a line of them followed by code froze the main process (CodeQL js/redos).
// Each pass moves past at least one character, so the walk ends within the line.
function isOnlyComments(line: string): boolean {
  let at = 0;
  while (at < line.length) {
    const char = line.charAt(at);
    if (/\s/.test(char)) {
      at += 1;
    } else if (line.startsWith('//', at)) {
      return true;
    } else if (line.startsWith('/*', at)) {
      const end = line.indexOf('*/', at + 2);
      if (end < 0) {
        return false; // The comment runs on past this line, so it is not this property's alone.
      }
      at = end + 2;
    } else {
      return false;
    }
  }
  return true;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function keyText(key: string, style: Style): string {
  if (style.quoteKeys === 'as-needed' && IDENTIFIER.test(key)) {
    return key;
  }
  return stringText(key, style);
}

function stringText(value: string, style: Style): string {
  const json = JSON.stringify(value);
  if (style.quote === '"') {
    return json;
  }
  // JSON's escapes, with the single quote escaped instead of the double one.
  return `'${json.slice(1, -1).replace(/\\"/g, '"').replace(/'/g, "\\'")}'`;
}

/** A value as the file would write it: on one line (a rule's entry is short), in the file's quotes. */
function valueText(value: Data, style: Style, depth: number): string {
  // The value came over IPC, which carries no deeper than this (lintAuditsRequests.ts parses it).
  assert(depth <= LIMITS.ipcDepthMax, 'valueText: a value nests no deeper than IPC carries');
  if (value === undefined || value === null) {
    return 'null';
  }
  if (typeof value === 'string') {
    return stringText(value, style);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => valueText(item, style, depth + 1)).join(', ')}]`;
  }
  const entries = Object.entries(value);
  if (entries.length === 0) {
    return '{}';
  }
  return `{ ${entries.map(([key, item]) => `${keyText(key, style)}: ${valueText(item, style, depth + 1)}`).join(', ')} }`;
}

/**
 * A new property for `path` (objects on the way written out, one per line), at `indent`. Built from the innermost key
 * out, one pass per key of the path (a rule's path is two or three keys).
 */
function propertyText(path: readonly string[], value: Data, style: Style, indent: string, options: { readonly trailing: boolean }): string {
  const comma = options.trailing ? ',' : '';
  const indents = path.map((_, index) => `${indent}${style.unit.repeat(index)}`);
  const lastIndex = path.length - 1;
  const lastKey = path[lastIndex];
  const lastIndent = indents[lastIndex];
  assert(lastKey !== undefined, 'propertyText: a property has a key');
  assert(lastIndent !== undefined, 'propertyText: each key has an indent');
  let written = `${lastIndent}${keyText(lastKey, style)}: ${valueText(value, style, 0)}`;
  for (let index = lastIndex - 1; index >= 0; index -= 1) {
    const key = path[index];
    const own = indents[index];
    assert(key !== undefined, 'propertyText: a key on the path');
    assert(own !== undefined, 'propertyText: an indent on the path');
    written = `${own}${keyText(key, style)}: {\n${written}${comma}\n${own}}`;
  }
  return written;
}

function insertProperty(source: ts.SourceFile, object: ts.ObjectLiteralExpression, path: readonly string[], value: Data, style: Style): string {
  const text = source.text;
  const close = object.getEnd() - 1;
  assert(text.charAt(close) === '}', 'insertProperty: an object literal ends with its brace');
  const last = object.properties[object.properties.length - 1];
  const closeLineStart = text.lastIndexOf('\n', close - 1) + 1;
  const closeOnOwnLine = text.slice(closeLineStart, close).trim().length === 0;
  const objectIndent = indentOfLine(text, object.getStart(source));
  if (last === undefined) {
    // `{}`: written out on lines of its own when the object around it spans lines, else inline.
    const multiline = text.slice(object.getStart(source), close).includes('\n') || text.slice(0, object.getStart(source)).includes('\n');
    if (multiline) {
      const ownIndent = `${objectIndent}${style.unit}`;
      const trailing = style.quote === "'"; // Code keeps Prettier's trailing commas; JSON has none by default.
      const body = propertyText(path, value, style, ownIndent, { trailing });
      return `${text.slice(0, object.getStart(source))}{\n${body}${trailing ? ',' : ''}\n${objectIndent}}${text.slice(object.getEnd())}`;
    }
    const inline = propertyText(path, value, style, '', { trailing: false }).replace(/\n\s*/g, ' ');
    return `${text.slice(0, object.getStart(source))}{ ${inline} }${text.slice(object.getEnd())}`;
  }
  const commaAt = nextSignificant(text, last.getEnd());
  const trailing = text.charAt(commaAt) === ',';
  if (!closeOnOwnLine) {
    const inline = propertyText(path, value, style, '', { trailing: false }).replace(/\n\s*/g, ' ');
    return `${text.slice(0, last.getEnd())}, ${inline}${text.slice(last.getEnd())}`;
  }
  const indent = indentOfLine(text, last.getStart(source));
  const added = `${propertyText(path, value, style, indent, { trailing })}${trailing ? ',' : ''}\n`;
  // Before the closing brace's line, so a comment after the last property stays with it.
  const withComma = trailing ? text : `${text.slice(0, last.getEnd())},${text.slice(last.getEnd())}`;
  const shift = trailing ? 0 : 1;
  const at = closeLineStart + shift;
  return `${withComma.slice(0, at)}${added}${withComma.slice(at)}`;
}

function removeProperty(source: ts.SourceFile, object: ts.ObjectLiteralExpression, property: ts.PropertyAssignment): string {
  const text = source.text;
  const properties = object.properties;
  const index = properties.indexOf(property);
  assert(index >= 0, 'removeProperty: the property is in its object');
  const start = property.getStart(source);
  const commaAt = nextSignificant(text, property.getEnd());
  const hasComma = text.charAt(commaAt) === ',';
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const ownLine = text.slice(lineStart, start).trim().length === 0;
  const isLast = index === properties.length - 1;
  if (ownLine) {
    // The property's whole line(s), with its comma and any comment after it on the last line.
    const afterComma = hasComma ? commaAt + 1 : property.getEnd();
    const lineEnd = text.indexOf('\n', afterComma);
    const restOfLine = lineEnd < 0 ? text.slice(afterComma) : text.slice(afterComma, lineEnd);
    // Only comments (complete on this line) after it: they were about this property and go with it.
    const onlyComments = isOnlyComments(restOfLine);
    const end = onlyComments ? (lineEnd < 0 ? text.length : lineEnd + 1) : afterComma;
    let result = `${text.slice(0, lineStart)}${text.slice(end)}`;
    const previous = properties[index - 1];
    if (isLast && !hasComma && previous !== undefined) {
      // The one before becomes last: it keeps the list's no-trailing-comma style.
      const previousComma = nextSignificant(text, previous.getEnd());
      if (text.charAt(previousComma) === ',' && previousComma < lineStart) {
        result = `${result.slice(0, previousComma)}${result.slice(previousComma + 1)}`;
      }
    }
    return result;
  }
  if (hasComma) {
    const next = nextSignificant(text, commaAt + 1);
    return `${text.slice(0, start)}${text.slice(isLast ? commaAt + 1 : next)}`;
  }
  const previous = properties[index - 1];
  if (previous === undefined) {
    return `${text.slice(0, start)}${text.slice(property.getEnd())}`;
  }
  return `${text.slice(0, previous.getEnd())}${text.slice(property.getEnd())}`;
}
