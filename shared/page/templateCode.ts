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
import { TEMPLATE_CODE_LIMITS, type TemplateCode, type TemplateCodeHost, type TemplateCodeKind, type TemplateCodeName } from './templateCodeTypes';
import { readLoopTailStep } from './loopTail';

export {
  TEMPLATE_CODE_LIMITS,
  type TemplateCode,
  type TemplateCodeHost,
  type TemplateCodeKind,
  type TemplateCodeName,
  type TemplateCodeShape,
} from './templateCodeTypes';

const templateParser = parser.configure({ dialect: 'ts jsx' });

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

/**
 * Every name a function the template calls has in scope for the markup it returns: its parameters (`(({ title }) =>
 * …)(post)`, `.then((data) => …)`) and what its body declares at its top level, before or between its returns. In
 * `source`, a template expression with its braces, each function outside any other is read; a function inside one
 * is that one's. Empty for text past the limits, and for code the parser had to recover from. Never throws.
 */
export function readFunctionNames(source: string): readonly TemplateCodeName[] {
  if (source.length > TEMPLATE_CODE_LIMITS.sourceCharsMax) {
    return [];
  }
  if (!/=>|\bfunction\b/.test(source)) {
    return [];
  }
  const key = `names\u0000${source}`;
  const known = namesCache.get(key);
  if (known !== undefined) {
    return known;
  }
  const read = readFunctionNamesUncached(source);
  if (namesCache.size >= TEMPLATE_CODE_LIMITS.cacheEntriesMax) {
    const oldest = namesCache.keys().next();
    if (oldest.done !== true) {
      namesCache.delete(oldest.value);
    }
  }
  namesCache.set(key, read);
  assert(namesCache.size <= TEMPLATE_CODE_LIMITS.cacheEntriesMax, 'readFunctionNames: the cache is bounded');
  return read;
}

const namesCache = new Map<string, readonly TemplateCodeName[]>();

function readFunctionNamesUncached(source: string): readonly TemplateCodeName[] {
  const text = source.startsWith('{') && source.endsWith('}') ? `(${source.slice(1, -1)})` : source;
  assert(text.length === source.length, 'readFunctionNames: offsets are those of the source');
  const tree = templateParser.parse(text);
  const names: TemplateCodeName[] = [];
  const cursor = tree.topNode.cursor();
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax; visited++) {
    const isFunction = cursor.name === 'ArrowFunction' || cursor.name === 'FunctionExpression';
    if (isFunction && calledWhereWritten(cursor.node, text)) {
      const read = functionScopeNames(cursor.node, text);
      if (read === undefined) {
        return [];
      }
      names.push(...read);
    }
    // A function's own functions are its business: step over its subtree.
    if (!cursor.next(!isFunction)) {
      break;
    }
  }
  const unique = firstOfEachName(names);
  assert(unique.length <= names.length, 'readFunctionNames: duplicates are dropped, never added');
  return unique;
}

// `(function)()` or `x.then(callback)`, as electron/parse/astroFunctionSyntax.ts reads them: the functions whose
// returned markup the page draws where the expression stands. A callback passed anywhere else (`items.some((x) => …)`)
// is not one.
function calledWhereWritten(written: SyntaxNode, text: string): boolean {
  let outer: SyntaxNode = written;
  for (let depth = 0; depth < TEMPLATE_CODE_LIMITS.statementsMax && outer.parent?.name === 'ParenthesizedExpression'; depth++) {
    outer = outer.parent;
  }
  const parent = outer.parent ?? undefined;
  if (parent === undefined) {
    return false;
  }
  if (parent.name === 'CallExpression') {
    return parent.firstChild?.from === outer.from;
  }
  const call = parent.name === 'ArgList' ? (parent.parent ?? undefined) : undefined;
  if (call === undefined || call.name !== 'CallExpression' || firstArgument(call)?.from !== outer.from) {
    return false;
  }
  const callee = call.firstChild ?? undefined;
  const method = callee?.name === 'MemberExpression' ? (callee.lastChild ?? undefined) : undefined;
  return method?.name === 'PropertyName' && text.slice(method.from, method.to) === 'then';
}

// One function's parameters and its body's top-level declarations; undefined when the parser recovered inside.
function functionScopeNames(written: SyntaxNode, text: string): readonly TemplateCodeName[] | undefined {
  if (recoveredFrom(written, text)) {
    return undefined;
  }
  const names: TemplateCodeName[] = [];
  let parameter = written.getChild('ParamList')?.firstChild ?? undefined;
  for (let index = 0; parameter !== undefined && index < TEMPLATE_CODE_LIMITS.statementsMax; index++) {
    if (parameter.name === 'VariableDefinition') {
      names.push(simpleName(parameter, text));
    } else if (parameter.name === 'ObjectPattern' || parameter.name === 'ArrayPattern') {
      names.push(...patternNames(parameter, text));
    }
    parameter = parameter.nextSibling ?? undefined;
  }
  const body = blockBodyOf(written);
  const statements = body === undefined ? [] : statementsOf(body);
  if (statements === undefined) {
    return undefined;
  }
  names.push(...declaredNames(statements, text));
  return names;
}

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
  const body = host === 'expression' ? firstFunctionBody(tree.topNode) : loopCallbackBody(tree.topNode, text);
  if (body === undefined) {
    return undefined;
  }
  assert(body.name === 'Block', 'readTemplateCode: a function body with statements is a block');
  return bodyCode(body, text, host);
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
          // A join after the loop (`.flatMap((node) => [node, " "])`, shared/page/loopTail.ts) is the loop's tail,
          // not the loop: the call it is made on, read next, is.
          const object = call.firstChild.firstChild;
          if (object !== null && readLoopTailStep(text.slice(object.to, call.to))?.code.length === call.to - object.to) {
            if (!cursor.next()) {
              return undefined;
            }
            continue;
          }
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

function bodyCode(body: SyntaxNode, text: string, host: TemplateCodeHost): TemplateCode | undefined {
  const statements = statementsOf(body);
  if (statements === undefined) {
    return undefined;
  }
  const markupAt = statements.findIndex((statement) => holdsMarkup(statement));
  if (markupAt <= 0) {
    return undefined; // No markup is not this row's to show, and markup first leaves no code before it.
  }
  const guard = host === 'guarded-loop' ? guardAt(statements, markupAt) : undefined;
  const codeEnd = guard ?? markupAt;
  if (codeEnd <= 0) {
    return undefined; // The guard is the body's first statement: no code stands before the condition.
  }
  const leading = statements.slice(0, codeEnd);
  const first = leading[0];
  const last = leading[leading.length - 1];
  assert(first !== undefined, 'bodyCode: the code has a first statement');
  assert(last !== undefined, 'bodyCode: the code has a last statement');
  const marked = statements[markupAt];
  // A guard is the one condition the markup is returned through: the code is all before it.
  const around = guard === undefined && (markupAt !== statements.length - 1 || marked?.name !== 'ReturnStatement');
  return {
    code: text.slice(first.from, last.to),
    from: first.from,
    to: last.to,
    // Code the parser had to recover from is still shown, as code; its names are not offered, since a name
    // read out of broken code could be one the page never declares.
    names: leading.some((statement) => recoveredFrom(statement, text)) ? [] : declaredNames(leading, text),
    shape: around ? 'around' : 'before',
  };
}

// Where a guarded callback's code ends: at the `if` of its early return, the statement before the last return, which
// the parser read as a condition (electron/parse/astroMapSyntax.ts, guardCondition), when no markup stands before it.
// Undefined when the body does not end that way: it is read as any loop's.
function guardAt(statements: readonly SyntaxNode[], markupAt: number): number | undefined {
  const at = statements.length - 2;
  if (markupAt < at) {
    return undefined;
  }
  if (statements[at]?.name !== 'IfStatement') {
    return undefined;
  }
  return statements[at + 1]?.name === 'ReturnStatement' ? at : undefined;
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

// Whether the parser recovered from an error inside the statement. The `!` of a definite declaration
// (`let count!: number`) is one Lezer does not know, and is no error.
function recoveredFrom(statement: SyntaxNode, text: string): boolean {
  const cursor = statement.cursor();
  const end = statement.to;
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax; visited++) {
    if (visited > 0 && cursor.from >= end) {
      return false;
    }
    if (cursor.type.isError) {
      const definite = text.slice(cursor.from, cursor.to) === '!' && cursor.node.prevSibling?.name === 'VariableDefinition';
      if (!definite) {
        return true;
      }
    }
    if (!cursor.next()) {
      return false;
    }
  }
  return true;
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
  const unique = firstOfEachName(names);
  assert(unique.length <= names.length, 'declaredNames: duplicates are dropped, never added');
  return unique;
}

// Each name once, the first declaration of it, in one pass.
function firstOfEachName(names: readonly TemplateCodeName[]): readonly TemplateCodeName[] {
  const seen = new Set<string>();
  return names.filter((entry) => {
    if (seen.has(entry.name)) {
      return false;
    }
    seen.add(entry.name);
    return true;
  });
}

// `const label: string = item.title.toUpperCase()`: the name, the type it is written with, and the kind that type
// or its initializer says it holds. A written type wins over what the initializer suggests: an annotation, then
// `as Type` or `satisfies Type` on the initializer. `let count!: number` is definite, and typed as written.
function simpleName(definition: SyntaxNode, text: string): TemplateCodeName {
  const name = text.slice(definition.from, definition.to);
  assert(name.length > 0, 'simpleName: a declared name has text');
  const definite = definition.nextSibling ?? undefined;
  const next =
    definite !== undefined && definite.type.isError && text.slice(definite.from, definite.to) === '!' ? (definite.nextSibling ?? undefined) : definite;
  const annotation = next?.name === 'TypeAnnotation' ? next : undefined;
  const equals = (annotation ?? next ?? definition).name === 'Equals' ? (annotation ?? next) : (annotation?.nextSibling ?? undefined);
  const initializer = equals?.name === 'Equals' ? (equals.nextSibling ?? undefined) : undefined;
  const type = annotation === undefined ? (initializer === undefined ? undefined : assertedType(initializer, text)) : annotationText(annotation, text);
  const kind = type === undefined ? undefined : annotatedKind(type);
  const inferred = kind ?? (initializer === undefined ? 'value' : initializerKind(initializer, text));
  const value = initializer !== undefined && LITERALS.has(initializer.name) ? text.slice(initializer.from, initializer.to) : undefined;
  const shown = value === undefined || value.length > TEMPLATE_CODE_LIMITS.valueCharsMax ? {} : { value };
  return { name, kind: inferred, ...typed(type), ...shown };
}

// The type as written after its colon, or nothing past the bound: a type that long is no summary.
function annotationText(annotation: SyntaxNode, text: string): string | undefined {
  const written = text.slice(annotation.from, annotation.to).replace(/^:\s*/, '').trim();
  return written === '' || written.length > TEMPLATE_CODE_LIMITS.valueCharsMax ? undefined : written.replace(/\s+/g, ' ');
}

// `foo as Bar` and `{…} satisfies Rec`: the type after the keyword.
function assertedType(initializer: SyntaxNode, text: string): string | undefined {
  if (initializer.name !== 'BinaryExpression') {
    return undefined;
  }
  let child = initializer.firstChild ?? undefined;
  for (let index = 0; child !== undefined && index < TEMPLATE_CODE_LIMITS.statementsMax; index++) {
    if (child.name === 'as' || child.name === 'satisfies') {
      const written = text.slice(child.to, initializer.to).trim();
      return written === '' || written.length > TEMPLATE_CODE_LIMITS.valueCharsMax ? undefined : written.replace(/\s+/g, ' ');
    }
    child = child.nextSibling ?? undefined;
  }
  return undefined;
}

function typed(type: string | undefined): { readonly type?: string } {
  return type === undefined ? {} : { type };
}

const LITERALS: ReadonlySet<string> = new Set(['String', 'Number', 'BooleanLiteral', 'ArrayExpression', 'ObjectExpression']);

// The names a destructuring binds, `{ title, slug: path }` and `[first, ...rest]`. A pattern written with a type,
// `const { a, b }: Props = …`, types each name by its key in that type (`Props["a"]`); an array pattern's names are
// left untyped, since a tuple's place is not cheap to see.
function patternNames(pattern: SyntaxNode, text: string): readonly TemplateCodeName[] {
  const names: TemplateCodeName[] = [];
  const annotation = pattern.nextSibling?.name === 'TypeAnnotation' ? annotationText(pattern.nextSibling, text) : undefined;
  const keyType = (key: string): { readonly type?: string } =>
    annotation === undefined || pattern.name !== 'ObjectPattern' ? {} : typed(`${annotation}[${JSON.stringify(key)}]`);
  const cursor = pattern.cursor();
  const end = pattern.to;
  for (let visited = 0; visited < TEMPLATE_CODE_LIMITS.nodesVisitedMax && cursor.next(); visited++) {
    if (cursor.from >= end) {
      break;
    }
    if (cursor.name === 'VariableDefinition') {
      // `{ slug: path }`: the key is the property before the name.
      const key = cursor.node.parent?.name === 'PatternProperty' ? (cursor.node.parent.getChild('PropertyName') ?? undefined) : undefined;
      names.push({ name: text.slice(cursor.from, cursor.to), kind: 'value', ...(key === undefined ? {} : keyType(text.slice(key.from, key.to))) });
    } else if (cursor.name === 'PatternProperty' && cursor.node.getChild('VariableDefinition') === null) {
      // `{ title }`: the key is the name. A default (`{ title = "" }`) still binds `title`.
      const key = cursor.node.getChild('PropertyName');
      if (key !== null) {
        const keyName = text.slice(key.from, key.to);
        names.push({ name: keyName, kind: 'value', ...keyType(keyName) });
      }
    }
  }
  return names;
}

function annotatedKind(type: string): TemplateCodeKind | undefined {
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
