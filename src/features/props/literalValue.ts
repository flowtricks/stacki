// A JS literal a designer builds by hand in a structured prop (shared/properties/valueShape.ts):
// read from the prop's expression, edited as a tree, and printed back as clean source.
//
//   schema={{
//     "@context": "https://schema.org",
//     "@type": "LocalBusiness",
//     name: "East Austin Clinic",
//   }}
//
// Only literals are read: strings, numbers, true/false, null, arrays and plain objects of them. A
// variable, a call, a spread, a method, a computed key or a comment is code the editor does not own:
// parseLiteral answers undefined and the field shows the code as it is. The printer writes what
// Prettier writes for these (two-space indent, double quotes, keys quoted only when needed, trailing
// commas), so the project's formatter leaves it alone. Pure, so every spelling is pinned by a table.

import { parser } from '@lezer/javascript';
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { ShapeOff, ValueShape } from '../../../shared/properties/valueShape';

export type LiteralValue =
  | { readonly kind: 'text'; readonly value: string }
  // As written (`1.50`, `-2`), so a number the designer did not touch prints as it was.
  | { readonly kind: 'number'; readonly text: string }
  | { readonly kind: 'switch'; readonly value: boolean }
  | { readonly kind: 'null' }
  | { readonly kind: 'list'; readonly items: readonly LiteralValue[] }
  // Fields in their written order; a key may repeat while a designer is typing it.
  | { readonly kind: 'record'; readonly fields: readonly LiteralField[] };
export type LiteralKind = LiteralValue['kind'];

export interface LiteralField {
  readonly key: string;
  readonly value: LiteralValue;
}

/** The kinds a field of any value can be set to, in the order its type picker lists them. */
export const ANY_KINDS = ['text', 'number', 'switch', 'list', 'record'] as const satisfies readonly LiteralKind[];
export type AnyKind = (typeof ANY_KINDS)[number];

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;
// One line holds a list of words this long at most, as Prettier's 80-column default leaves it.
const INLINE_LIST_CHARS_MAX = 60;

/** The literal an expression is, or undefined when it is any other code. */
export function parseLiteral(source: string): LiteralValue | undefined {
  assert(source.length <= LIMITS.attrCharsMax, 'parseLiteral: an attribute value is bounded');
  const text = `(${source})`;
  const tree = parser.parse(text);
  let broken = false;
  tree.iterate({
    enter: (node) => {
      if (node.type.isError || node.name === 'LineComment' || node.name === 'BlockComment') {
        broken = true;
      }
      return !broken;
    },
  });
  if (broken) {
    return undefined;
  }
  const statement = tree.topNode.firstChild;
  if (statement?.name !== 'ExpressionStatement' || statement.nextSibling !== null) {
    return undefined;
  }
  const wrapped = statement.firstChild;
  if (wrapped?.name !== 'ParenthesizedExpression' || wrapped.to !== text.length) {
    return undefined;
  }
  const inner = wrapped.firstChild?.nextSibling;
  if (inner === null || inner === undefined || inner.nextSibling?.name !== ')') {
    return undefined;
  }
  return literalOf(inner, text, 0);
}

function literalOf(node: SyntaxNode, text: string, depth: number): LiteralValue | undefined {
  if (depth > LIMITS.treeDepthMax) {
    return undefined;
  }
  const raw = text.slice(node.from, node.to);
  switch (node.name) {
    case 'String':
      return { kind: 'text', value: unquote(raw) };
    case 'TemplateString':
      // A template with no `${…}` is words; one with is code.
      return node.firstChild === null && !raw.includes('${') ? { kind: 'text', value: raw.slice(1, -1).replace(/\\`/g, '`') } : undefined;
    case 'Number':
      return NUMBER.test(raw) ? { kind: 'number', text: raw } : undefined;
    case 'UnaryExpression':
      return NUMBER.test(raw.replace(/\s+/g, '')) && raw.trim().startsWith('-') ? { kind: 'number', text: raw.replace(/\s+/g, '') } : undefined;
    case 'BooleanLiteral':
      return { kind: 'switch', value: raw === 'true' };
    case 'null':
      return { kind: 'null' };
    case 'ArrayExpression':
      return listOf(node, text, depth);
    case 'ObjectExpression':
      return recordOf(node, text, depth);
    default:
      return undefined;
  }
}

function listOf(node: SyntaxNode, text: string, depth: number): LiteralValue | undefined {
  const items: LiteralValue[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === '[' || child.name === ']' || child.name === ',') {
      continue;
    }
    const item = literalOf(child, text, depth + 1);
    if (item === undefined) {
      return undefined;
    }
    items.push(item);
  }
  return { kind: 'list', items };
}

function recordOf(node: SyntaxNode, text: string, depth: number): LiteralValue | undefined {
  const fields: LiteralField[] = [];
  for (let child = node.firstChild; child !== null; child = child.nextSibling) {
    if (child.name === '{' || child.name === '}' || child.name === ',') {
      continue;
    }
    if (child.name !== 'Property') {
      return undefined;
    }
    const field = fieldOf(child, text, depth);
    if (field === undefined) {
      return undefined;
    }
    fields.push(field);
  }
  return { kind: 'record', fields };
}

// `key: value` with a plain or quoted key; a shorthand, a spread, a method or a computed key is code.
function fieldOf(node: SyntaxNode, text: string, depth: number): LiteralField | undefined {
  const keyNode = node.firstChild;
  const colon = keyNode?.nextSibling;
  const valueNode = colon?.nextSibling;
  if (keyNode === null || keyNode === undefined || colon?.name !== ':' || valueNode === null || valueNode === undefined || valueNode.nextSibling !== null) {
    return undefined;
  }
  const rawKey = text.slice(keyNode.from, keyNode.to);
  const key = keyNode.name === 'PropertyDefinition' ? rawKey : keyNode.name === 'String' ? unquote(rawKey) : keyNode.name === 'Number' ? rawKey : undefined;
  if (key === undefined) {
    return undefined;
  }
  const value = literalOf(valueNode, text, depth + 1);
  return value === undefined ? undefined : { key, value };
}

// A JS string literal's words: either quote, its escapes read as JSON reads them.
function unquote(raw: string): string {
  assert(raw.length >= 2, 'unquote: a string has its quotes');
  const body = raw.slice(1, -1);
  if (raw.startsWith('"')) {
    const parsed: unknown = JSON.parse(raw);
    assert(typeof parsed === 'string', 'unquote: a string reads as one');
    return parsed;
  }
  // A single-quoted body as a double-quoted one: `\'` is a quote, a bare `"` needs its escape.
  let out = '';
  for (let index = 0; index < body.length; index++) {
    const character = body[index];
    if (character === '\\' && body[index + 1] === "'") {
      out += "'";
      index++;
    } else if (character === '\\') {
      out += character + (body[index + 1] ?? '');
      index++;
    } else if (character === '"') {
      out += '\\"';
    } else {
      out += character;
    }
  }
  const parsed: unknown = JSON.parse(`"${out}"`);
  assert(typeof parsed === 'string', 'unquote: a string reads as one');
  return parsed;
}

/** The literal as source: Prettier's layout for it, starting at `indent` spaces. */
export function printLiteral(value: LiteralValue, indent = 0): string {
  assert(indent >= 0, 'printLiteral: indent is a count');
  const depth = Math.floor(indent / 2);
  assert(depth <= LIMITS.treeDepthMax, 'printLiteral: a literal nests no deeper than the page tree');
  const pad = ' '.repeat(indent + 2);
  const close = ' '.repeat(indent);
  switch (value.kind) {
    case 'text':
      return JSON.stringify(value.value);
    case 'number':
      return value.text;
    case 'switch':
      return value.value ? 'true' : 'false';
    case 'null':
      return 'null';
    case 'list': {
      if (value.items.length === 0) {
        return '[]';
      }
      const scalars = value.items.every((item) => item.kind !== 'list' && item.kind !== 'record');
      const inline = `[${value.items.map((item) => printLiteral(item, indent)).join(', ')}]`;
      if (scalars && inline.length <= INLINE_LIST_CHARS_MAX) {
        return inline;
      }
      return `[\n${value.items.map((item) => `${pad}${printLiteral(item, indent + 2)},`).join('\n')}\n${close}]`;
    }
    case 'record': {
      if (value.fields.length === 0) {
        return '{}';
      }
      return `{\n${value.fields.map((field) => `${pad}${printKey(field.key)}: ${printLiteral(field.value, indent + 2)},`).join('\n')}\n${close}}`;
    }
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

function printKey(key: string): string {
  return IDENTIFIER.test(key) ? key : JSON.stringify(key);
}

/** The value a field of `shape` starts with: empty words, 0, off, the first option, no fields, no items. */
export function blankOf(shape: ValueShape | undefined, depth = 0): LiteralValue {
  assert(depth <= LIMITS.treeDepthMax, 'blankOf: a shape nests no deeper than the page tree');
  if (shape === undefined) {
    return { kind: 'text', value: '' };
  }
  switch (shape.kind) {
    case 'text':
    case 'code':
      return { kind: 'text', value: '' };
    case 'number':
      return { kind: 'number', text: '0' };
    case 'switch':
      return { kind: 'switch', value: false };
    case 'choice':
      return { kind: 'text', value: shape.options[0] ?? '' };
    case 'record':
      return { kind: 'record', fields: [] };
    case 'group':
      return {
        kind: 'record',
        fields: shape.fields.filter((field) => !field.optional).map((field) => ({ key: field.name, value: blankOf(field.shape, depth + 1) })),
      };
    case 'list':
      return { kind: 'list', items: [] };
    case 'union': {
      const first = shape.branches[0];
      assert(first !== undefined || shape.off !== undefined, 'blankOf: a union has a shape or an off');
      return first === undefined ? offLiteral(shape.off ?? 'null') : blankOf(first, depth + 1);
    }
    default: {
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

/** The blank of one of the kinds a field of any value can be. */
export function blankOfKind(kind: AnyKind): LiteralValue {
  switch (kind) {
    case 'text':
      return { kind: 'text', value: '' };
    case 'number':
      return { kind: 'number', text: '0' };
    case 'switch':
      return { kind: 'switch', value: false };
    case 'list':
      return { kind: 'list', items: [] };
    case 'record':
      return { kind: 'record', fields: [] };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** The literal a union's "off" writes. */
export function offLiteral(off: ShapeOff): LiteralValue {
  return off === 'false' ? { kind: 'switch', value: false } : { kind: 'null' };
}

/**
 * Which branch of a union a value is: its index, `off` for the union's "nothing", or undefined
 * when no branch takes it (an array where only objects are allowed).
 */
export function branchOf(shape: Extract<ValueShape, { kind: 'union' }>, value: LiteralValue): number | 'off' | undefined {
  if (shape.off === 'false' && value.kind === 'switch' && !value.value) {
    return 'off';
  }
  if (shape.off === 'null' && value.kind === 'null') {
    return 'off';
  }
  const index = shape.branches.findIndex((branch) => takes(branch, value));
  return index < 0 ? undefined : index;
}

function takes(shape: ValueShape, value: LiteralValue): boolean {
  switch (shape.kind) {
    case 'text':
      return value.kind === 'text';
    case 'choice':
      return value.kind === 'text';
    case 'number':
      return value.kind === 'number';
    case 'switch':
      return value.kind === 'switch';
    case 'record':
    case 'group':
      return value.kind === 'record';
    case 'list':
      return value.kind === 'list';
    case 'union':
      return branchOf(shape, value) !== undefined;
    case 'code':
      return false;
    default: {
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

/** The kind a value of any type is drawn as: a null reads as empty words. */
export function anyKindOf(value: LiteralValue): AnyKind {
  return value.kind === 'null' ? 'text' : value.kind;
}

/** The words a list item is called by: its first text field's words, or its own words. */
export function itemLabel(value: LiteralValue): string | undefined {
  if (value.kind === 'text') {
    return value.value.trim() === '' ? undefined : value.value;
  }
  if (value.kind !== 'record') {
    return undefined;
  }
  for (const field of value.fields) {
    if (field.value.kind === 'text' && field.value.value.trim() !== '' && !field.key.startsWith('@')) {
      return field.value.value;
    }
  }
  return undefined;
}

/** `list` with the item at `source` moved into gap `gap` (0 before the first, `length` after the last). */
export function movedItem<T>(list: readonly T[], source: number, gap: number): readonly T[] {
  assert(source >= 0, 'movedItem: the source is one of the list');
  assert(source < list.length, 'movedItem: the source is one of the list');
  assert(gap >= 0, 'movedItem: the gap is in the list');
  assert(gap <= list.length, 'movedItem: the gap is in the list');
  const target = gap > source ? gap - 1 : gap;
  const moving = list[source];
  assert(moving !== undefined, 'movedItem: the moved item exists');
  const rest = list.filter((_, index) => index !== source);
  return [...rest.slice(0, target), moving, ...rest.slice(target)];
}
