// What templateCode.ts reads, without the parser that reads it: its bounds and the shapes of its answer. Modules
// that only carry an answer (the data picker, a loop's scope) import these, so the renderer's startup modules never
// pull Lezer in (test/renderer/app/viteModules.test.ts holds that graph to local modules).
import { PLATFORM_LIMITS } from '../core/limits';

/** The bounds of one read. Past any of them the code is not offered as a row: the expression stays as it is. */
export const TEMPLATE_CODE_LIMITS = {
  // The code is the user's own, so a loop or function of any size is read (AGENTS.md rule 11): the first five are the
  // platform's ceilings for a string or an array.
  sourceCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Syntax nodes looked at while finding the function and its markup. */
  nodesVisitedMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Statements in one function body. */
  statementsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Names offered from one body. */
  namesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Pieces of markup one function in the template returns, each a row of its own (`return <a/>` twice is two). */
  markupRootsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** An initializer kept beside its name, for the picker to show a literal's value; a longer one is not previewed. */
  valueCharsMax: 200,
  /** Reads remembered, by their text. */
  cacheEntriesMax: 256,
} as const satisfies Record<string, number>;

/** What a declared name holds, as far as the code says without running it. */
export type TemplateCodeKind = 'text' | 'number' | 'boolean' | 'list' | 'object' | 'value';

export interface TemplateCodeName {
  readonly name: string;
  readonly kind: TemplateCodeKind;
  /** The type it is written with (`const x: Foo`, `foo as Foo`, `satisfies Foo`), as written; cut to `valueCharsMax`. */
  readonly type?: string;
  /** The initializer as written, when it is a literal the picker can show; cut to `valueCharsMax`. */
  readonly value?: string;
}

/**
 * The statements before a function's markup. `before`: the body is that code and then one `return` of markup.
 * `around`: there is more code after or between the markup it returns (an early `return`, an `if` choosing
 * between two pieces of markup), which the Navigator says in its tooltip rather than drawing.
 */
export type TemplateCodeShape = 'before' | 'around';

export interface TemplateCode {
  /** The statements exactly as written. */
  readonly code: string;
  /** Where `code` lies in the text that was read (UTF-16 offsets). */
  readonly from: number;
  readonly to: number;
  readonly names: readonly TemplateCodeName[];
  readonly shape: TemplateCodeShape;
}

/**
 * Which function to read: a loop's callback (the outermost `.map`/`.flatMap`), or the first one in an expression.
 * `guarded-loop` is a loop's callback whose markup is returned through an early return, `if (!Block) return null;`
 * then `return <Block />` (CondNode.guard): the `if` is that condition's row, so the code stops before it.
 */
export type TemplateCodeHost = 'loop' | 'guarded-loop' | 'expression';
