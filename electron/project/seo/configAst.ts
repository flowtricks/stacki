// astro.config read as a syntax tree, never run: it is the project's own code, and reading it must not execute
// anything. Only what is written plainly is a value; anything built by code is reported as code, which the
// editors show read-only and leave exactly as it is.
//
// The parser is TypeScript's (already a runtime dependency), so comments, strings and regular expressions are
// read as the language reads them, and every node has the positions a surgical edit needs.
import ts from 'typescript';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';

export interface ConfigImport {
  /** The name the file uses. */
  readonly local: string;
  readonly module: string;
}

export interface ConfigTree {
  readonly source: ts.SourceFile;
  /** The exported config object; undefined when the config is built some other way. */
  readonly options: ts.ObjectLiteralExpression | undefined;
  readonly imports: readonly ConfigImport[];
}

export function syntaxErrorsIn(text: string, fileName: string): boolean {
  const compiled = ts.transpileModule(text, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext, allowJs: true },
    fileName,
  });
  return (compiled.diagnostics ?? []).length > 0;
}

function sourceFileOf(text: string): ts.SourceFile {
  return ts.createSourceFile('astro.config.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function importsOf(source: ts.SourceFile): readonly ConfigImport[] {
  const found: ConfigImport[] = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const module = statement.moduleSpecifier.text;
    const clause = statement.importClause;
    if (clause?.name !== undefined) {
      found.push({ local: clause.name.text, module });
    }
    const bindings = clause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        found.push({ local: element.name.text, module });
      }
    } else if (bindings !== undefined) {
      found.push({ local: bindings.name.text, module });
    }
  }
  return found;
}

function declaredValue(source: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) {
      const declaration = statement.declarationList.declarations.find((each) => ts.isIdentifier(each.name) && each.name.text === name);
      if (declaration !== undefined) {
        return declaration.initializer;
      }
    }
  }
  return undefined;
}

// `{…}`, `defineConfig({…})`, `config`, with `satisfies` or `as` around it. Functions are code.
function objectOf(source: ts.SourceFile, expression: ts.Expression | undefined, depth: number): ts.ObjectLiteralExpression | undefined {
  if (expression === undefined || depth >= SEO_LIMITS.configDepthMax) {
    return undefined;
  }
  if (ts.isObjectLiteralExpression(expression)) {
    return expression;
  }
  if (ts.isSatisfiesExpression(expression) || ts.isAsExpression(expression) || ts.isParenthesizedExpression(expression)) {
    return objectOf(source, expression.expression, depth + 1);
  }
  if (ts.isCallExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === 'defineConfig') {
    return objectOf(source, expression.arguments[0], depth + 1);
  }
  return ts.isIdentifier(expression) ? objectOf(source, declaredValue(source, expression.text), depth + 1) : undefined;
}

function exportedExpression(source: ts.SourceFile): ts.Expression | undefined {
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement)) {
      return statement.expression;
    }
    if (ts.isExpressionStatement(statement) && ts.isBinaryExpression(statement.expression) && statement.expression.left.getText(source) === 'module.exports') {
      return statement.expression.right;
    }
  }
  return undefined;
}

/** Undefined when the text is too large or does not parse. */
export function readConfigTree(text: string): ConfigTree | undefined {
  if (text.length > SEO_LIMITS.fileCharsMax || syntaxErrorsIn(text, 'astro.config.ts')) {
    return undefined;
  }
  const source = sourceFileOf(text);
  return { source, options: objectOf(source, exportedExpression(source), 0), imports: importsOf(source) };
}

export function propertyName(property: ts.ObjectLiteralElementLike): string | undefined {
  const name = property.name;
  return name !== undefined && (ts.isIdentifier(name) || ts.isStringLiteral(name)) ? name.text : undefined;
}

/** The last property written as `key`, whatever its form. */
export function propertyOf(object: ts.ObjectLiteralExpression, key: string): ts.ObjectLiteralElementLike | undefined {
  return [...object.properties].reverse().find((property) => propertyName(property) === key);
}

export function hasSpread(object: ts.ObjectLiteralExpression): boolean {
  return object.properties.some(ts.isSpreadAssignment);
}

export type Literal = string | number | boolean | readonly Literal[] | { readonly [key: string]: Literal };

/** The value of an expression written entirely as data; undefined when any part of it is code. */
export function literalOf(expression: ts.Expression, depth = 0): { readonly value: Literal } | undefined {
  if (depth >= SEO_LIMITS.configDepthMax) {
    return undefined;
  }
  if (ts.isStringLiteralLike(expression)) {
    return { value: expression.text };
  }
  if (ts.isNumericLiteral(expression)) {
    return { value: Number(expression.text) };
  }
  if (expression.kind === ts.SyntaxKind.TrueKeyword || expression.kind === ts.SyntaxKind.FalseKeyword) {
    return { value: expression.kind === ts.SyntaxKind.TrueKeyword };
  }
  if (ts.isArrayLiteralExpression(expression)) {
    const items = expression.elements.map((element) => literalOf(element, depth + 1));
    return items.every((item) => item !== undefined) ? { value: items.map((item) => item.value) } : undefined;
  }
  if (ts.isObjectLiteralExpression(expression)) {
    const entries: [string, Literal][] = [];
    for (const property of expression.properties) {
      const name = propertyName(property);
      const value = ts.isPropertyAssignment(property) ? literalOf(property.initializer, depth + 1) : undefined;
      if (name === undefined || value === undefined) {
        return undefined;
      }
      entries.push([name, value.value]);
    }
    return { value: Object.fromEntries(entries) };
  }
  if (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression)) {
    return literalOf(expression.expression, depth + 1);
  }
  return undefined;
}

export type Setting = { readonly kind: 'unset' } | { readonly kind: 'code' } | { readonly kind: 'value'; readonly value: Literal };

/** What the object says for `key`: plain data, code, or nothing. A spread may set anything it does not write. */
export function settingOf(object: ts.ObjectLiteralExpression | undefined, key: string): Setting {
  if (object === undefined) {
    return { kind: 'code' };
  }
  const property = propertyOf(object, key);
  if (property === undefined) {
    return hasSpread(object) ? { kind: 'code' } : { kind: 'unset' };
  }
  const value = ts.isPropertyAssignment(property) ? literalOf(property.initializer) : undefined;
  return value === undefined ? { kind: 'code' } : { kind: 'value', value: value.value };
}

export function stringSetting(object: ts.ObjectLiteralExpression | undefined, key: string): string | undefined {
  const setting = settingOf(object, key);
  return setting.kind === 'value' && typeof setting.value === 'string' ? setting.value : undefined;
}

export interface IntegrationCall {
  readonly module: string;
  readonly call: ts.CallExpression;
  /** Written as a plain item of the `integrations` array; false when behind a condition or other code. */
  readonly direct: boolean;
}

/** Every call of an imported function inside `integrations`. */
export function integrationCalls(tree: ConfigTree): readonly IntegrationCall[] {
  const property = tree.options === undefined ? undefined : propertyOf(tree.options, 'integrations');
  if (property === undefined || !ts.isPropertyAssignment(property)) {
    return [];
  }
  const modules = new Map(tree.imports.map((each) => [each.local, each.module]));
  const array = property.initializer;
  const found: IntegrationCall[] = [];
  const pending: ts.Node[] = [array];
  for (let index = 0; index < pending.length && index < 20_000; index += 1) {
    const node = pending[index];
    if (node === undefined) {
      break;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const module = modules.get(node.expression.text);
      if (module !== undefined) {
        found.push({ module, call: node, direct: node.parent === array });
        // A call's arguments are that integration's options, not more integrations.
        continue;
      }
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return found;
}
