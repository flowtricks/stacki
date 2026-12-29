// Reads what Stacki needs from a site's cloudflare.config.ts without running it: the Worker's name and account, and the
// addresses, queues, workflows and containers it takes, for production and for each mode the file has settings for.
//
// Why by reading, when Cloudflare's own tools resolve the file: they do it by running it, for one mode, inside a build.
// A destination has to be shown to leave production alone before anything is built, and a settings screen must never run
// the site's code just to list its environments. So this covers what Cloudflare's converter writes and what people
// commonly write: literals, `const`s of the same file, spreads, `defineConfig`/`defineWorker`, the `bindings`,
// `triggers` and `exports` helpers, and choosing by `ctx.mode` with `switch`, `if` or `? :`. Anything else is "cannot
// tell", which is an answer of its own and never a guess. After a build the resolved config the build wrote is what counts
// (buildOutput.ts).
//
// The answer has the shape of a Wrangler file, because the rules that keep a destination off production
// (publishDestinationWorker.ts) are the same for both and should exist once.
import ts from 'typescript';
import { toArray, toRecord } from '../../../shared/core/record';
import { err, ok, type Result } from '../../../shared/core/result';

type Table = Readonly<Record<string, unknown>>;

/** A value the reader could not work out. Inside a setting Stacki does not use, it does no harm. */
const UNKNOWN: unique symbol = Symbol('unknown');

/** `astro build` without `--mode` is a production build. */
export const PRODUCTION_MODE = 'production';

/** The settings as a Wrangler file would hold them, or that Stacki cannot tell. */
export function readCloudflareConfig(source: string): Result<Table, 'unreadable'> {
  let file: ts.SourceFile;
  try {
    file = ts.createSourceFile('cloudflare.config.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  } catch (failure: unknown) {
    // TypeScript's own parser recurses, and runs out of stack on a file nested thousands of levels deep.
    if (failure instanceof RangeError) {
      return err('unreadable');
    }
    throw failure;
  }
  const exported = file.statements.find(ts.isExportAssignment);
  if (exported === undefined || exported.isExportEquals === true) {
    return err('unreadable');
  }
  const production = resolved(file, exported.expression, PRODUCTION_MODE);
  if (production.table === undefined) {
    return err('unreadable');
  }
  // A mode can be named only where production never comes (`production ? a : staging ? b : c`), so a mode the file does
  // not name is read too: it falls past every choice. A name longer than the file cannot be in it. That reading only
  // finds modes; a file may well refuse a mode it does not know, so what it answers is not used.
  const unnamed = 'x'.repeat(source.length + 1);
  const modes = new Set([...production.modes, ...resolved(file, exported.expression, unnamed).modes]);
  modes.delete(unnamed);
  const environments: [string, Table][] = [];
  // Reading one mode can come across another, which joins the set and is read in its turn. Each is read once, and every
  // one is a text written in the file, so the file itself is what ends this.
  for (const mode of modes) {
    if (mode !== PRODUCTION_MODE) {
      const environment = resolved(file, exported.expression, mode);
      if (environment.table === undefined) {
        return err('unreadable');
      }
      environment.modes.forEach((found) => modes.add(found));
      environments.push([mode, environment.table]);
    }
  }
  return ok({ ...production.table, env: Object.fromEntries(environments) });
}

interface Reading {
  /** Undefined when Stacki cannot tell what the settings are for this mode. */
  readonly table: Table | undefined;
  readonly modes: ReadonlySet<string>;
}

function resolved(file: ts.SourceFile, expression: ts.Expression, mode: string): Reading {
  const reader = new Reader(file, mode);
  const config = toRecord(reader.settle(reader.value(expression, new Map())));
  const worker = toRecord(reader.settle(config?.['worker']));
  const table = config === undefined || worker === undefined ? undefined : workerTable(config, worker, (value) => reader.settle(value));
  return { table, modes: reader.modes };
}

/** The parts of one resolved config Stacki uses, as Wrangler would write them; undefined when one of them is not known. */
export function workerTable(config: Table, worker: Table, settle: (value: unknown) => unknown = (value) => value): Table | undefined {
  const used = [worker['name'], config['accountId'], worker['domains'], worker['triggers'], worker['exports'], config['containers']].map(settle);
  if (used.includes(UNKNOWN) || PARTIAL in config || PARTIAL in worker) {
    return undefined;
  }
  const [name, account, domains, triggers, exported, containers] = used;
  const entries = (input: unknown): readonly unknown[] => (input === undefined ? [] : (toArray(input) ?? [UNKNOWN])).map(settle);
  const triggerList = entries(triggers);
  const exportList = Object.values(toRecord(exported) ?? {}).map(settle);
  const containerList = entries(containers);
  // An entry whose kind or name cannot be read might be the one that takes something from production.
  const readable = [...triggerList, ...exportList, ...containerList].every((entry) => {
    const table = toRecord(entry);
    return table !== undefined && !(PARTIAL in table) && Object.values(table).every((value) => value !== UNKNOWN || table['type'] === 'scheduled');
  });
  const hostnames = entries(domains).map((domain) => (typeof domain === 'string' ? domain : toRecord(domain)?.['hostname']));
  if (!hostnames.every((hostname) => typeof hostname === 'string')) {
    return undefined;
  }
  if (!readable || typeof name !== 'string' || (account !== undefined && typeof account !== 'string')) {
    return undefined;
  }
  const ofType = (list: readonly unknown[], type: string): readonly Table[] =>
    list.flatMap((entry) => {
      const table = toRecord(entry);
      return table?.['type'] === type ? [table] : [];
    });
  const custom = hostnames.map((pattern) => ({ pattern, custom_domain: true }));
  return {
    name,
    ...(account === undefined ? {} : { account_id: account }),
    // Always said, even when empty: a mode inherits nothing from the others, unlike a Wrangler environment.
    routes: [...custom, ...ofType(triggerList, 'fetch').map((trigger) => ({ pattern: trigger['pattern'] }))],
    queues: { consumers: ofType(triggerList, 'queue').map((trigger) => ({ queue: trigger['name'] })) },
    workflows: ofType(exportList, 'workflow').map((workflow) => ({ name: workflow['name'] })),
    containers: containerList.map((container) => ({ name: toRecord(container)?.['name'] })),
    // Mail and network addresses, which Wrangler files have no field for.
    addresses: [...ofType(triggerList, 'email'), ...ofType(triggerList, 'connect')].map((trigger) => ({ name: JSON.stringify(trigger) })),
  };
}

/** Marks an object with a spread that could not be read: any key may be missing or replaced. */
const PARTIAL = '\0partial';

type Scope = ReadonlyMap<string, unknown>;

/** A function the config is written as, kept until its context is given. */
class Deferred {
  constructor(
    readonly node: ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration,
    readonly scope: Scope,
  ) {}
}

/** The context the config's functions get: only `mode` and `isPreview` can be read from it. */
const CONTEXT = { mode: '', isPreview: false } as const;

/**
 * How deep a config may nest before Stacki says it cannot tell. Not a limit on the site: its config still builds and
 * production still publishes; only this reading of it stops, well before the stack would. Real configs nest under 20.
 */
const READER_LIMITS = { depthMax: 500 } as const satisfies Record<string, number>;

class Reader {
  /** Every mode the file compares with, found while reading: each is an environment it has settings for. */
  readonly modes = new Set<string>();
  private readonly reading = new Set<string>();
  private depth = 0;

  constructor(
    private readonly file: ts.SourceFile,
    private readonly mode: string,
  ) {}

  /** Calls a function with the build's context, as Cloudflare does; anything else is already its value. */
  settle(value: unknown): unknown {
    return value instanceof Deferred ? this.call(value) : value;
  }

  value(node: ts.Expression, scope: Scope): unknown {
    if (this.depth > READER_LIMITS.depthMax) {
      return UNKNOWN;
    }
    this.depth += 1;
    try {
      return this.expression(node, scope);
    } finally {
      this.depth -= 1;
    }
  }

  private expression(node: ts.Expression, scope: Scope): unknown {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) {
      return this.value(node.expression, scope);
    }
    if (ts.isStringLiteralLike(node)) {
      return node.text;
    }
    if (ts.isNumericLiteral(node)) {
      return Number(node.text);
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
      return node.kind === ts.SyntaxKind.TrueKeyword;
    }
    if (ts.isIdentifier(node)) {
      return this.named(node.text, scope);
    }
    if (ts.isObjectLiteralExpression(node)) {
      return this.object(node, scope);
    }
    if (ts.isArrayLiteralExpression(node)) {
      return this.array(node, scope);
    }
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      return new Deferred(node, scope);
    }
    if (ts.isCallExpression(node)) {
      return this.helper(node, scope);
    }
    if (ts.isPropertyAccessExpression(node)) {
      const owner = this.value(node.expression, scope);
      const property = owner === UNKNOWN ? undefined : toRecord(owner);
      return property === undefined || PARTIAL in property ? UNKNOWN : property[node.name.text];
    }
    if (ts.isConditionalExpression(node)) {
      const chosen = this.condition(node.condition, scope);
      return chosen === undefined ? this.unknownBranches([node.whenTrue, node.whenFalse], scope) : this.value(chosen ? node.whenTrue : node.whenFalse, scope);
    }
    return UNKNOWN;
  }

  /** A choice that cannot be made still names modes inside its branches, so they are read before giving up. */
  private unknownBranches(branches: readonly ts.Expression[], scope: Scope): typeof UNKNOWN {
    branches.forEach((branch) => this.value(branch, scope));
    return UNKNOWN;
  }

  private named(name: string, scope: Scope): unknown {
    if (name === 'undefined') {
      return undefined;
    }
    if (scope.has(name)) {
      return scope.get(name);
    }
    if (this.reading.has(name)) {
      return UNKNOWN;
    }
    this.reading.add(name);
    try {
      for (const statement of this.file.statements) {
        if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) {
          return new Deferred(statement, new Map());
        }
        if (ts.isVariableStatement(statement)) {
          const constant = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
          const declared = statement.declarationList.declarations.find((each) => ts.isIdentifier(each.name) && each.name.text === name);
          if (declared !== undefined) {
            return constant && declared.initializer !== undefined ? this.value(declared.initializer, new Map()) : UNKNOWN;
          }
        }
      }
      return UNKNOWN;
    } finally {
      this.reading.delete(name);
    }
  }

  private object(node: ts.ObjectLiteralExpression, scope: Scope): Table {
    const fields: Record<string, unknown> = {};
    for (const property of node.properties) {
      if (ts.isSpreadAssignment(property)) {
        const value = this.value(property.expression, scope);
        const spread = value === undefined || value === false ? {} : value === UNKNOWN ? undefined : toRecord(value);
        Object.assign(fields, spread ?? { [PARTIAL]: true });
      } else if (ts.isShorthandPropertyAssignment(property)) {
        fields[property.name.text] = this.named(property.name.text, scope);
      } else {
        const name = property.name;
        if (ts.isPropertyAssignment(property) && !ts.isComputedPropertyName(name)) {
          fields[ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name) ? name.text : name.getText(this.file)] = this.value(
            property.initializer,
            scope,
          );
        } else {
          fields[PARTIAL] = true;
        }
      }
    }
    return fields;
  }

  private array(node: ts.ArrayLiteralExpression, scope: Scope): readonly unknown[] {
    return node.elements.flatMap((element) => {
      if (ts.isSpreadElement(element)) {
        const spread = toArray(this.value(element.expression, scope));
        return spread ?? [UNKNOWN];
      }
      return [this.value(element, scope)];
    });
  }

  /** `defineConfig(x)` and `defineWorker(x)` are `x`; `triggers.queue({ … })` is `{ type: 'queue', … }`. */
  private helper(node: ts.CallExpression, scope: Scope): unknown {
    const [first] = node.arguments;
    const callee = node.expression;
    if (ts.isIdentifier(callee)) {
      const known = callee.text === 'defineConfig' || callee.text === 'defineWorker' || callee.text === 'defineContainer';
      return known && first !== undefined ? this.value(first, scope) : UNKNOWN;
    }
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
      if (['bindings', 'triggers', 'exports'].includes(callee.expression.text)) {
        const options = first === undefined ? {} : this.value(first, scope);
        const table = toRecord(options);
        return { ...(table ?? { value: options }), type: callee.name.text };
      }
    }
    return UNKNOWN;
  }

  private call({ node, scope }: Deferred): unknown {
    const context = { ...CONTEXT, mode: this.mode };
    const local = new Map(scope);
    const parameter = node.parameters[0]?.name;
    if (parameter !== undefined) {
      if (ts.isIdentifier(parameter)) {
        local.set(parameter.text, context);
      } else if (ts.isObjectBindingPattern(parameter)) {
        for (const element of parameter.elements) {
          const from = element.propertyName ?? element.name;
          if (ts.isIdentifier(element.name) && ts.isIdentifier(from)) {
            local.set(element.name.text, from.text === 'mode' ? context.mode : from.text === 'isPreview' ? context.isPreview : UNKNOWN);
          }
        }
      }
    }
    if (node.body === undefined) {
      return UNKNOWN;
    }
    if (!ts.isBlock(node.body)) {
      return this.settle(this.value(node.body, local));
    }
    const ended = this.statements(node.body.statements, local);
    return ended.kind === 'returned' ? this.settle(ended.value) : UNKNOWN;
  }

  /** Runs what a config function is made of: constants, `if`, `switch` and `return`. Anything else is unknown. */
  private statements(statements: readonly ts.Statement[], scope: Map<string, unknown>): Ended {
    let lost = false;
    for (const statement of statements) {
      const ended = this.statement(statement, scope);
      if (ended.kind === 'lost') {
        // The answer is gone, but what follows can still name modes, and a mode left out would look like one the site lacks.
        lost = true;
      } else if (ended.kind !== 'goes-on') {
        return lost ? LOST : ended;
      }
    }
    return lost ? LOST : GOES_ON;
  }

  private statement(statement: ts.Statement, scope: Map<string, unknown>): Ended {
    if (this.depth > READER_LIMITS.depthMax) {
      return LOST;
    }
    this.depth += 1;
    try {
      return this.run(statement, scope);
    } finally {
      this.depth -= 1;
    }
  }

  private run(statement: ts.Statement, scope: Map<string, unknown>): Ended {
    if (ts.isReturnStatement(statement)) {
      return { kind: 'returned', value: statement.expression === undefined ? undefined : this.value(statement.expression, scope) };
    }
    if (ts.isBlock(statement)) {
      return this.statements(statement.statements, new Map(scope));
    }
    if (ts.isBreakStatement(statement)) {
      return { kind: 'left' };
    }
    if (ts.isVariableStatement(statement)) {
      const constant = (statement.declarationList.flags & ts.NodeFlags.Const) !== 0;
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          scope.set(declaration.name.text, constant && declaration.initializer !== undefined ? this.value(declaration.initializer, scope) : UNKNOWN);
        }
      }
      return GOES_ON;
    }
    if (ts.isIfStatement(statement)) {
      const chosen = this.condition(statement.expression, scope);
      if (chosen === undefined) {
        this.statement(statement.thenStatement, new Map(scope));
        if (statement.elseStatement !== undefined) {
          this.statement(statement.elseStatement, new Map(scope));
        }
        return LOST;
      }
      const branch = chosen ? statement.thenStatement : statement.elseStatement;
      return branch === undefined ? GOES_ON : this.statement(branch, scope);
    }
    if (ts.isSwitchStatement(statement)) {
      return this.switched(statement, scope);
    }
    return LOST;
  }

  private switched(statement: ts.SwitchStatement, scope: Map<string, unknown>): Ended {
    const subject = this.value(statement.expression, scope);
    const clauses = statement.caseBlock.clauses;
    const labels = clauses.map((clause) => (ts.isCaseClause(clause) ? this.value(clause.expression, scope) : undefined));
    if (subject === this.mode) {
      labels.forEach((label) => this.compared(label));
    }
    if (subject === UNKNOWN || labels.includes(UNKNOWN)) {
      clauses.forEach((clause) => this.statements([...clause.statements], new Map(scope)));
      return LOST;
    }
    const matched = labels.findIndex((label, index) => clauses[index] !== undefined && ts.isCaseClause(clauses[index]) && label === subject);
    const start = matched === -1 ? clauses.findIndex((clause) => ts.isDefaultClause(clause)) : matched;
    if (start === -1) {
      return GOES_ON;
    }
    const ended = this.statements(
      clauses.slice(start).flatMap((clause) => [...clause.statements]),
      new Map(scope),
    );
    return ended.kind === 'left' ? GOES_ON : ended;
  }

  /** Whether a condition holds; undefined when it cannot be told. */
  private condition(node: ts.Expression, scope: Scope): boolean | undefined {
    if (this.depth > READER_LIMITS.depthMax) {
      return undefined;
    }
    this.depth += 1;
    try {
      return this.holds(node, scope);
    } finally {
      this.depth -= 1;
    }
  }

  private holds(node: ts.Expression, scope: Scope): boolean | undefined {
    if (ts.isParenthesizedExpression(node)) {
      return this.condition(node.expression, scope);
    }
    if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
      const inner = this.condition(node.operand, scope);
      return inner === undefined ? undefined : !inner;
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.AmpersandAmpersandToken) {
        const left = this.condition(node.left, scope);
        const right = this.condition(node.right, scope);
        if (left === undefined || right === undefined) {
          return undefined;
        }
        return operator === ts.SyntaxKind.BarBarToken ? left || right : left && right;
      }
      const same = operator === ts.SyntaxKind.EqualsEqualsEqualsToken || operator === ts.SyntaxKind.EqualsEqualsToken;
      const different = operator === ts.SyntaxKind.ExclamationEqualsEqualsToken || operator === ts.SyntaxKind.ExclamationEqualsToken;
      if (!same && !different) {
        return undefined;
      }
      const left = this.value(node.left, scope);
      const right = this.value(node.right, scope);
      if (left === UNKNOWN || right === UNKNOWN) {
        return undefined;
      }
      this.comparedWithMode(node.left, right, scope);
      this.comparedWithMode(node.right, left, scope);
      return same ? left === right : left !== right;
    }
    const value = this.value(node, scope);
    return typeof value === 'boolean' ? value : undefined;
  }

  private comparedWithMode(side: ts.Expression, other: unknown, scope: Scope): void {
    if (!ts.isStringLiteralLike(side) && this.value(side, scope) === this.mode) {
      this.compared(other);
    }
  }

  private compared(label: unknown): void {
    if (typeof label === 'string') {
      this.modes.add(label);
    }
  }
}

/** `lost`: something the reader does not follow, so what the function answers cannot be told. */
type Ended = { readonly kind: 'goes-on' } | { readonly kind: 'left' } | { readonly kind: 'lost' } | { readonly kind: 'returned'; readonly value: unknown };

const GOES_ON: Ended = { kind: 'goes-on' };
const LOST: Ended = { kind: 'lost' };
