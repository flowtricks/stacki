// A variable's value read as data, when it is data: strings, numbers, booleans, null, and arrays and objects of
// those, nested up to a bound. Anything else (a call, an await, a spread, a template with `${}`, a computed key, an
// operator) is code, and the reason is returned instead, so the Variables section can say "Set in code" and never
// rewrite it. Nothing here runs the code.
//
// One shape is data even with code inside it: a list of records (`[{ icon: featureFocus, text: lorem.replace(…) }]`).
// There a field's value that is not a literal is a cell of its own: a bare name is a `reference`, anything else an
// `expression` kept as written. The Variables section draws the list with the list prop editor (ListField.tsx), whose
// Item dialog shows a name as a chip and code as code, so one expression never turns the whole list into code. Every
// other value reads exactly as it did: a record cell is accepted only when the value is a list whose every item is an
// object.
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../../core/assert';
import { FRONTMATTER_MANAGER_LIMITS } from './managerLimits';
import type { CodeReason, StaticField, StaticValue, Span } from './managerTypes';

export type StaticRead = { readonly ok: true; readonly value: StaticValue } | { readonly ok: false; readonly reason: CodeReason };

/** `source` is the text the node was parsed from; `offset` turns its offsets into the file's. */
export interface ReadContext {
  readonly source: string;
  readonly offset: number;
}

const PUNCTUATION = new Set(['[', ']', '{', '}', ',', ':']);

/**
 * Where a value sits: the variable's own value or inside it (`value`), an item of a list (`item`), or a field of a
 * record or anything inside one (`cell`), where code is a cell rather than a reason.
 */
type Place = 'value' | 'item' | 'cell';

/** The value written at `node`, or why it is code. */
export function readStaticValue(node: SyntaxNode, context: ReadContext): StaticRead {
  const strict = readAt(node, context, { depth: 0, place: 'value' });
  if (strict.ok || node.name !== 'ArrayExpression') {
    return strict;
  }
  // A list of records may hold code in its cells; any other value keeps the reason the strict read gave.
  const cells = readAt(node, context, { depth: 0, place: 'value' }, 'cells');
  return cells.ok && isRecordList(cells.value) ? cells : strict;
}

/**
 * The value at `node` with any code in it, at any level, kept as a cell. A tag's `images={[tree, logs]}` is edited in
 * the props panel whatever its items are, so writing it needs where each item stands and not whether it is data. It is
 * read whole, whatever its length (AGENTS.md rule 11): the manager's bounds only say what its own section draws.
 */
export function readValueWithCells(node: SyntaxNode, context: ReadContext): StaticValue {
  const read = readAt(node, context, { depth: 0, place: 'cell' }, 'whole');
  assert(read.ok, 'What is not a literal is a cell');
  return read.value;
}

/** Whether `value` is a list whose every item is an object: the one shape whose fields may be code cells. */
export function isRecordList(value: StaticValue): boolean {
  return value.kind === 'array' && value.items.length > 0 && value.items.every((item) => item.kind === 'object');
}

interface At {
  readonly depth: number;
  readonly place: Place;
}

// `cells` lets a record's field hold code; without it the read is the strict one every other value gets. `whole` is
// `cells` without the manager's bounds on entries and characters.
type Mode = 'strict' | 'cells' | 'whole';

// Recursion over a literal's nesting: the depth is checked against depthMaxOf on every call.
function readAt(node: SyntaxNode, context: ReadContext, at: At, mode: Mode = 'strict'): StaticRead {
  const read = readLiteral(node, context, at, mode);
  if (read.ok || mode === 'strict' || at.place !== 'cell') {
    return read;
  }
  return { ok: true, value: cellOf(node, context) };
}

// A record's field that is not a literal: a bare name it reads, or code kept exactly as written.
function cellOf(node: SyntaxNode, context: ReadContext): StaticValue {
  const span = spanOf(node, context);
  const text = textOf(node, context);
  assert(text.length > 0, 'A cell has text');
  if (node.name === 'VariableName') {
    return { kind: 'reference', name: text, span };
  }
  return { kind: 'expression', text, span };
}

function readLiteral(node: SyntaxNode, context: ReadContext, at: At, mode: Mode): StaticRead {
  const depth = at.depth;
  assert(depth >= 0, 'A depth counts up from the declaration');
  if (depth > depthMaxOf(mode)) {
    return { ok: false, reason: 'deep' };
  }
  const span = spanOf(node, context);
  switch (node.name) {
    case 'String':
      return readString(node, context, { span, mode });
    case 'TemplateString':
      return readTemplate(node, context, { span, mode });
    case 'Number':
      return readNumber(textOf(node, context), span);
    case 'UnaryExpression':
      return readNegative(node, context, span);
    case 'BooleanLiteral':
      return { ok: true, value: { kind: 'boolean', value: textOf(node, context) === 'true', span } };
    case 'null':
      return { ok: true, value: { kind: 'null', span } };
    case 'ArrayExpression':
      return readArray(node, context, at, mode);
    case 'ObjectExpression':
      return readObject(node, context, at, mode);
    case 'ParenthesizedExpression':
      return { ok: false, reason: 'expression' };
    case 'CallExpression':
    case 'NewExpression':
      return { ok: false, reason: 'call' };
    case 'AwaitExpression':
      return { ok: false, reason: 'await' };
    default:
      return { ok: false, reason: 'expression' };
  }
}

function depthMaxOf(mode: Mode): number {
  return mode === 'whole' ? FRONTMATTER_MANAGER_LIMITS.mergeDepthMax : FRONTMATTER_MANAGER_LIMITS.valueDepthMax;
}

/** Whether `size`, a count or a length, is past the bound the manager's own section reads. */
function pastBound(size: number, sizeMax: number, mode: Mode): boolean {
  return mode !== 'whole' && size > sizeMax;
}

function spanOf(node: SyntaxNode, context: ReadContext): Span {
  return { from: node.from + context.offset, to: node.to + context.offset };
}

function textOf(node: SyntaxNode, context: ReadContext): string {
  return context.source.slice(node.from, node.to);
}

interface TextRead {
  readonly span: Span;
  readonly mode: Mode;
}

function readString(node: SyntaxNode, context: ReadContext, { span, mode }: TextRead): StaticRead {
  const text = textOf(node, context);
  const quote = text.charAt(0);
  assert(quote === '"' || quote === "'", 'A string literal opens with its quote');
  if (pastBound(text.length, FRONTMATTER_MANAGER_LIMITS.valueCharsMax, mode)) {
    return { ok: false, reason: 'large' };
  }
  const value = unescaped(text.slice(1, -1));
  return value === undefined ? { ok: false, reason: 'expression' } : { ok: true, value: { kind: 'string', value, quote, span } };
}

function readTemplate(node: SyntaxNode, context: ReadContext, { span, mode }: TextRead): StaticRead {
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === 'Interpolation') {
      return { ok: false, reason: 'template' };
    }
  }
  const text = textOf(node, context);
  if (pastBound(text.length, FRONTMATTER_MANAGER_LIMITS.valueCharsMax, mode)) {
    return { ok: false, reason: 'large' };
  }
  // A template's line break means a line feed, however the file ends its lines.
  const value = unescaped(text.slice(1, -1).replace(/\r\n?/g, '\n'));
  return value === undefined ? { ok: false, reason: 'template' } : { ok: true, value: { kind: 'string', value, quote: '`', span } };
}

function readNumber(text: string, span: Span): StaticRead {
  // Separators and other bases read as what they mean; what does not is an expression the code keeps.
  const value = Number(text.replace(/_/g, ''));
  return Number.isFinite(value) ? { ok: true, value: { kind: 'number', value, span } } : { ok: false, reason: 'expression' };
}

function readNegative(node: SyntaxNode, context: ReadContext, span: Span): StaticRead {
  const operator = node.firstChild ?? undefined;
  const operand = operator?.nextSibling ?? undefined;
  if (operator === undefined || operand === undefined || operand.nextSibling !== null) {
    return { ok: false, reason: 'expression' };
  }
  if (textOf(operator, context) !== '-' || operand.name !== 'Number') {
    return { ok: false, reason: 'expression' };
  }
  const read = readNumber(textOf(operand, context), span);
  if (!read.ok) {
    return read;
  }
  assert(read.value.kind === 'number', 'A number literal reads as a number');
  return { ok: true, value: { kind: 'number', value: -read.value.value, span } };
}

function readArray(node: SyntaxNode, context: ReadContext, at: At, mode: Mode): StaticRead {
  const inner: At = { depth: at.depth + 1, place: at.place === 'cell' ? 'cell' : 'item' };
  const items: StaticValue[] = [];
  let expectsItem = true;
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === ',') {
      if (expectsItem && items.length > 0) {
        return { ok: false, reason: 'expression' }; // A hole: `[1, , 2]`.
      }
      expectsItem = true;
      continue;
    }
    if (PUNCTUATION.has(child.name) || isComment(child)) {
      continue;
    }
    if (child.name === 'Spread') {
      return { ok: false, reason: 'spread' };
    }
    if (pastBound(items.length + 1, FRONTMATTER_MANAGER_LIMITS.valueEntriesMax, mode)) {
      return { ok: false, reason: 'large' };
    }
    const read = readAt(child, context, inner, mode);
    if (!read.ok) {
      return read;
    }
    items.push(read.value);
    expectsItem = false;
  }
  const span = spanOf(node, context);
  return { ok: true, value: { kind: 'array', items, span, ...layoutOf(node, context) } };
}

function readObject(node: SyntaxNode, context: ReadContext, at: At, mode: Mode): StaticRead {
  // The fields of a list's item, and everything inside them, are cells.
  const inner: At = { depth: at.depth + 1, place: at.place === 'value' ? 'value' : 'cell' };
  const fields: StaticField[] = [];
  const keys = new Set<string>();
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (PUNCTUATION.has(child.name) || isComment(child)) {
      continue;
    }
    if (child.name === 'Spread') {
      return { ok: false, reason: 'spread' };
    }
    if (child.name !== 'Property') {
      return { ok: false, reason: 'expression' };
    }
    if (pastBound(fields.length + 1, FRONTMATTER_MANAGER_LIMITS.valueEntriesMax, mode)) {
      return { ok: false, reason: 'large' };
    }
    const field = readField(child, context, inner, mode);
    if (!field.ok) {
      return field;
    }
    // A key written twice keeps its last value at run time; a form would show the first. It stays code.
    if (keys.has(field.value.key)) {
      return { ok: false, reason: 'expression' };
    }
    keys.add(field.value.key);
    fields.push(field.value);
  }
  const span = spanOf(node, context);
  return { ok: true, value: { kind: 'object', fields, span, ...layoutOf(node, context) } };
}

function readField(
  node: SyntaxNode,
  context: ReadContext,
  at: At,
  mode: Mode,
): { readonly ok: true; readonly value: StaticField } | { readonly ok: false; readonly reason: CodeReason } {
  const key = node.firstChild ?? undefined;
  const colon = key === undefined ? undefined : afterComments(key.nextSibling ?? undefined);
  const value = colon === undefined ? undefined : afterComments(colon.nextSibling ?? undefined);
  // `{ a }`, a method, a getter or a computed key is code: only `key: value` is a field.
  if (key === undefined || colon === undefined || value === undefined || colon.name !== ':' || value.nextSibling !== null) {
    return { ok: false, reason: 'expression' };
  }
  const keyText = textOf(key, context);
  let name: string | undefined;
  let keyQuote: '"' | "'" | undefined;
  if (key.name === 'PropertyDefinition') {
    name = keyText;
  } else if (key.name === 'String') {
    const quote = keyText.charAt(0);
    assert(quote === '"' || quote === "'", 'A quoted key opens with its quote');
    keyQuote = quote;
    name = unescaped(keyText.slice(1, -1));
  }
  if (name === undefined) {
    return { ok: false, reason: 'expression' };
  }
  const read = readAt(value, context, at, mode);
  return read.ok ? { ok: true, value: { key: name, keyQuote, span: spanOf(node, context), value: read.value } } : read;
}

/** `node`, or the first node after it that is not a comment, which the parser keeps among the parts of the code. */
export function afterComments(node: SyntaxNode | undefined): SyntaxNode | undefined {
  let at = node;
  while (at !== undefined && isComment(at)) {
    at = at.nextSibling ?? undefined;
  }
  return at;
}

function isComment(node: SyntaxNode): boolean {
  return node.name === 'LineComment' || node.name === 'BlockComment';
}

// Written one entry per line when a line break follows the opening bracket; a comma after the last entry is kept
// when one is added, so a list someone wrote with trailing commas keeps them. The comma is read from the parsed code
// and not from the text, where a word can hold one (`"a//b,"`).
function layoutOf(node: SyntaxNode, context: ReadContext): { readonly multiline: boolean; readonly trailingComma: boolean } {
  const multiline = /^[ \t]*(\/\/[^\n]*)?\r?\n/.test(textOf(node, context).slice(1, -1));
  let last = node.lastChild?.prevSibling ?? undefined;
  while (last !== undefined && isComment(last)) {
    last = last.prevSibling ?? undefined;
  }
  return { multiline, trailingComma: last?.name === ',' };
}

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' };

/** A literal's body as the string it means, or undefined for an escape this reader does not take. */
export function unescaped(body: string): string | undefined {
  let out = '';
  for (let at = 0; at < body.length; at++) {
    const char = body.charAt(at);
    if (char !== '\\') {
      out += char;
      continue;
    }
    const next = body.charAt(at + 1);
    const simple = SIMPLE_ESCAPES[next];
    if (simple !== undefined && !(next === '0' && /[0-9]/.test(body.charAt(at + 2)))) {
      out += simple;
      at += 1;
    } else if (next === 'u' || next === 'x') {
      const code = escapedCode(body, at);
      if (code === undefined) {
        return undefined;
      }
      out += String.fromCodePoint(code.value);
      at += code.length - 1;
    } else if (next === '\n' || next === '\r') {
      at += next === '\r' && body.charAt(at + 2) === '\n' ? 2 : 1; // A line continuation means nothing.
    } else if (/[1-9]/.test(next) || next === '') {
      return undefined; // Octal escapes are not allowed in modules; a lone backslash ends nothing.
    } else {
      out += next;
      at += 1;
    }
  }
  return out;
}

function escapedCode(body: string, at: number): { readonly value: number; readonly length: number } | undefined {
  const rest = body.slice(at);
  const match = /^\\x([0-9a-fA-F]{2})|^\\u([0-9a-fA-F]{4})|^\\u\{([0-9a-fA-F]{1,6})\}/.exec(rest);
  if (match === null) {
    return undefined;
  }
  const hex = match[1] ?? match[2] ?? match[3] ?? '';
  const value = Number.parseInt(hex, 16);
  return value <= 0x10ffff ? { value, length: match[0].length } : undefined;
}
