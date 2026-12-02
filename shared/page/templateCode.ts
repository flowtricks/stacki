// The code a page runs inside its markup, where Astro allows it: in the body of a
// function the template calls. `{ … }` in a template holds an expression, so a
// `const` between two elements is not code at all (Astro prints it as words, and
// inside braces the page stops building); statements live only in a function
// body, as in a loop's callback, `items.map((item) => { const label = …; return
// <li>{label}</li>; })`, or a function called where it is written, `{(() => { … })()}`.
//
// This reads that code for the Navigator's Code row and the data picker: the
// statements that run before the function's markup, where they sit in the text,
// and the names they declare, with a kind where one costs nothing to see. It
// reads; it never writes. The callback itself stays the parser's (the loop's
// `body` or `bodyParts`), so the markup it returns stays the loop's children.
//
// Lezer parses here because it is already in the renderer and in Studio, reads
// TypeScript and JSX, and never throws (jsScope.ts says the same).

import { parser } from '@lezer/javascript';
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../core/assert';

const templateParser = parser.configure({ dialect: 'ts jsx' });

/** The bounds of one read. Past any of them the code is not offered as a row: the expression stays as it is. */
export const TEMPLATE_CODE_LIMITS = {
  /** A loop or expression longer than this is not read. A whole page is far smaller than this in practice. */
  sourceCharsMax: 64_000,
  /** Syntax nodes looked at while finding the function and its markup. */
  nodesVisitedMax: 20_000,
  /** Statements in one function body. */
  statementsMax: 256,
  /** Names offered from one body. */
  namesMax: 64,
  /** An initializer kept beside its name, for the picker to show a literal's value. */
  valueCharsMax: 200,
  /** Reads remembered, by their text. */
  cacheEntriesMax: 256,
} as const satisfies Record<string, number>;

/** What a declared name holds, as far as the code says without running it. */
export type TemplateCodeKind = 'text' | 'number' | 'boolean' | 'list' | 'object' | 'value';

export interface TemplateCodeName {
  readonly name: string;
  readonly kind: TemplateCodeKind;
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

/** Which function to read: a loop's callback (the outermost `.map`/`.flatMap`), or the first one in an expression. */
export type TemplateCodeHost = 'loop' | 'expression';

/**
 * The code before the markup of the function in `source`, a template expression with its braces (`{…}`), or
 * undefined when it has none: a callback written as an expression, a body that starts with its markup, or
 * text past the limits. Never throws for any text.
 */
export function readTemplateCode(source: string, host: TemplateCodeHost): TemplateCode | undefined {
  if (source.length > TEMPLATE_CODE_LIMITS.sourceCharsMax) {
    return undefined;
  }
  // Nothing to parse without a statement body: the cheap test keeps plain loops and bindings free.
  if (!/=>\s*\{|\bfunction\b/.test(source)) {
    return undefined;
  }
  const key = `${host}\u0000${source}`;
  if (cache.has(key)) {
    return cache.get(key);
  }
  const read = readUncached(source, host);
  remember(key, read);
  assert(cache.size <= TEMPLATE_CODE_LIMITS.cacheEntriesMax, 'readTemplateCode: the cache is bounded');
  return read;
}

const cache = new Map<string, TemplateCode | undefined>();

function remember(key: string, read: TemplateCode | undefined): void {
  if (cache.size >= TEMPLATE_CODE_LIMITS.cacheEntriesMax) {
    const oldest = cache.keys().next();
    if (oldest.done !== true) {
      cache.delete(oldest.value);
    }
  }
  cache.set(key, read);
}

function readUncached(source: string, host: TemplateCodeHost): TemplateCode | undefined {
  // `{…}` is a block where a statement may stand; `(…)` is the expression the template means, at the same offsets.
  const text = source.startsWith('{') && source.endsWith('}') ? `(${source.slice(1, -1)})` : source;
  assert(text.length === source.length, 'readTemplateCode: offsets are those of the source');
  const tree = templateParser.parse(text);
  const body = host === 'loop' ? loopCallbackBody(tree.topNode, text) : firstFunctionBody(tree.topNode);
  if (body === undefined) {
    return undefined;
  }
  assert(body.name === 'Block', 'readTemplateCode: a function body with statements is a block');
  return bodyCode(body, text);
}

// The outermost `.map(…)` or `.flatMap(…)` call's callback body, when it is a block. A nested loop is a loop
// node of its own, with its own row, so only the outermost is this loop's.
function loopCallbackBody(top: SyntaxNode, text: string): SyntaxNode | undefined {
  const cursor = top.cursor();
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax; visited++) {
    if (cursor.name === 'CallExpression') {
      const call = cursor.node;
      const method = call.firstChild?.lastChild;
      if (call.firstChild?.name === 'MemberExpression' && method?.name === 'PropertyName') {
        const word = text.slice(method.from, method.to);
        if (word === 'map' || word === 'flatMap') {
          const callback = firstArgument(call);
          return callback === undefined ? undefined : blockBodyOf(callback);
        }
      }
    }
    if (!cursor.next()) {
      return undefined;
    }
  }
  return undefined;
}

// The first function with a statement body, in reading order: an IIFE's, a `.then(…)` callback's.
function firstFunctionBody(top: SyntaxNode): SyntaxNode | undefined {
  const cursor = top.cursor();
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax; visited++) {
    if (cursor.name === 'ArrowFunction' || cursor.name === 'FunctionExpression') {
      const body = blockBodyOf(cursor.node);
      if (body !== undefined) {
        return body;
      }
    }
    if (!cursor.next()) {
      return undefined;
    }
  }
  return undefined;
}

function firstArgument(call: SyntaxNode): SyntaxNode | undefined {
  const list = call.getChild('ArgList');
  let child = list?.firstChild ?? undefined;
  for (let index = 0; child !== undefined && index < TEMPLATE_CODE_LIMITS.statementsMax; index++) {
    if (child.name !== '(' && child.name !== ',' && child.name !== ')') {
      return child;
    }
    child = child.nextSibling ?? undefined;
  }
  return undefined;
}

function blockBodyOf(node: SyntaxNode): SyntaxNode | undefined {
  if (node.name !== 'ArrowFunction' && node.name !== 'FunctionExpression') {
    return undefined;
  }
  const body = node.lastChild;
  return body?.name === 'Block' ? body : undefined;
}

function bodyCode(body: SyntaxNode, text: string): TemplateCode | undefined {
  const statements = statementsOf(body);
  if (statements === undefined) {
    return undefined;
  }
  const markupAt = statements.findIndex((statement) => holdsMarkup(statement));
  if (markupAt <= 0) {
    return undefined; // No markup is not this row's to show, and markup first leaves no code before it.
  }
  const leading = statements.slice(0, markupAt);
  const first = leading[0];
  const last = leading[leading.length - 1];
  assert(first !== undefined, 'bodyCode: the code has a first statement');
  assert(last !== undefined, 'bodyCode: the code has a last statement');
  const marked = statements[markupAt];
  const around = markupAt !== statements.length - 1 || marked?.name !== 'ReturnStatement';
  return {
    code: text.slice(first.from, last.to),
    from: first.from,
    to: last.to,
    names: declaredNames(leading, text),
    shape: around ? 'around' : 'before',
  };
}

function statementsOf(body: SyntaxNode): readonly SyntaxNode[] | undefined {
  const statements: SyntaxNode[] = [];
  let child = body.firstChild;
  for (let index = 0; child !== null; index++) {
    if (index > TEMPLATE_CODE_LIMITS.statementsMax) {
      return undefined;
    }
    if (!PUNCTUATION_OR_COMMENT.has(child.name)) {
      statements.push(child);
    }
    child = child.nextSibling;
  }
  return statements;
}

const PUNCTUATION_OR_COMMENT: ReadonlySet<string> = new Set(['{', '}', 'LineComment', 'BlockComment']);

function holdsMarkup(statement: SyntaxNode): boolean {
  const cursor = statement.cursor();
  const end = statement.to;
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax; visited++) {
    if (cursor.from >= end && visited > 0) {
      return false;
    }
    if (cursor.name.startsWith('JSX')) {
      return true;
    }
    if (!cursor.next()) {
      return false;
    }
  }
  return true; // Past the bound the statement is not read as code before markup.
}

function declaredNames(statements: readonly SyntaxNode[], text: string): readonly TemplateCodeName[] {
  const names: TemplateCodeName[] = [];
  for (const statement of statements) {
    if (statement.name !== 'VariableDeclaration') {
      continue;
    }
    let child = statement.firstChild;
    for (let index = 0; child !== null && index < TEMPLATE_CODE_LIMITS.statementsMax; index++) {
      if (child.name === 'VariableDefinition') {
        names.push(simpleName(child, text));
      } else if (child.name === 'ObjectPattern' || child.name === 'ArrayPattern') {
        names.push(...patternNames(child, text));
      }
      child = child.nextSibling;
    }
  }
  const unique = names.filter((entry, index) => names.findIndex((other) => other.name === entry.name) === index);
  assert(unique.length <= names.length, 'declaredNames: duplicates are dropped, never added');
  return unique.slice(0, TEMPLATE_CODE_LIMITS.namesMax);
}

// `const label: string = item.title.toUpperCase()`: the name, and what its annotation or initializer says it holds.
function simpleName(definition: SyntaxNode, text: string): TemplateCodeName {
  const name = text.slice(definition.from, definition.to);
  assert(name.length > 0, 'simpleName: a declared name has text');
  const next = definition.nextSibling ?? undefined;
  const annotation = next?.name === 'TypeAnnotation' ? next : undefined;
  const equals = (annotation ?? definition).nextSibling ?? undefined;
  const initializer = equals?.name === 'Equals' ? (equals.nextSibling ?? undefined) : undefined;
  const kind = annotation === undefined ? undefined : annotatedKind(text.slice(annotation.from, annotation.to));
  const inferred = kind ?? (initializer === undefined ? 'value' : initializerKind(initializer, text));
  const value = initializer !== undefined && LITERALS.has(initializer.name) ? text.slice(initializer.from, initializer.to) : undefined;
  return value === undefined || value.length > TEMPLATE_CODE_LIMITS.valueCharsMax ? { name, kind: inferred } : { name, kind: inferred, value };
}

const LITERALS: ReadonlySet<string> = new Set(['String', 'Number', 'BooleanLiteral', 'ArrayExpression', 'ObjectExpression']);

// The names a destructuring binds, `{ title, slug: path }` and `[first, ...rest]`; what each holds is not cheap to see.
function patternNames(pattern: SyntaxNode, text: string): readonly TemplateCodeName[] {
  const names: TemplateCodeName[] = [];
  const cursor = pattern.cursor();
  const end = pattern.to;
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax && cursor.next(); visited++) {
    if (cursor.from >= end) {
      break;
    }
    if (cursor.name === 'VariableDefinition') {
      names.push({ name: text.slice(cursor.from, cursor.to), kind: 'value' });
    } else if (cursor.name === 'PatternProperty' && cursor.node.getChild('VariableDefinition') === null) {
      // `{ title }`: the key is the name. A default (`{ title = "" }`) still binds `title`.
      const key = cursor.node.getChild('PropertyName');
      if (key !== null) {
        names.push({ name: text.slice(key.from, key.to), kind: 'value' });
      }
    }
  }
  return names;
}

function annotatedKind(annotation: string): TemplateCodeKind | undefined {
  const type = annotation.replace(/^:\s*/, '').trim();
  if (/\[\]$|^(readonly\s+)?(Readonly)?Array</.test(type)) {
    return 'list';
  }
  return ANNOTATED_KINDS.get(type);
}

const ANNOTATED_KINDS: ReadonlyMap<string, TemplateCodeKind> = new Map<string, TemplateCodeKind>([
  ['string', 'text'],
  ['number', 'number'],
  ['boolean', 'boolean'],
]);

function initializerKind(initializer: SyntaxNode, text: string): TemplateCodeKind {
  switch (initializer.name) {
    case 'String':
    case 'TemplateString':
      return 'text';
    case 'Number':
      return 'number';
    case 'BooleanLiteral':
      return 'boolean';
    case 'ArrayExpression':
      return 'list';
    case 'ObjectExpression':
      return 'object';
    case 'MemberExpression':
      return memberName(initializer, text) === 'length' ? 'number' : 'value';
    case 'CallExpression': {
      const callee = initializer.firstChild;
      const method = callee?.name === 'MemberExpression' ? memberName(callee, text) : undefined;
      return method === undefined ? 'value' : (METHOD_KINDS.get(method) ?? 'value');
    }
    default:
      return 'value';
  }
}

function memberName(member: SyntaxNode, text: string): string | undefined {
  const property = member.lastChild;
  return property?.name === 'PropertyName' ? text.slice(property.from, property.to) : undefined;
}

// Methods whose result is the same kind whatever they are called on. A map, so `constructor` reads as no method. `slice` and `concat` are left out: both
// text and lists have them.
const METHOD_KINDS: ReadonlyMap<string, TemplateCodeKind> = new Map<string, TemplateCodeKind>([
  ['toUpperCase', 'text'],
  ['toLowerCase', 'text'],
  ['trim', 'text'],
  ['trimStart', 'text'],
  ['trimEnd', 'text'],
  ['padStart', 'text'],
  ['padEnd', 'text'],
  ['replace', 'text'],
  ['replaceAll', 'text'],
  ['join', 'text'],
  ['toFixed', 'text'],
  ['toLocaleDateString', 'text'],
  ['toLocaleString', 'text'],
  ['toISOString', 'text'],
  ['toString', 'text'],
  ['map', 'list'],
  ['filter', 'list'],
  ['flatMap', 'list'],
  ['split', 'list'],
  ['sort', 'list'],
  ['toSorted', 'list'],
  ['reverse', 'list'],
  ['entries', 'list'],
  ['keys', 'list'],
  ['values', 'list'],
  ['indexOf', 'number'],
  ['findIndex', 'number'],
  ['includes', 'boolean'],
  ['some', 'boolean'],
  ['every', 'boolean'],
  ['startsWith', 'boolean'],
  ['endsWith', 'boolean'],
]);
