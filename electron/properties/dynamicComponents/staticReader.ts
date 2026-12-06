// Reads what an expression in a project's code evaluates to, without running
// it (staticValue.ts has the values). It follows names to their declarations,
// imports to the files they name (through re-exports, `export *` and
// namespace imports), and object, Map, glob and switch lookups to the entry
// a key picks. A small set of steps, each a case below:
//
//   name       → the binding in scope, or the import it names
//   import     → the module's export: a component file is a component, a JSON
//                file is data (with its origin), a script module is read
//   lookup     → `table[key]`, `table.get(key)`, `table?.[key]`, a glob's entry
//   call       → a function the project declares, read with its arguments
//                bound (a `switch`, an `if`, an object it indexes); a handful
//                of pure built-ins (`Object.entries`, `.filter`, string steps)
//   choice     → `a ?? b`, `a || b`, `cond ? a : b`, `cond && a`
//
// Anything else is unknown. Every recursion is bounded by the code it reads:
// a binding being read when it is asked for again is a cycle (lazy() in
// staticValue.ts), a function already on the call stack is recursion, and a
// module already being followed through `export *` is a re-export cycle.
// The depth check below is the stack's own limit, never a cap on the page.

import ts from 'typescript';
import * as path from 'path';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Data } from '../../../shared/core/boundary';
import type { DataOrigin } from '../../../shared/page/dynamicComponents';
import type { ModuleHost } from './moduleHost';
import {
  UNDEFINED,
  childScope,
  dataValue,
  isNullish,
  lazy,
  lookupName,
  mayBeNullish,
  oneOf,
  primitiveKey,
  truthiness,
  unknown,
  valueThunk,
  NO_READER_CONTEXT,
  type CollectionEntryRead,
  type ContentFunction,
  type ReaderContext,
  type Scope,
  type StaticValue,
  type Thunk,
} from './staticValue';
import { syntaxNodes } from '../../parse/astroSyntax';

/** A lookup the reader made: the key, when known, and whether the table it looked in could be read. */
export interface LookupTrace {
  readonly key: string | undefined;
  readonly tableRead: boolean;
}

// Files whose default export is a component the page renders as a tag.
const COMPONENT_EXTENSIONS: ReadonlySet<string> = new Set(['.astro', '.svelte', '.vue', '.md', '.mdx', '.marko']);
// Script modules whose capitalised exports are components (a React or Preact island).
const JSX_EXTENSIONS: ReadonlySet<string> = new Set(['.tsx', '.jsx']);
const SCRIPT_EXTENSIONS: ReadonlySet<string> = new Set(['.ts', '.js', '.mjs', '.mts', '.cjs', '.cts', '.tsx', '.jsx']);
// Methods that change an array or object in place: a binding they are called on is not the literal it was declared as.
const MUTATORS: ReadonlySet<string> = new Set(['push', 'unshift', 'splice', 'pop', 'shift', 'sort', 'reverse', 'fill', 'copyWithin', 'set', 'delete', 'clear']);

interface ModuleRecord {
  readonly scope: Scope;
  readonly exports: Map<string, Thunk>;
  /** `export * from` targets, read for a name no own export has. */
  readonly starFrom: readonly string[];
}

export class StaticReader {
  private readonly modules = new Map<string, ModuleRecord | undefined>();
  private readonly calls: ts.Node[] = [];
  private readonly following = new Set<string>();
  /** The lookups made since the last `takeLookups`, in order. */
  private lookups: LookupTrace[] = [];

  constructor(
    private readonly host: ModuleHost,
    private readonly context: ReaderContext = NO_READER_CONTEXT,
  ) {}

  /** The lookups made since the last call, oldest first; the trace starts over. */
  takeLookups(): readonly LookupTrace[] {
    const taken = this.lookups;
    this.lookups = [];
    return taken;
  }

  /** The scope of a script's top level: its imports, declarations and functions, read on demand. */
  topScope(file: string, code: string): Scope {
    const source = parseScript(file, code);
    const scope: Scope = { names: new Map(), parent: undefined, file };
    if (source !== undefined) {
      this.bindStatements(source.statements, scope, mutatedNames(source));
    }
    return scope;
  }

  /** Binds each declaration in `statements` into `scope`; names in `mutated` read as unknown. */
  bindStatements(statements: readonly ts.Statement[], scope: Scope, mutated: ReadonlySet<string>): void {
    for (const [place, statement] of statements.entries()) {
      if (ts.isImportDeclaration(statement)) {
        this.bindImport(statement, scope);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          const initializer = declaration.initializer;
          // A list the code builds after declaring it (`const sections = []; for (…) sections.push(…)`): read by following the building.
          if (
            ts.isIdentifier(declaration.name) &&
            mutated.has(declaration.name.text) &&
            initializer !== undefined &&
            ts.isArrayLiteralExpression(initializer)
          ) {
            const name = declaration.name.text;
            const after = statements.slice(place + 1);
            scope.names.set(
              name,
              lazy(() => this.builtList(name, initializer, after, scope)),
            );
            continue;
          }
          const value: Thunk = initializer === undefined ? valueThunk(UNDEFINED) : lazy(() => this.evaluate(initializer, scope, 0));
          this.bindPattern(declaration.name, value, scope, mutated);
        }
      } else if (ts.isFunctionDeclaration(statement)) {
        const body = statement.body;
        if (statement.name !== undefined && body !== undefined) {
          scope.names.set(statement.name.text, valueThunk({ kind: 'function', node: statement, body, scope }));
        }
      } else if (ts.isClassDeclaration(statement)) {
        if (statement.name !== undefined) {
          scope.names.set(statement.name.text, valueThunk(unknown('unsupported')));
        }
      } else if (ts.isEnumDeclaration(statement)) {
        scope.names.set(statement.name.text, valueThunk(unknown('unsupported')));
      }
    }
  }

  /** Binds a declaration's name, or each name a destructuring pattern takes from `value`. */
  bindPattern(name: ts.BindingName, value: Thunk, scope: Scope, mutated: ReadonlySet<string>): void {
    const pending: { readonly name: ts.BindingName; readonly value: Thunk }[] = [{ name, value }];
    // Each pattern queues only the patterns nested in it: the loop ends with the pattern's own size.
    for (let index = 0; index < pending.length; index += 1) {
      const item = pending[index];
      assert(item !== undefined, 'bindPattern: a queued pattern exists');
      const target = item.name;
      const source = item.value;
      if (ts.isIdentifier(target)) {
        scope.names.set(target.text, mutated.has(target.text) ? valueThunk(unknown('mutated')) : source);
      } else if (ts.isObjectBindingPattern(target)) {
        const taken: string[] = [];
        for (const element of target.elements) {
          if (element.dotDotDotToken !== undefined) {
            const omit = [...taken];
            pending.push({ name: element.name, value: lazy(() => restOf(source(), omit)) });
            continue;
          }
          const key = bindingKey(element);
          if (key === undefined) {
            pending.push({ name: element.name, value: valueThunk(unknown('unsupported')) });
            continue;
          }
          taken.push(key);
          const fallback = element.initializer;
          pending.push({
            name: element.name,
            value: lazy(() => {
              const found = this.member(source(), key, 0);
              return fallback !== undefined && isNullish(found) ? this.evaluate(fallback, scope, 0) : found;
            }),
          });
        }
      } else {
        for (const [place, element] of target.elements.entries()) {
          if (ts.isOmittedExpression(element)) {
            continue;
          }
          if (element.dotDotDotToken !== undefined) {
            pending.push({ name: element.name, value: lazy(() => sliceOf(source(), place)) });
            continue;
          }
          pending.push({ name: element.name, value: lazy(() => this.member(source(), String(place), 0)) });
        }
      }
    }
  }

  /** What `expression` evaluates to in `scope`. */
  evaluate(expression: ts.Expression, scope: Scope, depth: number): StaticValue {
    if (depth > LIMITS.treeDepthMax) {
      return unknown('depth');
    }
    const next = depth + 1;
    if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression)) {
      return this.evaluate(expression.expression, scope, next);
    }
    if (ts.isNonNullExpression(expression) || ts.isTypeAssertionExpression(expression) || ts.isAwaitExpression(expression)) {
      return this.evaluate(expression.expression, scope, next);
    }
    if (ts.isIdentifier(expression)) {
      return this.identifier(expression.text, scope);
    }
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return dataValue(expression.text, undefined);
    }
    if (ts.isNumericLiteral(expression)) {
      return dataValue(Number(expression.text), undefined);
    }
    if (expression.kind === ts.SyntaxKind.TrueKeyword) {
      return dataValue(true, undefined);
    }
    if (expression.kind === ts.SyntaxKind.FalseKeyword) {
      return dataValue(false, undefined);
    }
    if (expression.kind === ts.SyntaxKind.NullKeyword) {
      // eslint-disable-next-line stacki/no-null -- JavaScript's null in the code read, kept as the data it is.
      return dataValue(null, undefined);
    }
    if (ts.isTemplateExpression(expression)) {
      return this.template(expression, scope, next);
    }
    if (ts.isObjectLiteralExpression(expression)) {
      return this.objectLiteral(expression, scope, next);
    }
    if (ts.isArrayLiteralExpression(expression)) {
      return this.arrayLiteral(expression, scope, next);
    }
    if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
      return { kind: 'function', node: expression, body: expression.body, scope };
    }
    if (ts.isPropertyAccessExpression(expression)) {
      return this.propertyAccess(expression, scope, next);
    }
    if (ts.isElementAccessExpression(expression)) {
      const table = this.evaluate(expression.expression, scope, next);
      const key = this.evaluate(expression.argumentExpression, scope, next);
      return this.lookup(table, key, next);
    }
    if (ts.isConditionalExpression(expression)) {
      const test = truthiness(this.evaluate(expression.condition, scope, next));
      if (test === true) {
        return this.evaluate(expression.whenTrue, scope, next);
      }
      if (test === false) {
        return this.evaluate(expression.whenFalse, scope, next);
      }
      return oneOf([this.evaluate(expression.whenTrue, scope, next), this.evaluate(expression.whenFalse, scope, next)]);
    }
    if (ts.isBinaryExpression(expression)) {
      return this.binary(expression, scope, next);
    }
    if (ts.isPrefixUnaryExpression(expression)) {
      return this.prefix(expression, scope, next);
    }
    if (ts.isCallExpression(expression)) {
      return this.call(expression, scope, next);
    }
    if (ts.isNewExpression(expression)) {
      return this.construct(expression, scope, next);
    }
    if (ts.isMetaProperty(expression)) {
      return unknown('unsupported');
    }
    return unknown('unsupported');
  }

  /** `table[key]`, recording the lookup for the tag's hint. */
  lookup(table: StaticValue, key: StaticValue, depth: number): StaticValue {
    const known = primitiveKey(key);
    this.lookups.push({ key: known, tableRead: table.kind !== 'unknown' });
    if (known !== undefined) {
      return this.member(table, known, depth);
    }
    return this.everyMember(table, depth);
  }

  /** The member `key` of `value`: a field, an item, a module's export. */
  member(value: StaticValue, key: string, depth: number): StaticValue {
    if (depth > LIMITS.treeDepthMax) {
      return unknown('depth');
    }
    switch (value.kind) {
      case 'data':
        return dataMember(value.value, value.origin, key);
      case 'record': {
        const field = value.fields.get(key);
        if (field !== undefined) {
          return field();
        }
        return value.open ? unknown('unsupported') : UNDEFINED;
      }
      case 'list': {
        if (key === 'length') {
          return dataValue(value.items.length, undefined);
        }
        const index = Number(key);
        if (Number.isSafeInteger(index) && index >= 0) {
          return value.items[index]?.() ?? UNDEFINED;
        }
        return UNDEFINED;
      }
      case 'map':
        return key === 'size' ? dataValue(value.entries.size, undefined) : UNDEFINED;
      case 'module':
        return this.exportOf(value.file, key, depth + 1);
      case 'oneOf':
        return oneOf(value.options.map((option) => this.member(option, key, depth + 1)));
      case 'component':
      case 'function':
      case 'builtin':
      case 'unknown':
        return unknown('unsupported');
      default: {
        const exhaustive: never = value;
        return exhaustive;
      }
    }
  }

  /** What `table[key]` can be when the key is not known: any of its entries. */
  private everyMember(table: StaticValue, depth: number): StaticValue {
    switch (table.kind) {
      case 'record':
        return table.open ? unknown('unsupported') : oneOf([...table.fields.values()].map((field) => field()));
      case 'map':
        return oneOf([...table.entries.values()].map((entry) => entry()));
      case 'list':
        return oneOf(table.items.map((item) => item()));
      case 'module':
        return this.everyExport(table.file, depth + 1);
      case 'data': {
        const raw = table.value;
        if (typeof raw === 'object' && raw !== null) {
          return oneOf(Object.keys(raw).map((key) => dataMember(raw, table.origin, key)));
        }
        return unknown('unsupported');
      }
      case 'oneOf':
      case 'component':
      case 'function':
      case 'builtin':
      case 'unknown':
        return unknown('unsupported');
      default: {
        const exhaustive: never = table;
        return exhaustive;
      }
    }
  }

  private identifier(name: string, scope: Scope): StaticValue {
    if (name === 'undefined') {
      return UNDEFINED;
    }
    const binding = lookupName(scope, name);
    if (binding === undefined) {
      return unknown('unbound');
    }
    return binding();
  }

  private template(expression: ts.TemplateExpression, scope: Scope, depth: number): StaticValue {
    let text = expression.head.text;
    for (const span of expression.templateSpans) {
      const value = this.evaluate(span.expression, scope, depth);
      const part = value.kind === 'data' && value.value !== null && typeof value.value !== 'object' ? String(value.value) : undefined;
      if (part === undefined) {
        return unknown('unsupported');
      }
      text += part + span.literal.text;
    }
    return dataValue(text, undefined);
  }

  private objectLiteral(expression: ts.ObjectLiteralExpression, scope: Scope, depth: number): StaticValue {
    const fields = new Map<string, Thunk>();
    let open = false;
    for (const property of expression.properties) {
      if (ts.isPropertyAssignment(property)) {
        const key = this.propertyName(property.name, scope, depth);
        const initializer = property.initializer;
        if (key === undefined) {
          open = true;
        } else {
          fields.set(
            key,
            lazy(() => this.evaluate(initializer, scope, depth)),
          );
        }
      } else if (ts.isShorthandPropertyAssignment(property)) {
        const name = property.name.text;
        fields.set(
          name,
          lazy(() => this.identifier(name, scope)),
        );
      } else if (ts.isSpreadAssignment(property)) {
        const spread = this.evaluate(property.expression, scope, depth);
        const spreadFields = fieldsOf(spread);
        if (spreadFields === undefined) {
          open = true;
        } else {
          for (const [key, value] of spreadFields) {
            fields.set(key, value);
          }
        }
      } else if (ts.isMethodDeclaration(property)) {
        const key = this.propertyName(property.name, scope, depth);
        const body = property.body;
        if (key !== undefined && body !== undefined) {
          fields.set(key, valueThunk({ kind: 'function', node: property, body, scope }));
        }
      } else {
        open = true;
      }
    }
    return { kind: 'record', fields, open };
  }

  private propertyName(name: ts.PropertyName, scope: Scope, depth: number): string | undefined {
    if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name) || ts.isNoSubstitutionTemplateLiteral(name)) {
      return name.text;
    }
    if (ts.isComputedPropertyName(name)) {
      return primitiveKey(this.evaluate(name.expression, scope, depth));
    }
    return undefined;
  }

  private arrayLiteral(expression: ts.ArrayLiteralExpression, scope: Scope, depth: number): StaticValue {
    const items: Thunk[] = [];
    for (const element of expression.elements) {
      if (ts.isSpreadElement(element)) {
        const spread = itemsOf(this.evaluate(element.expression, scope, depth));
        if (spread === undefined) {
          return unknown('unsupported');
        }
        items.push(...spread);
      } else if (ts.isOmittedExpression(element)) {
        items.push(valueThunk(UNDEFINED));
      } else {
        items.push(lazy(() => this.evaluate(element, scope, depth)));
      }
    }
    return { kind: 'list', items };
  }

  private propertyAccess(expression: ts.PropertyAccessExpression, scope: Scope, depth: number): StaticValue {
    const name = expression.name.text;
    // `Astro.props` is what an instance passes: unknown on a page, read from the instance elsewhere.
    if (ts.isIdentifier(expression.expression) && expression.expression.text === 'Astro') {
      const props = this.context.astroProps;
      return name === 'props' && props !== undefined ? dataValue(props, undefined) : unknown('external');
    }
    const target = this.evaluate(expression.expression, scope, depth);
    // `a?.b`: nothing when `a` is nothing.
    if (expression.questionDotToken !== undefined && isNullish(target)) {
      return UNDEFINED;
    }
    return this.member(target, name, depth);
  }

  private binary(expression: ts.BinaryExpression, scope: Scope, depth: number): StaticValue {
    const operator = expression.operatorToken.kind;
    const left = this.evaluate(expression.left, scope, depth);
    const family = binaryFamily(operator);
    switch (family) {
      case 'nullish': {
        if (isNullish(left)) {
          return this.evaluate(expression.right, scope, depth);
        }
        if (mayBeNullish(left)) {
          return oneOf([withoutNullish(left), this.evaluate(expression.right, scope, depth)]);
        }
        return left;
      }
      case 'or': {
        const test = truthiness(left);
        if (test === true) {
          return left;
        }
        if (test === false) {
          return this.evaluate(expression.right, scope, depth);
        }
        return oneOf([withoutNullish(left), this.evaluate(expression.right, scope, depth)]);
      }
      case 'and': {
        const test = truthiness(left);
        if (test === true) {
          return this.evaluate(expression.right, scope, depth);
        }
        if (test === false) {
          return left;
        }
        return oneOf([UNDEFINED, this.evaluate(expression.right, scope, depth)]);
      }
      case 'equal':
      case 'unequal': {
        const right = this.evaluate(expression.right, scope, depth);
        if (left.kind === 'data' && right.kind === 'data' && isPrimitive(left.value) && isPrimitive(right.value)) {
          const equal = left.value === right.value;
          return dataValue(family === 'unequal' ? !equal : equal, undefined);
        }
        return unknown('unsupported');
      }
      case 'plus': {
        const right = this.evaluate(expression.right, scope, depth);
        if (left.kind === 'data' && right.kind === 'data') {
          if (typeof left.value === 'string' || typeof right.value === 'string') {
            if (isPrimitive(left.value) && isPrimitive(right.value)) {
              return dataValue(String(left.value) + String(right.value), undefined);
            }
          }
          if (typeof left.value === 'number' && typeof right.value === 'number') {
            return dataValue(left.value + right.value, undefined);
          }
        }
        return unknown('unsupported');
      }
      case 'other':
        return unknown('unsupported');
      default: {
        const exhaustive: never = family;
        return exhaustive;
      }
    }
  }

  private prefix(expression: ts.PrefixUnaryExpression, scope: Scope, depth: number): StaticValue {
    const operand = this.evaluate(expression.operand, scope, depth);
    if (expression.operator === ts.SyntaxKind.ExclamationToken) {
      const test = truthiness(operand);
      return test === undefined ? unknown('unsupported') : dataValue(!test, undefined);
    }
    if (expression.operator === ts.SyntaxKind.MinusToken && operand.kind === 'data' && typeof operand.value === 'number') {
      return dataValue(-operand.value, undefined);
    }
    return unknown('unsupported');
  }

  private construct(expression: ts.NewExpression, scope: Scope, depth: number): StaticValue {
    if (!ts.isIdentifier(expression.expression) || expression.expression.text !== 'Map') {
      return unknown('unsupported');
    }
    const source = expression.arguments?.[0];
    if (source === undefined) {
      return { kind: 'map', entries: new Map() };
    }
    const pairs = itemsOf(this.evaluate(source, scope, depth));
    return pairs === undefined ? unknown('unsupported') : this.mapFromPairs(pairs, depth);
  }

  private mapFromPairs(pairs: readonly Thunk[], depth: number): StaticValue {
    const entries = new Map<string, Thunk>();
    for (const pair of pairs) {
      const value = pair();
      const key = primitiveKey(this.member(value, '0', depth));
      if (key === undefined) {
        return unknown('unsupported');
      }
      entries.set(
        key,
        lazy(() => this.member(value, '1', depth)),
      );
    }
    return { kind: 'map', entries };
  }

  private call(expression: ts.CallExpression, scope: Scope, depth: number): StaticValue {
    const callee = expression.expression;
    const args = expression.arguments;
    if (ts.isPropertyAccessExpression(callee)) {
      const method = callee.name.text;
      // import.meta.glob(pattern, options): the matching files, keyed by path.
      if (method === 'glob' && ts.isMetaProperty(callee.expression)) {
        return this.glob(args, scope, depth);
      }
      if (ts.isIdentifier(callee.expression) && callee.expression.text === 'Object') {
        return this.objectStatic(method, args, scope, depth);
      }
      const target = this.evaluate(callee.expression, scope, depth);
      if (callee.questionDotToken !== undefined && isNullish(target)) {
        return UNDEFINED;
      }
      if (method === 'get' && target.kind === 'map') {
        const key = args[0] === undefined ? UNDEFINED : this.evaluate(args[0], scope, depth);
        const known = primitiveKey(key);
        this.lookups.push({ key: known, tableRead: true });
        if (known === undefined) {
          return oneOf([...target.entries.values()].map((entry) => entry()));
        }
        return target.entries.get(known)?.() ?? UNDEFINED;
      }
      if (method === 'get' && target.kind === 'unknown') {
        const key = args[0] === undefined ? UNDEFINED : this.evaluate(args[0], scope, depth);
        this.lookups.push({ key: primitiveKey(key), tableRead: false });
        return target;
      }
      const field = this.member(target, method, depth);
      if (field.kind === 'function') {
        return this.apply(field, args, scope, depth);
      }
      return this.builtinMethod(target, method, args, scope, depth);
    }
    const callable = this.evaluate(callee, scope, depth);
    if (callable.kind === 'builtin') {
      return this.contentCall(callable.name, args, scope, depth);
    }
    if (callable.kind === 'function') {
      return this.apply(callable, args, scope, depth);
    }
    // A lazy glob entry (`modules[path]()`) loads the module it names.
    if (callable.kind === 'module') {
      return callable;
    }
    return unknown('call');
  }

  /** A function the project declares, read with its arguments bound to its parameters. */
  apply(callable: Extract<StaticValue, { kind: 'function' }>, args: readonly ts.Expression[] | readonly Thunk[], scope: Scope, depth: number): StaticValue {
    // Recursion is read once: a function already being read answers unknown.
    if (this.calls.includes(callable.node)) {
      return unknown('cycle');
    }
    const inner = childScope(callable.scope);
    for (const [place, parameter] of callable.node.parameters.entries()) {
      const argument = args[place];
      let value: Thunk;
      if (argument === undefined) {
        value = valueThunk(UNDEFINED);
      } else if (typeof argument === 'function') {
        value = argument;
      } else {
        value = lazy(() => this.evaluate(argument, scope, depth));
      }
      const fallback = parameter.initializer;
      const bound: Thunk =
        fallback === undefined
          ? value
          : lazy(() => {
              const given = value();
              return isNullish(given) ? this.evaluate(fallback, callable.scope, depth) : given;
            });
      this.bindPattern(parameter.name, bound, inner, new Set());
    }
    this.calls.push(callable.node);
    try {
      if (ts.isBlock(callable.body)) {
        const outcome = this.runBlock(callable.body.statements, inner, depth + 1);
        return outcome.kind === 'return' ? outcome.value : UNDEFINED;
      }
      return this.evaluate(callable.body, inner, depth + 1);
    } finally {
      const popped = this.calls.pop();
      assert(popped === callable.node, 'apply: calls unwind in order');
    }
  }

  /** Runs a function body's statements far enough to know what it returns. */
  private runBlock(statements: readonly ts.Statement[], scope: Scope, depth: number): BlockOutcome {
    if (depth > LIMITS.treeDepthMax) {
      return { kind: 'return', value: unknown('depth') };
    }
    const block = childScope(scope);
    for (const [place, statement] of statements.entries()) {
      if (ts.isReturnStatement(statement)) {
        return { kind: 'return', value: statement.expression === undefined ? UNDEFINED : this.evaluate(statement.expression, block, depth + 1) };
      }
      if (ts.isVariableStatement(statement) || ts.isFunctionDeclaration(statement)) {
        this.bindStatements([statement], block, new Set());
        continue;
      }
      if (ts.isBlock(statement)) {
        const inner = this.runBlock(statement.statements, block, depth + 1);
        if (inner.kind !== 'continue') {
          return inner;
        }
        continue;
      }
      if (ts.isBreakStatement(statement)) {
        return { kind: 'break' };
      }
      if (ts.isIfStatement(statement)) {
        const rest = statements.slice(place + 1);
        return this.runIf(statement, rest, block, depth + 1);
      }
      if (ts.isSwitchStatement(statement)) {
        const outcome = this.runSwitch(statement, block, depth + 1);
        if (outcome.kind === 'return') {
          return outcome;
        }
        continue;
      }
      if (ts.isThrowStatement(statement)) {
        return { kind: 'return', value: UNDEFINED };
      }
      // Loops and other statements change state the reader does not follow: what they decide is unknown.
      if (ts.isExpressionStatement(statement) || ts.isEmptyStatement(statement)) {
        continue;
      }
      return { kind: 'return', value: unknown('unsupported') };
    }
    return { kind: 'continue' };
  }

  private runIf(statement: ts.IfStatement, rest: readonly ts.Statement[], scope: Scope, depth: number): BlockOutcome {
    const test = truthiness(this.evaluate(statement.expression, scope, depth));
    const branch = (taken: ts.Statement | undefined): BlockOutcome => {
      const outcome = taken === undefined ? ({ kind: 'continue' } as const) : this.runBlock([taken], scope, depth + 1);
      return outcome.kind === 'continue' ? this.runBlock(rest, scope, depth + 1) : outcome;
    };
    if (test === true) {
      return branch(statement.thenStatement);
    }
    if (test === false) {
      return branch(statement.elseStatement);
    }
    const whenTrue = branch(statement.thenStatement);
    const whenFalse = branch(statement.elseStatement);
    if (whenTrue.kind === 'return' && whenFalse.kind === 'return') {
      return { kind: 'return', value: oneOf([whenTrue.value, whenFalse.value]) };
    }
    return { kind: 'return', value: unknown('unsupported') };
  }

  private runSwitch(statement: ts.SwitchStatement, scope: Scope, depth: number): BlockOutcome {
    const subject = this.evaluate(statement.expression, scope, depth);
    const key = primitiveKey(subject);
    this.lookups.push({ key, tableRead: true });
    const clauses = statement.caseBlock.clauses;
    const fromClause = (start: number): BlockOutcome => {
      // Falls through each later clause until one returns or breaks, as JavaScript does.
      const statements = clauses.slice(start).flatMap((clause) => [...clause.statements]);
      const outcome = this.runBlock(statements, scope, depth + 1);
      return outcome.kind === 'break' ? { kind: 'continue' } : outcome;
    };
    if (subject.kind === 'data' && isPrimitive(subject.value)) {
      let fallback: number | undefined;
      for (const [place, clause] of clauses.entries()) {
        if (ts.isDefaultClause(clause)) {
          fallback = place;
          continue;
        }
        const test = this.evaluate(clause.expression, scope, depth);
        if (test.kind === 'data' && test.value === subject.value) {
          return fromClause(place);
        }
        if (test.kind !== 'data') {
          return { kind: 'return', value: unknown('unsupported') };
        }
      }
      return fallback === undefined ? { kind: 'continue' } : fromClause(fallback);
    }
    const options: StaticValue[] = [];
    for (const place of clauses.keys()) {
      const outcome = fromClause(place);
      if (outcome.kind === 'return') {
        options.push(outcome.value);
      }
    }
    return { kind: 'return', value: options.length === 0 ? unknown('unsupported') : oneOf(options) };
  }

  private objectStatic(method: string, args: readonly ts.Expression[], scope: Scope, depth: number): StaticValue {
    const argument = args[0];
    if (argument === undefined) {
      return unknown('unsupported');
    }
    const value = this.evaluate(argument, scope, depth);
    if (method === 'fromEntries') {
      const pairs = itemsOf(value);
      if (pairs === undefined) {
        return unknown('unsupported');
      }
      const map = this.mapFromPairs(pairs, depth);
      return map.kind === 'map' ? { kind: 'record', fields: map.entries, open: false } : map;
    }
    const fields = fieldsOf(value);
    if (fields === undefined) {
      return unknown('unsupported');
    }
    const origin = value.kind === 'data' ? value.origin : undefined;
    switch (method) {
      case 'keys':
        return { kind: 'list', items: [...fields.keys()].map((key) => valueThunk(dataValue(key, undefined))) };
      case 'values':
        return { kind: 'list', items: [...fields.values()] };
      case 'entries':
        return {
          kind: 'list',
          items: [...fields].map(([key, field]) =>
            valueThunk({ kind: 'list', items: [valueThunk(dataValue(key, origin === undefined ? undefined : undefined)), field] }),
          ),
        };
      default:
        return unknown('unsupported');
    }
  }

  // The pure steps of arrays and texts a lookup's key or list is commonly made with.
  private builtinMethod(target: StaticValue, method: string, args: readonly ts.Expression[], scope: Scope, depth: number): StaticValue {
    const argumentValue = (place: number): StaticValue => {
      const argument = args[place];
      return argument === undefined ? UNDEFINED : this.evaluate(argument, scope, depth);
    };
    if (target.kind === 'data' && typeof target.value === 'string') {
      return textMethod(target.value, method, [argumentValue(0), argumentValue(1)], args[0]);
    }
    const items = itemsOf(target);
    if (items === undefined) {
      return unknown('call');
    }
    switch (method) {
      case 'map':
      case 'filter':
      case 'find':
      case 'flatMap': {
        const callback = argumentValue(0);
        if (callback.kind !== 'function') {
          return unknown('call');
        }
        return this.listStep(method, items, callback, target, depth);
      }
      case 'slice': {
        const start = numberOf(argumentValue(0)) ?? 0;
        const end = args[1] === undefined ? undefined : numberOf(argumentValue(1));
        if (args[1] !== undefined && end === undefined) {
          return unknown('call');
        }
        return { kind: 'list', items: items.slice(start, end) };
      }
      case 'at': {
        const index = numberOf(argumentValue(0));
        return index === undefined ? unknown('call') : (items.at(index)?.() ?? UNDEFINED);
      }
      case 'pop':
        return items.at(-1)?.() ?? UNDEFINED;
      case 'concat': {
        const more = itemsOf(argumentValue(0));
        return more === undefined ? unknown('call') : { kind: 'list', items: [...items, ...more] };
      }
      default:
        return unknown('call');
    }
  }

  private listStep(
    method: 'map' | 'filter' | 'find' | 'flatMap',
    items: readonly Thunk[],
    callback: Extract<StaticValue, { kind: 'function' }>,
    list: StaticValue,
    depth: number,
  ): StaticValue {
    const out: Thunk[] = [];
    for (const [index, item] of items.entries()) {
      const result = this.apply(callback, [item, valueThunk(dataValue(index, undefined)), valueThunk(list)], callback.scope, depth + 1);
      if (method === 'map') {
        out.push(valueThunk(result));
        continue;
      }
      if (method === 'flatMap') {
        const inner = itemsOf(result);
        out.push(...(inner ?? [valueThunk(result)]));
        continue;
      }
      const keep = truthiness(result);
      if (keep === undefined) {
        return unknown('call');
      }
      if (keep) {
        if (method === 'find') {
          return item();
        }
        out.push(item);
      }
    }
    return method === 'find' ? UNDEFINED : { kind: 'list', items: out };
  }

  private glob(args: readonly ts.Expression[], scope: Scope, depth: number): StaticValue {
    const argument = args[0];
    if (argument === undefined) {
      return unknown('unsupported');
    }
    const patternValue = this.evaluate(argument, scope, depth);
    const patterns: string[] = [];
    if (patternValue.kind === 'data' && typeof patternValue.value === 'string') {
      patterns.push(patternValue.value);
    } else {
      for (const item of itemsOf(patternValue) ?? []) {
        const pattern = item();
        if (pattern.kind === 'data' && typeof pattern.value === 'string') {
          patterns.push(pattern.value);
        } else {
          return unknown('unsupported');
        }
      }
    }
    const fields = new Map<string, Thunk>();
    for (const pattern of patterns) {
      for (const match of this.host.glob(scope.file, pattern)) {
        fields.set(match.key, valueThunk({ kind: 'module', file: match.file }));
      }
    }
    return { kind: 'record', fields, open: false };
  }

  private bindImport(statement: ts.ImportDeclaration, scope: Scope): void {
    const clause = statement.importClause;
    if (clause === undefined || clause.isTypeOnly || !ts.isStringLiteral(statement.moduleSpecifier)) {
      return;
    }
    const spec = statement.moduleSpecifier.text;
    const from = scope.file;
    if (spec === 'astro:content') {
      this.bindContentImport(clause, scope);
      return;
    }
    const target = lazy(() => {
      const file = this.host.resolve(from, spec);
      return file === undefined ? unknown('external') : { kind: 'module', file };
    });
    const exportOfTarget = (name: string): Thunk =>
      lazy(() => {
        const module = target();
        return module.kind === 'module' ? this.exportOf(module.file, name, 0) : module;
      });
    if (clause.name !== undefined) {
      scope.names.set(clause.name.text, exportOfTarget('default'));
    }
    const bindings = clause.namedBindings;
    if (bindings === undefined) {
      return;
    }
    if (ts.isNamespaceImport(bindings)) {
      scope.names.set(bindings.name.text, target);
      return;
    }
    for (const element of bindings.elements) {
      if (!element.isTypeOnly) {
        scope.names.set(element.name.text, exportOfTarget((element.propertyName ?? element.name).text));
      }
    }
  }

  // `import { getCollection, getEntry, render } from "astro:content"`: the content functions the reader follows.
  private bindContentImport(clause: ts.ImportClause, scope: Scope): void {
    const bindings = clause.namedBindings;
    if (bindings === undefined || !ts.isNamedImports(bindings)) {
      return;
    }
    for (const element of bindings.elements) {
      const imported = (element.propertyName ?? element.name).text;
      const content = CONTENT_FUNCTIONS.find((name) => name === imported);
      scope.names.set(element.name.text, valueThunk(content === undefined ? unknown('external') : { kind: 'builtin', name: content }));
    }
  }

  // A content function called with what the editor's CMS reads of the collection: the entries, one, or an entry's Content.
  private contentCall(name: ContentFunction, args: readonly ts.Expression[], scope: Scope, depth: number): StaticValue {
    const argumentValue = (place: number): StaticValue => {
      const argument = args[place];
      return argument === undefined ? UNDEFINED : this.evaluate(argument, scope, depth);
    };
    switch (name) {
      case 'getCollection': {
        const collection = primitiveKey(argumentValue(0));
        const entries = collection === undefined ? undefined : this.context.collections.get(collection);
        if (collection === undefined || entries === undefined) {
          return unknown('external');
        }
        const list: StaticValue = { kind: 'list', items: entries.map((entry) => valueThunk(entryValue(collection, entry))) };
        const filter = argumentValue(1);
        return filter.kind === 'function' ? this.listStep('filter', itemsOf(list) ?? [], filter, list, depth) : list;
      }
      case 'getEntry': {
        const first = argumentValue(0);
        const collection = primitiveKey(first) ?? primitiveKey(this.member(first, 'collection', depth));
        const id = primitiveKey(argumentValue(1)) ?? primitiveKey(this.member(first, 'id', depth));
        const entries = collection === undefined ? undefined : this.context.collections.get(collection);
        if (collection === undefined || entries === undefined || id === undefined) {
          return unknown('external');
        }
        const entry = entries.find((candidate) => candidate.id === id);
        return entry === undefined ? UNDEFINED : entryValue(collection, entry);
      }
      case 'render': {
        const file = primitiveKey(this.member(argumentValue(0), 'filePath', depth));
        if (file === undefined) {
          return unknown('external');
        }
        return { kind: 'record', fields: new Map([['Content', valueThunk({ kind: 'component', ref: { name: componentName(file), file } })]]), open: true };
      }
      default: {
        const exhaustive: never = name;
        return exhaustive;
      }
    }
  }

  /**
   * A list a module builds after declaring it: its literal's items, then each `push` its statements make, followed
   * through `for…of`, `for`, `forEach` and `if` the reader can decide. Anything else that touches the list leaves it unknown.
   */
  private builtList(name: string, initializer: ts.ArrayLiteralExpression, after: readonly ts.Statement[], scope: Scope): StaticValue {
    const initial = itemsOf(this.evaluate(initializer, scope, 0));
    if (initial === undefined) {
      return unknown('mutated');
    }
    const items = [...initial];
    for (const statement of after) {
      if (!mentions(statement, name)) {
        continue;
      }
      if (this.runBuilder(statement, { name, items }, scope, 0) === 'fail') {
        return unknown('mutated');
      }
    }
    return { kind: 'list', items };
  }

  private runBuilder(statement: ts.Statement, list: ListBuilding, scope: Scope, depth: number): BuilderStep {
    if (depth > LIMITS.treeDepthMax) {
      return 'fail';
    }
    if (ts.isBlock(statement)) {
      const block = childScope(scope);
      for (const inner of statement.statements) {
        const step = this.runBuilder(inner, list, block, depth + 1);
        if (step !== 'ok') {
          return step;
        }
      }
      return 'ok';
    }
    if (ts.isVariableStatement(statement) || ts.isFunctionDeclaration(statement)) {
      this.bindStatements([statement], scope, new Set());
      return 'ok';
    }
    if (ts.isContinueStatement(statement)) {
      return 'continue';
    }
    if (ts.isIfStatement(statement)) {
      const test = truthiness(this.evaluate(statement.expression, scope, depth));
      if (test === undefined) {
        return mentions(statement, list.name) ? 'fail' : 'ok';
      }
      const taken = test ? statement.thenStatement : statement.elseStatement;
      return taken === undefined ? 'ok' : this.runBuilder(taken, list, scope, depth + 1);
    }
    if (ts.isForOfStatement(statement)) {
      return this.runForOf(statement, list, scope, depth);
    }
    if (ts.isForStatement(statement)) {
      return this.runFor(statement, list, scope, depth);
    }
    if (ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)) {
      return this.runBuilderCall(statement.expression, list, scope, depth);
    }
    return mentions(statement, list.name) ? 'fail' : 'ok';
  }

  private runBuilderCall(call: ts.CallExpression, list: ListBuilding, scope: Scope, depth: number): BuilderStep {
    const callee = call.expression;
    if (!ts.isPropertyAccessExpression(callee)) {
      return mentions(call, list.name) ? 'fail' : 'ok';
    }
    const method = callee.name.text;
    if (ts.isIdentifier(callee.expression) && callee.expression.text === list.name && method === 'push') {
      for (const argument of call.arguments) {
        if (ts.isSpreadElement(argument)) {
          const spread = itemsOf(this.evaluate(argument.expression, scope, depth));
          if (spread === undefined) {
            return 'fail';
          }
          list.items.push(...spread);
        } else {
          list.items.push(lazy(() => this.evaluate(argument, scope, depth)));
        }
      }
      return 'ok';
    }
    const callback = call.arguments[0];
    if (method === 'forEach' && callback !== undefined && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))) {
      const source = itemsOf(this.evaluate(callee.expression, scope, depth));
      if (source === undefined) {
        return 'fail';
      }
      for (const [index, item] of source.entries()) {
        const inner = childScope(scope);
        const values = [item, valueThunk(dataValue(index, undefined))];
        for (const [place, parameter] of callback.parameters.entries()) {
          this.bindPattern(parameter.name, values[place] ?? valueThunk(UNDEFINED), inner, new Set());
        }
        const step = ts.isBlock(callback.body)
          ? this.runBuilder(callback.body, list, inner, depth + 1)
          : this.runBuilderExpression(callback.body, list, inner, depth + 1);
        if (step === 'fail') {
          return 'fail';
        }
      }
      return 'ok';
    }
    return mentions(call, list.name) ? 'fail' : 'ok';
  }

  // An arrow's expression body: a push, or something that leaves the list alone.
  private runBuilderExpression(body: ts.Expression, list: ListBuilding, scope: Scope, depth: number): BuilderStep {
    if (ts.isCallExpression(body)) {
      return this.runBuilderCall(body, list, scope, depth);
    }
    return mentions(body, list.name) ? 'fail' : 'ok';
  }

  private runForOf(statement: ts.ForOfStatement, list: ListBuilding, scope: Scope, depth: number): BuilderStep {
    const declaration = ts.isVariableDeclarationList(statement.initializer) ? statement.initializer.declarations[0] : undefined;
    const source = itemsOf(this.evaluate(statement.expression, scope, depth));
    if (declaration === undefined || source === undefined) {
      return 'fail';
    }
    for (const item of source) {
      const inner = childScope(scope);
      this.bindPattern(declaration.name, item, inner, new Set());
      if (this.runBuilder(statement.statement, list, inner, depth + 1) === 'fail') {
        return 'fail';
      }
    }
    return 'ok';
  }

  // `for (let i = 0; i < n; i++)`, with a start and an end the reader can read: the end is the input's own size.
  private runFor(statement: ts.ForStatement, list: ListBuilding, scope: Scope, depth: number): BuilderStep {
    const init = statement.initializer;
    const declaration = init !== undefined && ts.isVariableDeclarationList(init) ? init.declarations[0] : undefined;
    const condition = statement.condition;
    if (declaration === undefined || !ts.isIdentifier(declaration.name) || declaration.initializer === undefined || condition === undefined) {
      return 'fail';
    }
    const counter = declaration.name.text;
    const start = numberOf(this.evaluate(declaration.initializer, scope, depth));
    if (start === undefined || !ts.isBinaryExpression(condition) || !ts.isIdentifier(condition.left) || condition.left.text !== counter) {
      return 'fail';
    }
    const end = numberOf(this.evaluate(condition.right, scope, depth));
    const inclusive = condition.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken;
    const exclusive = condition.operatorToken.kind === ts.SyntaxKind.LessThanToken;
    const stepsUp = statement.incrementor !== undefined && /^\s*(?:\+\+\s*\w+|\w+\s*\+\+|\w+\s*\+=\s*1)\s*$/.test(statement.incrementor.getText());
    if (end === undefined || !stepsUp || (!inclusive && !exclusive)) {
      return 'fail';
    }
    const last = inclusive ? end : end - 1;
    for (let index = start; index <= last; index += 1) {
      const inner = childScope(scope);
      inner.names.set(counter, valueThunk(dataValue(index, undefined)));
      if (this.runBuilder(statement.statement, list, inner, depth + 1) === 'fail') {
        return 'fail';
      }
    }
    return 'ok';
  }

  /** What module `file` exports as `name`: a component, data, or a value of its code. */
  exportOf(file: string, name: string, depth: number): StaticValue {
    if (depth > LIMITS.treeDepthMax) {
      return unknown('depth');
    }
    const extension = path.extname(file).toLowerCase();
    if (COMPONENT_EXTENSIONS.has(extension)) {
      // An .astro file's default is its component; Markdown's `Content` is too.
      if (name === 'default' || name === 'Content') {
        return { kind: 'component', ref: { name: componentName(file), file: this.host.relative(file) } };
      }
      return unknown('unsupported');
    }
    if (extension === '.json') {
      return this.jsonExport(file, name);
    }
    if (!SCRIPT_EXTENSIONS.has(extension)) {
      return unknown('external');
    }
    const record = this.moduleRecord(file);
    if (record === undefined) {
      return unknown('syntax');
    }
    const own = record.exports.get(name);
    if (own !== undefined) {
      const value = own();
      // A React island: a capitalised function in a .tsx file is a component.
      if (value.kind === 'function' && JSX_EXTENSIONS.has(extension) && /^(?:default|[A-Z])/.test(name)) {
        return { kind: 'component', ref: { name: name === 'default' ? componentName(file) : name, file: this.host.relative(file) } };
      }
      return value;
    }
    if (name === 'default') {
      return unknown('unbound');
    }
    if (this.following.has(file)) {
      return unknown('cycle');
    }
    this.following.add(file);
    // A name no module of the chain exports is absent, as a namespace's missing member is; one the chain could not read is unknown.
    let unread: StaticValue | undefined;
    try {
      for (const from of record.starFrom) {
        const found = this.exportOf(from, name, depth + 1);
        if (found.kind !== 'unknown') {
          return found;
        }
        if (found.reason !== 'unbound') {
          unread = found;
        }
      }
    } finally {
      this.following.delete(file);
    }
    return unread ?? UNDEFINED;
  }

  private everyExport(file: string, depth: number): StaticValue {
    const record = this.moduleRecord(file);
    if (record === undefined) {
      return unknown('syntax');
    }
    const names = [...record.exports.keys()].filter((name) => name !== 'default');
    return oneOf(names.map((name) => this.exportOf(file, name, depth + 1)));
  }

  private jsonExport(file: string, name: string): StaticValue {
    const text = this.host.read(file);
    if (text === undefined) {
      return unknown('external');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return unknown('syntax');
    }
    const value = toData(parsed);
    const origin: DataOrigin = { file: this.host.relative(file), pointer: [] };
    if (name === 'default') {
      return dataValue(value, origin);
    }
    return dataMember(value, origin, name);
  }

  private moduleRecord(file: string): ModuleRecord | undefined {
    if (this.modules.has(file)) {
      return this.modules.get(file);
    }
    const code = this.host.read(file);
    const source = code === undefined ? undefined : parseScript(file, code);
    if (source === undefined) {
      this.modules.set(file, undefined);
      return undefined;
    }
    const scope: Scope = { names: new Map(), parent: undefined, file };
    const mutated = mutatedNames(source);
    this.bindStatements(source.statements, scope, mutated);
    const exports = new Map<string, Thunk>();
    const starFrom: string[] = [];
    for (const statement of source.statements) {
      this.collectExports(statement, scope, exports, starFrom);
    }
    const record: ModuleRecord = { scope, exports, starFrom };
    this.modules.set(file, record);
    return record;
  }

  private collectExports(statement: ts.Statement, scope: Scope, exports: Map<string, Thunk>, starFrom: string[]): void {
    const exported = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    const isDefault = ts.canHaveModifiers(statement) && (ts.getModifiers(statement) ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword);
    if (ts.isVariableStatement(statement) && exported) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of boundNames(declaration.name)) {
          exports.set(
            name,
            lazy(() => this.identifier(name, scope)),
          );
        }
      }
      return;
    }
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && exported) {
      const name = statement.name?.text;
      if (isDefault) {
        const body = ts.isFunctionDeclaration(statement) ? statement.body : undefined;
        exports.set(
          'default',
          body !== undefined && ts.isFunctionDeclaration(statement)
            ? valueThunk({ kind: 'function', node: statement, body, scope })
            : valueThunk(unknown('unsupported')),
        );
      }
      if (name !== undefined && !isDefault) {
        exports.set(
          name,
          lazy(() => this.identifier(name, scope)),
        );
      }
      return;
    }
    if (ts.isExportAssignment(statement) && statement.isExportEquals !== true) {
      const expression = statement.expression;
      exports.set(
        'default',
        lazy(() => this.evaluate(expression, scope, 0)),
      );
      return;
    }
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) {
      return;
    }
    const specifier = statement.moduleSpecifier;
    const fromFile = specifier !== undefined && ts.isStringLiteral(specifier) ? this.host.resolve(scope.file, specifier.text) : undefined;
    const clause = statement.exportClause;
    if (clause === undefined) {
      if (fromFile !== undefined) {
        starFrom.push(fromFile);
      }
      return;
    }
    if (ts.isNamespaceExport(clause)) {
      const name = clause.name.text;
      exports.set(name, valueThunk(fromFile === undefined ? unknown('external') : { kind: 'module', file: fromFile }));
      return;
    }
    for (const element of clause.elements) {
      if (element.isTypeOnly) {
        continue;
      }
      const local = (element.propertyName ?? element.name).text;
      const name = element.name.text;
      if (specifier === undefined) {
        exports.set(
          name,
          lazy(() => this.identifier(local, scope)),
        );
      } else {
        exports.set(
          name,
          lazy(() => (fromFile === undefined ? unknown('external') : this.exportOf(fromFile, local, 0))),
        );
      }
    }
  }
}

type BinaryFamily = 'nullish' | 'or' | 'and' | 'equal' | 'unequal' | 'plus' | 'other';

// The operators the reader evaluates, by what they do; every other operator computes something it does not follow.
function binaryFamily(operator: ts.BinaryOperator): BinaryFamily {
  if (operator === ts.SyntaxKind.QuestionQuestionToken) {
    return 'nullish';
  }
  if (operator === ts.SyntaxKind.BarBarToken) {
    return 'or';
  }
  if (operator === ts.SyntaxKind.AmpersandAmpersandToken) {
    return 'and';
  }
  if (operator === ts.SyntaxKind.EqualsEqualsEqualsToken || operator === ts.SyntaxKind.EqualsEqualsToken) {
    return 'equal';
  }
  if (operator === ts.SyntaxKind.ExclamationEqualsEqualsToken || operator === ts.SyntaxKind.ExclamationEqualsToken) {
    return 'unequal';
  }
  return operator === ts.SyntaxKind.PlusToken ? 'plus' : 'other';
}

const CONTENT_FUNCTIONS: readonly ContentFunction[] = ['getCollection', 'getEntry', 'render'];

/** A list being built: its name and the items so far. */
interface ListBuilding {
  readonly name: string;
  readonly items: Thunk[];
}

type BuilderStep = 'ok' | 'continue' | 'fail';

// An entry as Astro hands it to a page: its data keeps where it lives, when that is a JSON file the CMS writes.
function entryValue(collection: string, entry: CollectionEntryRead): StaticValue {
  const origin = entry.file.toLowerCase().endsWith('.json') ? { file: entry.file, pointer: [...entry.locator] } : undefined;
  const fields = new Map<string, Thunk>([
    ['id', valueThunk(dataValue(entry.id, undefined))],
    ['collection', valueThunk(dataValue(collection, undefined))],
    ['data', valueThunk(dataValue(entry.data, origin))],
    ['body', valueThunk(dataValue(entry.body, undefined))],
    ['filePath', valueThunk(dataValue(entry.file, undefined))],
  ]);
  return { kind: 'record', fields, open: false };
}

// Whether `node` names `name` anywhere in it.
function mentions(node: ts.Node, name: string): boolean {
  return syntaxNodes(node).some((inner) => ts.isIdentifier(inner) && inner.text === name);
}

type BlockOutcome = { readonly kind: 'return'; readonly value: StaticValue } | { readonly kind: 'continue' } | { readonly kind: 'break' };

/** A script parsed for reading, or undefined when the parser gives up on it (a stack overflow on pathological input). */
export function parseScript(file: string, code: string): ts.SourceFile | undefined {
  const extension = path.extname(file).toLowerCase();
  const kind =
    extension === '.tsx' || extension === '.jsx' ? ts.ScriptKind.TSX : extension === '.js' || extension === '.mjs' ? ts.ScriptKind.JS : ts.ScriptKind.TS;
  try {
    return ts.createSourceFile(path.basename(file), code, ts.ScriptTarget.Latest, true, kind);
  } catch (error: unknown) {
    if (error instanceof RangeError) {
      return undefined;
    }
    throw error;
  }
}

/** A component's name as the editor shows it: its file's name, without the extension. */
export function componentName(file: string): string {
  const base = path.basename(file, path.extname(file));
  return base === 'index' ? path.basename(path.dirname(file)) : base;
}

// Names a module changes after declaring them (`list.push(…)`, `table.key = …`, `x = …`): not the literal they were declared with.
function mutatedNames(source: ts.SourceFile): ReadonlySet<string> {
  const names = new Set<string>();
  const nodes: ts.Node[] = [source];
  // Each node queues its own children once: the walk ends with the file's own size.
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    assert(node !== undefined, 'mutatedNames: a queued node exists');
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && MUTATORS.has(node.expression.name.text)) {
      const root = rootName(node.expression.expression);
      if (root !== undefined) {
        names.add(root);
      }
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'assign') {
      const first = node.arguments[0];
      const root = first === undefined ? undefined : rootName(first);
      if (root !== undefined) {
        names.add(root);
      }
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const root = rootName(node.left);
      if (root !== undefined) {
        names.add(root);
      }
    }
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && ts.isIdentifier(node.operand)) {
      names.add(node.operand.text);
    }
    if (ts.isDeleteExpression(node)) {
      const root = rootName(node.expression);
      if (root !== undefined) {
        names.add(root);
      }
    }
    node.forEachChild((child) => {
      nodes.push(child);
    });
  }
  return names;
}

// The name an access chain starts from: `a` in `a.b[c].d`.
function rootName(expression: ts.Expression): string | undefined {
  let at: ts.Expression = expression;
  // Each step moves to a strictly smaller node of the expression, so its width bounds the steps.
  const stepsMax = expression.getFullWidth() + 1;
  for (let step = 0; step < stepsMax; step += 1) {
    if (ts.isIdentifier(at)) {
      return at.text;
    }
    if (ts.isPropertyAccessExpression(at) || ts.isElementAccessExpression(at) || ts.isParenthesizedExpression(at) || ts.isNonNullExpression(at)) {
      at = at.expression;
    } else {
      return undefined;
    }
  }
  return undefined;
}

function boundNames(name: ts.BindingName): readonly string[] {
  if (ts.isIdentifier(name)) {
    return [name.text];
  }
  const names: string[] = [];
  const pending: ts.BindingName[] = [name];
  for (let index = 0; index < pending.length; index += 1) {
    const at = pending[index];
    assert(at !== undefined, 'boundNames: a queued pattern exists');
    if (ts.isIdentifier(at)) {
      names.push(at.text);
    } else {
      for (const element of at.elements) {
        if (!ts.isOmittedExpression(element)) {
          pending.push(element.name);
        }
      }
    }
  }
  return names;
}

function bindingKey(element: ts.BindingElement): string | undefined {
  const property = element.propertyName;
  if (property === undefined) {
    return ts.isIdentifier(element.name) ? element.name.text : undefined;
  }
  if (ts.isIdentifier(property) || ts.isStringLiteral(property) || ts.isNumericLiteral(property)) {
    return property.text;
  }
  return undefined;
}

function isPrimitive(value: Data): value is Exclude<Data, object> {
  return value === undefined || value === null || typeof value !== 'object';
}

function numberOf(value: StaticValue): number | undefined {
  return value.kind === 'data' && typeof value.value === 'number' && Number.isSafeInteger(value.value) ? value.value : undefined;
}

/** A field of data, keeping where it was read from. */
function dataMember(value: Data, origin: DataOrigin | undefined, key: string): StaticValue {
  if (Array.isArray(value)) {
    if (key === 'length') {
      return dataValue(value.length, undefined);
    }
    const index = Number(key);
    if (Number.isSafeInteger(index) && index >= 0) {
      return dataValue(value[index], origin === undefined ? undefined : { file: origin.file, pointer: [...origin.pointer, index] });
    }
    return UNDEFINED;
  }
  if (typeof value === 'object' && value !== null) {
    const field: Data = Object.hasOwn(value, key) ? value[key] : undefined;
    return dataValue(field, origin === undefined ? undefined : { file: origin.file, pointer: [...origin.pointer, key] });
  }
  if (typeof value === 'string' && key === 'length') {
    return dataValue(value.length, undefined);
  }
  return UNDEFINED;
}

/** The fields of an object-like value, or undefined when they cannot be listed. */
function fieldsOf(value: StaticValue): ReadonlyMap<string, Thunk> | undefined {
  if (value.kind === 'record') {
    return value.open ? undefined : value.fields;
  }
  if (value.kind === 'data') {
    const raw = value.value;
    if (raw === undefined || raw === null) {
      return new Map();
    }
    if (typeof raw === 'object' && !Array.isArray(raw)) {
      const origin = value.origin;
      return new Map(Object.keys(raw).map((key) => [key, valueThunk(dataMember(raw, origin, key))]));
    }
  }
  return undefined;
}

/** The items of a list-like value, or undefined when they cannot be listed. */
export function itemsOf(value: StaticValue): readonly Thunk[] | undefined {
  if (value.kind === 'list') {
    return value.items;
  }
  if (value.kind === 'data' && Array.isArray(value.value)) {
    const raw = value.value;
    return raw.map((_, index) => valueThunk(dataMember(raw, value.origin, String(index))));
  }
  return undefined;
}

// `{ a, ...rest } = value`: the value without the named fields, keeping its origin so a new field is written where the item lives.
function restOf(value: StaticValue, omit: readonly string[]): StaticValue {
  if (value.kind === 'data') {
    const raw = value.value;
    if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
      const kept: Record<string, Data> = {};
      for (const [key, field] of Object.entries(raw)) {
        if (!omit.includes(key)) {
          kept[key] = field;
        }
      }
      return dataValue(kept, value.origin);
    }
    return dataValue({}, undefined);
  }
  if (value.kind === 'record') {
    const fields = new Map([...value.fields].filter(([key]) => !omit.includes(key)));
    return { kind: 'record', fields, open: value.open };
  }
  return unknown('unsupported');
}

function sliceOf(value: StaticValue, start: number): StaticValue {
  const items = itemsOf(value);
  return items === undefined ? unknown('unsupported') : { kind: 'list', items: items.slice(start) };
}

function withoutNullish(value: StaticValue): StaticValue {
  if (value.kind === 'oneOf') {
    const kept = value.options.filter((option) => !isNullish(option) && option.kind !== 'unknown');
    return kept.length === 0 ? unknown('unsupported') : oneOf(kept);
  }
  return value;
}

// The string steps a key is commonly shaped with: `type.toLowerCase()`, `path.split('/').pop()`, `name.replace('.astro', '')`.
function textMethod(text: string, method: string, args: readonly StaticValue[], first: ts.Expression | undefined): StaticValue {
  const textArgument = (place: number): string | undefined => {
    const value = args[place];
    return value !== undefined && value.kind === 'data' && typeof value.value === 'string' ? value.value : undefined;
  };
  switch (method) {
    case 'toLowerCase':
    case 'toLocaleLowerCase':
      return dataValue(text.toLowerCase(), undefined);
    case 'toUpperCase':
    case 'toLocaleUpperCase':
      return dataValue(text.toUpperCase(), undefined);
    case 'trim':
      return dataValue(text.trim(), undefined);
    case 'split': {
      const separator = textArgument(0);
      return separator === undefined ? unknown('call') : { kind: 'list', items: text.split(separator).map((part) => valueThunk(dataValue(part, undefined))) };
    }
    case 'replace':
    case 'replaceAll': {
      const replacement = textArgument(1);
      if (replacement === undefined) {
        return unknown('call');
      }
      const search = textArgument(0);
      if (search !== undefined) {
        return dataValue(method === 'replace' ? text.replace(search, () => replacement) : text.replaceAll(search, () => replacement), undefined);
      }
      // A regular expression written in the code: read its source and flags, as the page would.
      if (first !== undefined && ts.isRegularExpressionLiteral(first)) {
        const literal = /^\/([\s\S]*)\/([a-z]*)$/.exec(first.text);
        if (literal?.[1] === undefined) {
          return unknown('call');
        }
        try {
          return dataValue(
            text.replace(new RegExp(literal[1], literal[2]), () => replacement),
            undefined,
          );
        } catch {
          return unknown('call');
        }
      }
      return unknown('call');
    }
    case 'slice': {
      const start = args[0]?.kind === 'data' && typeof args[0].value === 'number' ? args[0].value : 0;
      const end = args[1]?.kind === 'data' && typeof args[1].value === 'number' ? args[1].value : undefined;
      return dataValue(text.slice(start, end), undefined);
    }
    case 'charAt':
      return dataValue(text.charAt(args[0]?.kind === 'data' && typeof args[0].value === 'number' ? args[0].value : 0), undefined);
    case 'toString':
      return dataValue(text, undefined);
    default:
      return unknown('call');
  }
}

export function toData(input: unknown): Data {
  // JSON.parse gives only data; the walk below rebuilds it as the Data type without a cast.
  const root: { value: Data } = { value: undefined };
  const pending: { readonly input: unknown; readonly put: (value: Data) => void }[] = [{ input, put: (value) => (root.value = value) }];
  for (let index = 0; index < pending.length; index += 1) {
    const item = pending[index];
    assert(item !== undefined, 'toData: a queued value exists');
    const raw = item.input;
    if (raw === null || typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
      item.put(raw);
    } else if (Array.isArray(raw)) {
      const list: Data[] = [];
      item.put(list);
      for (const entry of raw) {
        const place = list.length;
        list.push(undefined);
        pending.push({ input: entry, put: (value) => (list[place] = value) });
      }
    } else if (typeof raw === 'object') {
      const record: Record<string, Data> = {};
      item.put(record);
      for (const [key, entry] of Object.entries(raw)) {
        pending.push({ input: entry, put: (value) => (record[key] = value) });
      }
    } else {
      item.put(undefined);
    }
  }
  return root.value;
}
