// Follows a setting written as code to where its value is written, statically: names to their `const`
// declarations, imports into the files they name (relative paths, .ts/.mjs/.js/.json, `with { type: 'json' }`),
// re-exports, keys of objects and items of lists written as data, and `process.env.NAME` / `import.meta.env.NAME`
// to the .env files. Nothing is run, evaluated or required: every step is a node TypeScript's parser read from
// text. Anything that needs running (a call, an operator, a template with parts, a `let`, a destructured name)
// stops the trace with the reason, after the hops that led there, so the person still lands on the line.
//
// Bounds: `hopsMax` names followed and `filesReadMax` files read per trace, each file at most `sourceCharsMax`
// characters; a name met twice is a cycle. All three end the trace with a reason rather than an exception.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import type { Digest } from '../../../shared/core/brand';
import type { TraceHop, TraceReason, TraceValue } from '../../../shared/properties/settingTrace/settingTraceContract';
import { SETTING_TRACE_LIMITS } from '../../../shared/properties/settingTrace/settingTraceLimits';
import { literalOf } from '../astroConfig/configAst';
import { innermost } from '../astroConfig/configPaths';
import { traceEnv } from './traceEnv';
import { loadModule, spanOf, type TraceFiles, type TraceModule } from './traceModules';

/** Where following has got to: an expression in a module, a whole module (`import * as site`), or a stop. */
type Reached =
  | { readonly kind: 'expression'; readonly module: TraceModule; readonly expression: ts.Expression }
  | { readonly kind: 'namespace'; readonly module: TraceModule }
  | { readonly kind: 'stop'; readonly reason: TraceReason };

const stop = (reason: TraceReason): Reached => ({ kind: 'stop', reason });

/** The steps one trace may take in all: each step either follows a name, picks a key, or unwraps an expression. */
const STEPS_MAX = SETTING_TRACE_LIMITS.hopsMax * 8;

export interface TraceOutcome {
  readonly hops: readonly TraceHop[];
  readonly value: TraceValue;
}

/**
 * Follows `expression` in `module`, then picks `keys` from the value it reaches (the rest of a setting's path,
 * when a step of it is code: `vite: viteConfig` for `vite.build.cssTarget`). `digestOf` names a module's text.
 */
export function traceExpression(
  files: TraceFiles,
  module: TraceModule,
  expression: ts.Expression,
  keys: readonly string[],
  digestOf: (text: string) => Digest,
): TraceOutcome {
  assert(keys.length <= SETTING_TRACE_LIMITS.pathSegmentsMax, 'A trace picks a few keys');
  const tracer = new Tracer(files, module);
  const reached = tracer.follow(module, expression, keys);
  const value = tracer.valueOf(reached, digestOf);
  assert(tracer.hops.length <= SETTING_TRACE_LIMITS.hopsMax + 1, 'A trace keeps its hop bound');
  return { hops: tracer.hops, value };
}

class Tracer {
  readonly hops: TraceHop[] = [];
  private readonly modules = new Map<string, TraceModule>();
  private readonly seen = new Set<string>();
  private steps = 0;
  /** Set by `process.env.NAME`: the variable the value comes from. */
  private env: string | undefined;

  constructor(
    private readonly files: TraceFiles,
    start: TraceModule,
  ) {
    this.modules.set(start.file, start);
  }

  private hop(hop: TraceHop): boolean {
    if (this.hops.length >= SETTING_TRACE_LIMITS.hopsMax) {
      return false;
    }
    this.hops.push({ ...hop, label: hop.label.slice(0, SETTING_TRACE_LIMITS.labelCharsMax) });
    return true;
  }

  private load(from: TraceModule, specifier: string): TraceModule | TraceReason {
    if (this.modules.size >= SETTING_TRACE_LIMITS.filesReadMax) {
      return 'depth';
    }
    const loaded = loadModule(this.files, from.file, specifier);
    if (!loaded.ok) {
      return loaded.error;
    }
    const cached = this.modules.get(loaded.value.file);
    if (cached !== undefined) {
      return cached;
    }
    this.modules.set(loaded.value.file, loaded.value);
    assert(this.modules.size <= SETTING_TRACE_LIMITS.filesReadMax, 'A trace reads a bounded number of files');
    return loaded.value;
  }

  /** Follows names and member accesses until a value that is not a name, picking `keys` from it on the way. */
  follow(start: TraceModule, expression: ts.Expression, keys: readonly string[]): Reached {
    const pending = [...keys];
    let reached: Reached = { kind: 'expression', module: start, expression };
    for (; this.steps < STEPS_MAX; this.steps += 1) {
      if (reached.kind === 'stop') {
        return reached;
      }
      if (reached.kind === 'namespace') {
        const key = pending.shift();
        if (key === undefined) {
          return stop('computed');
        }
        reached = this.exportOf(reached.module, key, 0);
        continue;
      }
      const module: TraceModule = reached.module;
      const current = innermost(reached.expression);
      if (ts.isIdentifier(current)) {
        reached = this.resolveName(module, current.text);
        continue;
      }
      if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current)) {
        const env = envName(current);
        if (env !== undefined) {
          if (pending.length > 0) {
            return stop('computed');
          }
          this.env = env;
          return { kind: 'expression', module, expression: current };
        }
        const key = memberKey(current);
        if (key === undefined) {
          return stop('computed');
        }
        pending.unshift(key);
        assert(pending.length <= STEPS_MAX, 'Member keys are bounded by the steps');
        reached = { kind: 'expression', module, expression: current.expression };
        continue;
      }
      const key = pending[0];
      if (key === undefined) {
        return { kind: 'expression', module, expression: current };
      }
      pending.shift();
      reached = this.pick(module, current, key);
    }
    return stop('depth');
  }

  /** The value of `key` in an object or list written as data. */
  private pick(module: TraceModule, container: ts.Expression, key: string): Reached {
    if (ts.isArrayLiteralExpression(container)) {
      const index = /^(?:0|[1-9][0-9]{0,5})$/.test(key) ? Number(key) : -1;
      const element = index >= 0 && index < container.elements.length ? container.elements[index] : undefined;
      if (element === undefined || container.elements.some((each) => ts.isSpreadElement(each))) {
        return stop(element === undefined ? 'missing-name' : 'computed');
      }
      return this.hop({ kind: 'property', label: `[${key}]`, span: spanOf(module, element) })
        ? { kind: 'expression', module, expression: element }
        : stop('depth');
    }
    if (!ts.isObjectLiteralExpression(container)) {
      return stop(ts.isCallExpression(container) || ts.isNewExpression(container) ? 'call' : 'computed');
    }
    const property = [...container.properties].reverse().find((each) => propertyKey(each) === key);
    const after = property === undefined ? container.properties : container.properties.slice(container.properties.indexOf(property) + 1);
    if (after.some((each) => ts.isSpreadAssignment(each) || (each.name !== undefined && ts.isComputedPropertyName(each.name)))) {
      return stop('computed');
    }
    if (property === undefined) {
      return stop('missing-name');
    }
    if (!this.hop({ kind: 'property', label: key, span: spanOf(module, property) })) {
      return stop('depth');
    }
    if (ts.isPropertyAssignment(property)) {
      return { kind: 'expression', module, expression: property.initializer };
    }
    if (ts.isShorthandPropertyAssignment(property)) {
      return { kind: 'expression', module, expression: property.name };
    }
    return stop('computed');
  }

  /** A name used in `module`: its `const`, its import, or why it cannot be followed. */
  private resolveName(module: TraceModule, name: string): Reached {
    const seen = `${module.file}#${name}`;
    if (this.seen.has(seen)) {
      return stop('cycle');
    }
    this.seen.add(seen);
    for (const statement of module.source.statements) {
      if (ts.isVariableStatement(statement)) {
        const declared = this.variable(module, statement, name);
        if (declared !== undefined) {
          return declared;
        }
      } else if (ts.isImportDeclaration(statement)) {
        const imported = this.imported(module, statement, name);
        if (imported !== undefined) {
          return imported;
        }
      } else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name) {
        return this.hop({ kind: 'name', label: name, span: spanOf(module, statement) }) ? stop('computed') : stop('depth');
      }
    }
    // Not declared at the top: a global (`undefined`), or a name only code can make.
    return stop('computed');
  }

  private variable(module: TraceModule, statement: ts.VariableStatement, name: string): Reached | undefined {
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name)) {
        if (declaration.name.text !== name) {
          continue;
        }
        if (!this.hop({ kind: 'name', label: name, span: spanOf(module, declaration) })) {
          return stop('depth');
        }
        // Only a `const` holds what it was declared with; a `let` or `var` may be set again anywhere.
        const constant = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
        if (!constant || declaration.initializer === undefined) {
          return stop('computed');
        }
        return { kind: 'expression', module, expression: declaration.initializer };
      }
      if (bindsName(declaration.name, name)) {
        // `const { SITE } = loadEnv(…)`: the line is shown, the value is code's.
        return this.hop({ kind: 'name', label: name, span: spanOf(module, declaration) }) ? stop('computed') : stop('depth');
      }
    }
    return undefined;
  }

  private imported(module: TraceModule, statement: ts.ImportDeclaration, name: string): Reached | undefined {
    const clause = statement.importClause;
    if (clause === undefined || !ts.isStringLiteral(statement.moduleSpecifier)) {
      return undefined;
    }
    const bindings = clause.namedBindings;
    let imported: string | 'namespace' | undefined;
    if (clause.name?.text === name) {
      imported = 'default';
    } else if (bindings !== undefined && ts.isNamespaceImport(bindings) && bindings.name.text === name) {
      imported = 'namespace';
    } else if (bindings !== undefined && ts.isNamedImports(bindings)) {
      const element = bindings.elements.find((each) => each.name.text === name);
      imported = element === undefined ? undefined : (element.propertyName?.text ?? name);
    }
    if (imported === undefined) {
      return undefined;
    }
    if (!this.hop({ kind: 'import', label: name, span: spanOf(module, statement) })) {
      return stop('depth');
    }
    if (clause.isTypeOnly) {
      return stop('computed');
    }
    const target = this.load(module, statement.moduleSpecifier.text);
    if (typeof target === 'string') {
      return stop(target);
    }
    return imported === 'namespace' ? { kind: 'namespace', module: target } : this.exportOf(target, imported, 0);
  }

  /** What `module` exports as `name`: its declaration, a re-export followed, or JSON's value or top-level key. */
  private exportOf(module: TraceModule, name: string, depth: number): Reached {
    if (depth > SETTING_TRACE_LIMITS.hopsMax) {
      return stop('depth');
    }
    const seen = `${module.file}#export:${name}`;
    if (this.seen.has(seen)) {
      return stop('cycle');
    }
    this.seen.add(seen);
    if (module.json !== undefined) {
      return name === 'default' ? { kind: 'expression', module, expression: module.json } : this.pick(module, module.json, name);
    }
    const starModules: string[] = [];
    for (const statement of module.source.statements) {
      const found = this.exportedBy(module, statement, name, depth, starModules);
      if (found !== undefined) {
        return found;
      }
    }
    // `export * from './more'` passes on every name but `default`.
    for (const specifier of name === 'default' ? [] : starModules) {
      const target = this.load(module, specifier);
      if (typeof target === 'string') {
        continue;
      }
      const found = this.exportOf(target, name, depth + 1);
      if (found.kind !== 'stop' || found.reason !== 'missing-name') {
        return found;
      }
    }
    return stop('missing-name');
  }

  private exportedBy(module: TraceModule, statement: ts.Statement, name: string, depth: number, starModules: string[]): Reached | undefined {
    if (ts.isVariableStatement(statement) && exported(statement)) {
      return this.variable(module, statement, name);
    }
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && exported(statement)) {
      const isDefault = statement.modifiers?.some((each) => each.kind === ts.SyntaxKind.DefaultKeyword) === true;
      if ((isDefault && name === 'default') || statement.name?.text === name) {
        return this.hop({ kind: 'name', label: name, span: spanOf(module, statement) }) ? stop('call') : stop('depth');
      }
      return undefined;
    }
    if (ts.isExportAssignment(statement) && !statement.isExportEquals && name === 'default') {
      return { kind: 'expression', module, expression: statement.expression };
    }
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) {
      return undefined;
    }
    const specifier = statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
    const clause = statement.exportClause;
    if (clause === undefined) {
      if (specifier !== undefined) {
        starModules.push(specifier);
      }
      return undefined;
    }
    if (!ts.isNamedExports(clause)) {
      return undefined;
    }
    const element = clause.elements.find((each) => each.name.text === name);
    if (element === undefined) {
      return undefined;
    }
    const local = element.propertyName?.text ?? name;
    if (specifier === undefined) {
      return this.resolveName(module, local);
    }
    if (!this.hop({ kind: 'import', label: name, span: spanOf(module, statement) })) {
      return stop('depth');
    }
    const target = this.load(module, specifier);
    return typeof target === 'string' ? stop(target) : this.exportOf(target, local, depth + 1);
  }

  /** What the trace says the value is, once following has stopped. */
  valueOf(reached: Reached, digestOf: (text: string) => Digest): TraceValue {
    if (reached.kind === 'stop') {
      return { kind: 'unresolved', reason: reached.reason };
    }
    if (reached.kind === 'namespace') {
      return { kind: 'unresolved', reason: 'computed' };
    }
    if (this.env !== undefined) {
      const env = traceEnv(this.files, this.env);
      if (env.hop !== undefined) {
        this.hop(env.hop);
      }
      return env.value;
    }
    const { module, expression } = reached;
    const literal = literalToken(expression);
    if (literal !== undefined) {
      const start = expression.getStart(module.source);
      const end = expression.getEnd();
      assert(start < end, 'A literal token has characters');
      const original = module.text.slice(start, end);
      const editable = original.length <= SETTING_TRACE_LIMITS.literalCharsMax && literal.editable;
      return {
        kind: 'literal',
        value: literal.value,
        site: editable ? { file: module.file, revision: digestOf(module.text), start, end, original } : undefined,
      };
    }
    if (ts.isArrayLiteralExpression(expression) || ts.isObjectLiteralExpression(expression)) {
      const data = literalOf(expression);
      if (data === undefined) {
        return { kind: 'unresolved', reason: 'computed' };
      }
      const summary = JSON.stringify(data.value);
      return {
        kind: 'data',
        summary: summary.length > SETTING_TRACE_LIMITS.summaryCharsMax ? `${summary.slice(0, SETTING_TRACE_LIMITS.summaryCharsMax - 1)}…` : summary,
      };
    }
    return {
      kind: 'unresolved',
      reason: ts.isCallExpression(expression) || ts.isNewExpression(expression) || ts.isTaggedTemplateExpression(expression) ? 'call' : 'computed',
    };
  }
}

/** A plain value written as one token, and whether that token may be replaced (a negative number is two tokens). */
export function literalToken(expression: ts.Expression): { readonly value: string | number | boolean; readonly editable: boolean } | undefined {
  if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
    return { value: expression.text, editable: !/[\r\n\u2028\u2029]/.test(expression.text) };
  }
  if (ts.isNumericLiteral(expression)) {
    const value = Number(expression.text);
    return Number.isFinite(value) ? { value, editable: true } : undefined;
  }
  if (expression.kind === ts.SyntaxKind.TrueKeyword || expression.kind === ts.SyntaxKind.FalseKeyword) {
    return { value: expression.kind === ts.SyntaxKind.TrueKeyword, editable: true };
  }
  if (ts.isPrefixUnaryExpression(expression) && expression.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(expression.operand)) {
    const value = -Number(expression.operand.text);
    return Number.isFinite(value) ? { value, editable: false } : undefined;
  }
  return undefined;
}

function exported(statement: ts.Statement): boolean {
  return ts.canHaveModifiers(statement) && (ts.getModifiers(statement)?.some((each) => each.kind === ts.SyntaxKind.ExportKeyword) ?? false);
}

function propertyKey(property: ts.ObjectLiteralElementLike): string | undefined {
  const name = property.name;
  if (name === undefined) {
    return undefined;
  }
  return ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) ? name.text : undefined;
}

/** The key a member access reads, when it is written plainly: `a.b`, `a['b']`, `a[0]`. */
function memberKey(access: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | undefined {
  if (ts.isPropertyAccessExpression(access)) {
    return ts.isIdentifier(access.name) ? access.name.text : undefined;
  }
  const argument = access.argumentExpression;
  return ts.isStringLiteralLike(argument) || ts.isNumericLiteral(argument) ? argument.text : undefined;
}

/** `process.env.NAME`, `import.meta.env.NAME` and their `['NAME']` forms: the variable's name. */
function envName(access: ts.PropertyAccessExpression | ts.ElementAccessExpression): string | undefined {
  const name = memberKey(access);
  if (name === undefined || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    return undefined;
  }
  const holder = innermost(access.expression);
  if (!ts.isPropertyAccessExpression(holder) || holder.name.text !== 'env') {
    return undefined;
  }
  const base = holder.expression;
  if (ts.isIdentifier(base) && base.text === 'process') {
    return name;
  }
  return ts.isMetaProperty(base) && base.keywordToken === ts.SyntaxKind.ImportKeyword && base.name.text === 'meta' ? name : undefined;
}

/** Whether a destructuring pattern binds `name` anywhere inside it. */
function bindsName(pattern: ts.BindingName, name: string): boolean {
  const pending: ts.BindingName[] = [pattern];
  for (let index = 0; index < pending.length && index < SETTING_TRACE_LIMITS.literalCharsMax; index += 1) {
    const current = pending[index];
    if (current === undefined) {
      break;
    }
    if (ts.isIdentifier(current)) {
      if (current.text === name) {
        return true;
      }
      continue;
    }
    for (const element of current.elements) {
      if (ts.isBindingElement(element)) {
        pending.push(element.name);
      }
    }
  }
  return false;
}
