// Markup a function draws where the template calls it: `{(() => { const x = …; return <p>{x}</p>; })()}`, an
// `async` one, a `function () { … }` one, a `.then((data) => { … })` callback, and the same after `cond &&`. In
// Astro a template's braces hold an expression, so statements live only in such a function body (templateCode.ts).
//
// JavaScript owns the function. This finds only the markup it returns, each piece a hole in the person's code: a
// root returned as it is (`return <p/>`, `return (<><a/><b/></>)`, siblings side by side), or a returned expression
// that is itself markup the template parser models (a loop, a condition, another such function), which it parses as
// a node of its own. Everything around the holes is kept verbatim, so statements, early returns, comments and types
// are never written by anyone but the person.
//
// A piece of markup anywhere else (in a declaration, pushed in a `for`, inside a nested callback) renders some other
// number of times than once, or not where the function stands, so it cannot be a row of its own: the whole
// expression stays code. Nothing here runs the code.
import ts from 'typescript';
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { TEMPLATE_CODE_LIMITS } from '../../shared/page/templateCodeTypes';
import { isJsxRoot, mapDiagnosticsAccepted, mapSourceFile, siblingRun, unwrapExpression } from './astroMapSyntax';

/** `markup`: one root, parsed as markup. `expression`: a returned expression holding markup, parsed as a template expression. */
export type FunctionHoleKind = 'markup' | 'expression';

export interface FunctionHole {
  /** Where the hole lies in the source that was read (UTF-16 offsets). */
  readonly start: number;
  readonly end: number;
  readonly kind: FunctionHoleKind;
}

export interface FunctionSyntax {
  /** In source order, disjoint, at least one. */
  readonly holes: readonly FunctionHole[];
}

type FunctionLike = ts.ArrowFunction | ts.FunctionExpression;

type Span = { readonly start: number; readonly end: number };

/**
 * The markup holes of `source`, a template expression without its braces, or undefined when it calls no function
 * that returns markup, or holds markup that is not returned by one. Never throws for any text.
 */
export function readFunctionSyntax(source: string): FunctionSyntax | undefined {
  if (source.length > TEMPLATE_CODE_LIMITS.sourceCharsMax) {
    return undefined;
  }
  // Cheap tests first: no markup, or no function, is no such expression.
  if (!source.includes('<')) {
    return undefined;
  }
  if (!/=>|\bfunction\b/.test(source)) {
    return undefined;
  }
  const syntax = mapSourceFile(source);
  if (syntax === undefined) {
    return undefined;
  }
  const statement = syntax.statements[0];
  if (syntax.statements.length !== 1 || statement === undefined || !ts.isExpressionStatement(statement)) {
    return undefined;
  }
  const hosts = hostFunctions(statement.expression);
  if (hosts === undefined || hosts.length === 0) {
    return undefined;
  }
  const holes: FunctionHole[] = [];
  const runs: Span[] = [];
  for (const host of hosts) {
    const found = hostHoles(host, syntax, runs);
    if (found === undefined) {
      return undefined;
    }
    holes.push(...found);
    if (holes.length > TEMPLATE_CODE_LIMITS.markupRootsMax) {
      return undefined;
    }
  }
  if (holes.length === 0) {
    return undefined;
  }
  holes.sort((left, right) => left.start - right.start);
  for (let index = 1; index < holes.length; index++) {
    const previous = holes[index - 1];
    const hole = holes[index];
    assert(previous !== undefined, 'readFunctionSyntax: the previous hole is in bounds');
    assert(hole !== undefined, 'readFunctionSyntax: the hole is in bounds');
    assert(previous.end <= hole.start, 'readFunctionSyntax: holes never overlap');
  }
  if (!markupCovered(statement.expression, holes, syntax)) {
    return undefined;
  }
  // TypeScript owns the code; a diagnostic outside the markup is code the page cannot build either.
  if (!mapDiagnosticsAccepted(syntax, holes, runs)) {
    return undefined;
  }
  return { holes };
}

// The functions the expression calls where it stands, outside any other function: `(() => { … })()`, `(function ()
// { … })()`, and the first argument of `.then(…)`. Undefined for a generator, whose `yield` this does not model.
function hostFunctions(expression: ts.Expression): readonly FunctionLike[] | undefined {
  const hosts: FunctionLike[] = [];
  const pending: ts.Node[] = [expression];
  for (let index = 0; index < pending.length; index++) {
    if (index >= TEMPLATE_CODE_LIMITS.nodesVisitedMax) {
      return undefined;
    }
    const node = pending[index];
    assert(node !== undefined, 'hostFunctions: the traversal index is in bounds');
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
      if (ts.isFunctionExpression(node) && node.asteriskToken !== undefined) {
        return undefined;
      }
      if (calledWhereWritten(node)) {
        hosts.push(node);
      }
      continue; // A function's body is its own: a host's is read by hostHoles, any other's holds no row.
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return hosts;
}

// `(function)()` or `x.then(callback)`: the function runs once, where the expression stands, and what it returns is drawn there.
function calledWhereWritten(written: FunctionLike): boolean {
  let outer: ts.Node = written;
  for (let depth = 0; depth <= LIMITS.treeDepthMax && ts.isParenthesizedExpression(outer.parent); depth++) {
    outer = outer.parent;
  }
  const call = outer.parent;
  if (!ts.isCallExpression(call)) {
    return false;
  }
  if (call.expression === outer) {
    return true;
  }
  if (call.arguments[0] !== outer) {
    return false;
  }
  return ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === 'then';
}

// The holes of one host: its concise body, or the expression of each `return` its own body runs (a `return` inside
// a nested function or class is that one's).
function hostHoles(host: FunctionLike, syntax: ts.SourceFile, runs: Span[]): readonly FunctionHole[] | undefined {
  const body = host.body;
  if (!ts.isBlock(body)) {
    return returnHoles(body, syntax, runs);
  }
  const holes: FunctionHole[] = [];
  const pending: ts.Node[] = [body];
  for (let index = 0; index < pending.length; index++) {
    if (index >= TEMPLATE_CODE_LIMITS.nodesVisitedMax) {
      return undefined;
    }
    const node = pending[index];
    assert(node !== undefined, 'hostHoles: the traversal index is in bounds');
    if (ts.isReturnStatement(node)) {
      if (node.expression !== undefined) {
        holes.push(...returnHoles(node.expression, syntax, runs));
      }
      continue;
    }
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) {
      continue;
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return holes;
}

// What one return hands back: a root, roots side by side, an expression holding markup, or none (`return null`).
function returnHoles(returned: ts.Expression, syntax: ts.SourceFile, runs: Span[]): readonly FunctionHole[] {
  const expression = unwrapExpression(returned);
  if (isJsxRoot(expression)) {
    return [{ ...spanOf(expression, syntax), kind: 'markup' }];
  }
  const run = siblingRun(expression);
  if (run !== undefined) {
    runs.push(spanOf(expression, syntax));
    return run.map((root) => ({ ...spanOf(root, syntax), kind: 'markup' }));
  }
  if (!holdsMarkup(expression)) {
    return [];
  }
  return [{ ...spanOf(expression, syntax), kind: 'expression' }];
}

function holdsMarkup(root: ts.Node): boolean {
  const pending: ts.Node[] = [root];
  for (let index = 0; index < pending.length && index < TEMPLATE_CODE_LIMITS.nodesVisitedMax; index++) {
    const node = pending[index];
    assert(node !== undefined, 'holdsMarkup: the traversal index is in bounds');
    if (isJsxRoot(node)) {
      return true;
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return pending.length >= TEMPLATE_CODE_LIMITS.nodesVisitedMax; // Past the bound, assume it does: the caller refuses.
}

// Every outermost piece of markup lies in a hole.
function markupCovered(expression: ts.Expression, holes: readonly FunctionHole[], syntax: ts.SourceFile): boolean {
  const pending: ts.Node[] = [expression];
  for (let index = 0; index < pending.length; index++) {
    if (index >= TEMPLATE_CODE_LIMITS.nodesVisitedMax) {
      return false;
    }
    const node = pending[index];
    assert(node !== undefined, 'markupCovered: the traversal index is in bounds');
    if (isJsxRoot(node)) {
      const span = spanOf(node, syntax);
      if (!holes.some((hole) => hole.start <= span.start && span.end <= hole.end)) {
        return false;
      }
      continue;
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return true;
}

// Offsets in the source as read: the file wraps it in one synthetic parenthesis (mapSourceFile).
function spanOf(node: ts.Node, syntax: ts.SourceFile): Span {
  const start = node.getStart(syntax) - 1;
  const end = node.end - 1;
  assert(start >= 0, 'spanOf: a node starts after the synthetic parenthesis');
  assert(start < end, 'spanOf: a node covers some text');
  return { start, end };
}
