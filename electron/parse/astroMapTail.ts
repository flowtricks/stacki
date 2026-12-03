// A loop followed by array steps that leave each rendered item as it is: `tokens.map(…).flatMap((n) => [n, " "])`.
// The syntax tree says where the `.map(…)` call ends; shared/page/loopTail.ts says whether what follows is a step
// it knows. Only then is the expression split: the call is read as an ordinary loop and the rest is kept on it,
// byte for byte, as MapNode.tail. Anything else returns undefined, and the expression is read as it was before.
import ts from 'typescript';
import { assert } from '../../shared/core/assert';
import { LOOP_TAIL_LIMITS, readLoopTail, readLoopTailStep } from '../../shared/page/loopTail';
import { mapSourceFile, unwrapExpression } from './astroMapSyntax';

export interface MapTailSplit {
  /** The `.map(…)` call, from the start of the expression to its closing parenthesis. */
  readonly core: string;
  /** Everything after it, as written. */
  readonly tail: string;
}

/** `source` split into its loop and the steps after it, or undefined when it is not that shape. */
export function splitMapTail(source: string): MapTailSplit | undefined {
  // A cheap refusal first: every tail this reads names one of these methods.
  if (!source.includes('flatMap')) {
    if (!source.includes('filter')) {
      return undefined;
    }
  }
  const syntax = mapSourceFile(source);
  if (syntax === undefined) {
    return undefined;
  }
  const statement = syntax.statements[0];
  if (statement === undefined || syntax.statements.length !== 1 || !ts.isExpressionStatement(statement)) {
    return undefined;
  }
  // The synthetic `(` mapSourceFile wraps the source in: offsets in the tree are one past the source's.
  let current = unwrapExpression(statement.expression);
  let steps = 0;
  for (let index = 0; index < LOOP_TAIL_LIMITS.stepsMax; index++) {
    const object = tailStepObject(current, source);
    if (object === undefined) {
      break;
    }
    current = object;
    steps += 1;
  }
  if (steps === 0) {
    return undefined;
  }
  if (!isLoopCall(current)) {
    return undefined;
  }
  const coreEnd = current.end - 1;
  assert(coreEnd > 0, 'A loop call has text');
  assert(coreEnd < source.length, 'A tail follows the loop call');
  const tail = source.slice(coreEnd);
  // The steps the tree found must be exactly the steps the shared reader knows, and nothing else.
  const read = readLoopTail(tail);
  if (read === undefined) {
    return undefined;
  }
  if (read.length !== steps) {
    return undefined;
  }
  return { core: source.slice(0, coreEnd), tail };
}

// The list a known step is called on, or undefined when `expression` is not a known step.
function tailStepObject(expression: ts.Expression, source: string): ts.Expression | undefined {
  if (!ts.isCallExpression(expression)) {
    return undefined;
  }
  const callee = expression.expression;
  if (!ts.isPropertyAccessExpression(callee)) {
    return undefined;
  }
  // Optional chaining (`?.flatMap`) is a different expression; the shared reader does not know it.
  if (callee.questionDotToken !== undefined) {
    return undefined;
  }
  const object = callee.expression;
  const stepText = source.slice(object.end - 1, expression.end - 1);
  const step = readLoopTailStep(stepText);
  if (step === undefined) {
    return undefined;
  }
  if (step.code.length !== stepText.length) {
    return undefined;
  }
  return unwrapExpression(object) === object ? object : undefined;
}

// `list.map(callback)` or `list.flatMap(callback)`: the loop the steps follow.
function isLoopCall(expression: ts.Expression): boolean {
  if (!ts.isCallExpression(expression)) {
    return false;
  }
  const callee = expression.expression;
  if (!ts.isPropertyAccessExpression(callee)) {
    return false;
  }
  const name = callee.name.text;
  return name === 'map' || name === 'flatMap';
}
