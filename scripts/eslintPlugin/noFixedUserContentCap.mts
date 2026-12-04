// AGENTS.md Non-negotiable 11: Stacki works with any size page, project, file,
// collection, tree or stylesheet, so code never rejects or truncates user
// content because it exceeds a fixed count or size. This rule finds the shape
// such a cap takes: an `assert(...)`, or an `if` that returns, throws or
// breaks, whose condition compares an index, a count or a `.length` against a
// fixed number — a numeric literal, a `*Max` member of a limits object
// (`LIMITS.treeDepthMax`, `PASTE_LIMITS.nodesMax`) or a `*_MAX` constant.
//
// A bound that is the platform's own ceiling (the longest string, the longest
// array, the largest safe integer) is no cap, so it passes: written as
// `PLATFORM_LIMITS.…`, or any constant whose value the type checker reads as
// one of those numbers. Every other fixed bound in the user-content folders is
// either converted (a bound derived from the input) or listed, with the
// outside-world reason that allows it, in the allowlist passed as the rule's
// option (test/helpers/userContentCapAllowlist.json). Small literals (below
// LITERAL_MIN) are structural — a tuple's arity, an offset — and pass.
//
// This file imports types only, so Studio's ESLint config can load the
// vendored copy (studio/scripts/shared-source.json) without the rest of the
// plugin.

import type { TSESLint, TSESTree } from '@typescript-eslint/utils';
import type ts from 'typescript';

/**
 * One fixed bound the rule allows. `outside-world`: a limit the outside world imposes (a platform maximum, a
 * third-party service, untrusted input), kept with its reason. `pending`: a cap on user content found when rule 11
 * was adopted and not yet converted, listed so that no new one can join it; each is removed as it is converted.
 */
export interface UserContentCapException {
  readonly kind: 'outside-world' | 'pending';
  /** The bound as written: `PASTE_LIMITS.depthMax`, `ROWS_MAX`, or a literal such as `512`. */
  readonly bound: string;
  /** Repository-relative files it is allowed in; every file when absent. A literal always names its files. */
  readonly files?: readonly string[];
  readonly reason: string;
}

export interface UserContentCapOptions {
  readonly exceptions: readonly UserContentCapException[];
}

// The platform's ceilings (shared/core/limits.ts PLATFORM_LIMITS): a bound at one of these never caps content.
const PLATFORM_CEILINGS: ReadonlySet<number> = new Set([2 ** 29 - 24, 2 ** 32 - 1, Number.MAX_SAFE_INTEGER]);
// Literals below this are structural (arity, offsets, small fixed sets), not sizes of content.
const LITERAL_MIN = 16;
const COMPARISONS: ReadonlySet<string> = new Set(['<', '<=', '>', '>=']);
// Words that name a position or a quantity of something.
const QUANTITY_WORDS: ReadonlySet<string> = new Set([
  'bytes',
  'chars',
  'children',
  'count',
  'depth',
  'entries',
  'files',
  'index',
  'items',
  'length',
  'level',
  'lines',
  'nodes',
  'rows',
  'rules',
  'size',
  'step',
  'steps',
  'total',
  'visited',
]);
const WORD_PATTERN = /[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g;
// Conditions are walked through `!`, `&&`, `||` and parentheses; deeper nesting than this is not a guard's shape.
const CONDITION_DEPTH_MAX = 16;

const MESSAGE =
  "'{{bound}}' is a fixed cap on user content (AGENTS.md rule 11): derive the bound from the input (the nodes, entries or " +
  'characters it was given) and make large inputs fast. A limit the outside world imposes (a platform maximum, a ' +
  'third-party service, untrusted input) goes in test/helpers/userContentCapAllowlist.json with its reason.';

export const noFixedUserContentCap: TSESLint.RuleModule<'fixedCap', [UserContentCapOptions]> = {
  meta: {
    type: 'problem',
    docs: { description: 'No fixed count or size cap on user content (AGENTS.md rule 11).' },
    messages: { fixedCap: MESSAGE },
    schema: [
      {
        type: 'object',
        properties: {
          exceptions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                kind: { type: 'string', enum: ['outside-world', 'pending'] },
                bound: { type: 'string' },
                files: { type: 'array', items: { type: 'string' } },
                reason: { type: 'string' },
              },
              required: ['kind', 'bound', 'reason'],
              additionalProperties: false,
            },
          },
        },
        required: ['exceptions'],
        additionalProperties: false,
      },
    ],
  },
  defaultOptions: [{ exceptions: [] }],
  create(context) {
    const options = context.options[0];
    const exceptions = options === undefined ? [] : options.exceptions;
    const file = relativeFile(context.filename, context.cwd);
    const services = context.sourceCode.parserServices;

    function check(condition: TSESTree.Expression): void {
      for (const comparison of comparisonsIn(condition)) {
        const bound = capBound(comparison);
        if (bound === undefined) {
          continue;
        }
        const text = context.sourceCode.getText(bound);
        // `LIMITS.x + 1` is at a ceiling when `LIMITS.x` is.
        const term = bound.type === 'BinaryExpression' && bound.left.type !== 'PrivateIdentifier' ? bound.left : bound;
        if (isPlatformCeiling(term, context.sourceCode.getText(term), services)) {
          continue;
        }
        if (allowed(exceptions, text, file)) {
          continue;
        }
        context.report({ node: bound, messageId: 'fixedCap', data: { bound: text } });
      }
    }

    return {
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'assert') {
          const condition = node.arguments[0];
          if (condition !== undefined && condition.type !== 'SpreadElement') {
            check(condition);
          }
        }
      },
      IfStatement(node) {
        if (exits(node.consequent)) {
          check(node.test);
        }
      },
    };
  },
};

// The comparisons a guard's condition makes, through `!`, `&&`, `||` and parentheses.
function comparisonsIn(condition: TSESTree.Expression): readonly TSESTree.BinaryExpression[] {
  const found: TSESTree.BinaryExpression[] = [];
  const pending: { readonly node: TSESTree.Node; readonly depth: number }[] = [{ node: condition, depth: 0 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const { node, depth } = next;
    if (depth < CONDITION_DEPTH_MAX) {
      if (node.type === 'BinaryExpression') {
        if (COMPARISONS.has(node.operator)) {
          found.push(node);
        }
      } else if (node.type === 'LogicalExpression') {
        pending.push({ node: node.left, depth: depth + 1 }, { node: node.right, depth: depth + 1 });
      } else if (node.type === 'UnaryExpression') {
        pending.push({ node: node.argument, depth: depth + 1 });
      }
    }
  }
  return found;
}

// The fixed side of a comparison whose other side is a position or a quantity; undefined when it is not that shape.
function capBound(comparison: TSESTree.BinaryExpression): TSESTree.Node | undefined {
  const left = comparison.left;
  const right = comparison.right;
  if (left.type === 'PrivateIdentifier') {
    return undefined;
  }
  if (isQuantity(left)) {
    if (isFixedBound(right)) {
      return right;
    }
  }
  if (isQuantity(right)) {
    if (isFixedBound(left)) {
      return left;
    }
  }
  return undefined;
}

function isQuantity(node: TSESTree.Node): boolean {
  // `depth + 1 > LIMITS.…` checks the quantity about to be reached, and `count()` reads one: look one level in.
  const inner = node.type === 'BinaryExpression' && node.left.type !== 'PrivateIdentifier' ? node.left : node;
  const target = inner.type === 'CallExpression' ? inner.callee : inner;
  if (target.type === 'Identifier') {
    return namesQuantity(target.name);
  }
  if (target.type === 'MemberExpression') {
    if (target.property.type === 'Identifier') {
      return namesQuantity(target.property.name);
    }
  }
  return false;
}

function namesQuantity(name: string): boolean {
  const words = Array.from(name.matchAll(WORD_PATTERN), (match) => match[0].toLowerCase());
  return words.some((word) => QUANTITY_WORDS.has(word));
}

function isFixedBound(node: TSESTree.Node): boolean {
  // `LIMITS.x + 1`, `LIMITS.x * 4`: a bound derived from a fixed one is still fixed. One level in, no further.
  if (node.type === 'BinaryExpression') {
    return node.left.type !== 'PrivateIdentifier' && isFixedTerm(node.left);
  }
  return isFixedTerm(node);
}

function isFixedTerm(node: TSESTree.Node): boolean {
  if (node.type === 'Literal') {
    return typeof node.value === 'number' && node.value >= LITERAL_MIN;
  }
  if (node.type === 'Identifier') {
    return /_MAX$/.test(node.name);
  }
  if (node.type === 'MemberExpression') {
    if (node.object.type === 'Identifier') {
      if (node.property.type === 'Identifier') {
        return /(?:^|_)LIMITS$/.test(node.object.name) && /Max$/.test(node.property.name);
      }
    }
  }
  return false;
}

function isPlatformCeiling(bound: TSESTree.Node, text: string, services: TSESLint.SourceCode['parserServices']): boolean {
  if (isCeilingText(text)) {
    return true;
  }
  if (bound.type === 'Literal') {
    return typeof bound.value === 'number' && PLATFORM_CEILINGS.has(bound.value);
  }
  const program = services?.program;
  const map = services?.esTreeNodeToTSNodeMap;
  if (program === undefined || program === null || map === undefined) {
    return false;
  }
  // A constant's value as written where it is declared, followed through the names it is set from:
  // `LIMITS.treeNodesMax` is `PLATFORM_LIMITS.arrayLengthMax`. Arithmetic loses literal types, so the
  // declarations are read, not the types.
  const checker = program.getTypeChecker();
  let node: ts.Node | undefined = map.get(bound);
  for (let hop = 0; node !== undefined && hop < DECLARATION_HOPS_MAX; hop += 1) {
    const named = memberNode(node, 'name') ?? node;
    let symbol = checker.getSymbolAtLocation(named);
    if (symbol !== undefined && (symbol.flags & SYMBOL_ALIAS) !== 0) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol?.valueDeclaration;
    const initializer = declaration === undefined ? undefined : memberNode(declaration, 'initializer');
    if (initializer === undefined) {
      return false;
    }
    if (isCeilingText(initializer.getText())) {
      return true;
    }
    node = initializer;
  }
  return false;
}

// A node's `name` or `initializer`, where it has one. Read by key because the rule imports TypeScript's types only,
// not its kind tests.
function memberNode(node: ts.Node, key: 'initializer' | 'name'): ts.Node | undefined {
  const value: unknown = Reflect.get(node, key);
  return isTSNode(value) ? value : undefined;
}

function isTSNode(value: unknown): value is ts.Node {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return 'kind' in value && typeof value.kind === 'number' && 'getText' in value && typeof value.getText === 'function';
}

// The flag TypeScript sets on an imported name (ts.SymbolFlags.Alias).
const SYMBOL_ALIAS = 2_097_152;
// Names one bound may be set from before its value: `X.a` is `Y.b` is `PLATFORM_LIMITS.c`.
const DECLARATION_HOPS_MAX = 6;
// The platform's ceilings as they are written (shared/core/limits.ts).
const CEILING_TEXTS: ReadonlySet<string> = new Set(['2**29-24', '2**32-1', 'Number.MAX_SAFE_INTEGER']);

function isCeilingText(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  return compact.startsWith('PLATFORM_LIMITS.') || CEILING_TEXTS.has(compact);
}

function allowed(exceptions: readonly UserContentCapException[], text: string, file: string): boolean {
  return exceptions.some((exception) => {
    if (exception.bound !== text) {
      return false;
    }
    return exception.files === undefined || exception.files.includes(file);
  });
}

// Whether a branch leaves the function or loop: a return, a throw or a break, alone or first in its block.
function exits(statement: TSESTree.Statement): boolean {
  const first = statement.type === 'BlockStatement' ? statement.body[0] : statement;
  if (first === undefined) {
    return false;
  }
  return first.type === 'ReturnStatement' || first.type === 'ThrowStatement' || first.type === 'BreakStatement';
}

function relativeFile(filename: string, cwd: string): string {
  const normalized = filename.replaceAll('\\', '/');
  const root = cwd.replaceAll('\\', '/').replace(/\/?$/, '/');
  return normalized.startsWith(root) ? normalized.slice(root.length) : normalized;
}
