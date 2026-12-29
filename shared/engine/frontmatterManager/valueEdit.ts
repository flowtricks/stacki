// A variable's value changed through its controls, written as the smallest edit of the literal as it is written.
// The controls (the list editor, the object fields, a text box) hand back the whole new value as code; this reads
// both values as data and changes only what differs: a scalar's own characters (in the quote it was written with),
// one item added, removed or moved in place, a field's value. A list written one item per line stays one per
// line, a trailing comma stays, and an item nobody touched keeps every byte. An item added beside objects written one
// field per line is written so too, and an object given or losing a field stays one field per line. A comment stays
// with the item or the field it is about, and goes only when that does (literalEntries.ts). Only a change this cannot
// place (two items added at once to a list without comments) replaces the whole value with the new code.
//
// Two callers: the Variables section edits a variable of the frontmatter (planValueEdit), and the props panel edits
// the list or object a tag's attribute holds (mergedValueText).
import type { SyntaxNode, Tree } from '@lezer/common';
import { parser } from '@lezer/javascript';
import { assert } from '../../core/assert';
import { hasCommentsBetween, writtenWithEntries, type NextEntry } from './literalEntries';
import { afterComments, readStaticValue, readValueWithCells } from './staticValue';
import { appliedChanges, indentAt, lineBreakOf } from './textChanges';
import { FRONTMATTER_MANAGER_LIMITS } from './managerLimits';
import type { FrontmatterInventory, ManagerPlan, StaticField, StaticValue, TextChange } from './managerTypes';

const expressionParser = parser.configure({ dialect: 'ts' });
const PREFIX = 'const value = ';

/**
 * `next`, written as the smallest edit of `old`: both are one value's code, and what they have in common keeps the
 * lines, quotes and comments `old` has. `next` itself when either is not one whole expression (an unset prop, a
 * number half typed), since there is nothing to line the two up by.
 */
export function mergedValueText(old: string, next: string): string {
  const before = readExpressionText(old);
  const after = readExpressionText(next);
  if (before === undefined || after === undefined) {
    return next;
  }
  const text = appliedChanges(old, merged(before, after, { source: old, text: next, depth: 0 }));
  const written = readExpressionText(text);
  assert(written !== undefined, 'A merged value is still one expression');
  assert(valueKey(written) === valueKey(after), 'A merged value means what the new value means');
  return text;
}

// The value of code that parses without an error, with its offsets in `text`.
function readExpressionText(text: string): StaticValue | undefined {
  // The line break ends a `//` comment after the value.
  const source = `${PREFIX}${text}\n;`;
  const tree = expressionParser.parse(source);
  let broken = false;
  // Visits each node of the tree once.
  tree.iterate({
    enter: (node) => {
      broken ||= node.type.isError;
    },
  });
  const value = broken ? undefined : valueNode(tree);
  return value === undefined ? undefined : readValueWithCells(value, { source, offset: -PREFIX.length });
}

// The one expression after the prefix, or undefined when the code is more than that. A comment may stand before it.
function valueNode(tree: Tree): SyntaxNode | undefined {
  const declaration = tree.topNode.firstChild ?? undefined;
  const value = afterComments(declaration?.getChild('Equals')?.nextSibling ?? undefined);
  if (declaration === undefined || value === undefined) {
    return undefined;
  }
  // `a, b = c` would declare a second name: the value is not the whole code.
  const rest = afterComments(value.nextSibling ?? undefined);
  if (rest !== undefined && rest.name !== ';') {
    return undefined;
  }
  return afterComments(declaration.nextSibling ?? undefined) === undefined ? value : undefined;
}

/** The new value as data with its offsets in `text`, or undefined when it is not data. */
export function readValueText(text: string): StaticValue | undefined {
  // The line break ends a `//` comment after the value.
  const source = `${PREFIX}${text}\n;`;
  const value = valueNode(expressionParser.parse(source));
  if (value === undefined) {
    return undefined;
  }
  const read = readStaticValue(value, { source, offset: -PREFIX.length });
  return read.ok ? read.value : undefined;
}

/** Writes `text` as the value of variable `name`. */
export function planValueEdit(source: string, inventory: FrontmatterInventory, edit: { readonly name: string; readonly text: string }): ManagerPlan {
  const variable = inventory.variables.find((candidate) => candidate.name === edit.name);
  if (variable === undefined) {
    return { ok: false, problem: { code: 'not-found' } };
  }
  if (variable.value.kind !== 'data') {
    return { ok: false, problem: { code: 'not-data', name: edit.name } };
  }
  const next = readValueText(edit.text);
  if (next === undefined) {
    return { ok: false, problem: { code: 'not-data', name: edit.name } };
  }
  const changes = merged(variable.value.value, next, { source, text: edit.text, depth: 0 });
  return changes.length === 0 ? { ok: false, problem: { code: 'no-change' } } : { ok: true, changes };
}

interface Merge {
  /** The file. */
  readonly source: string;
  /** The new value's code, which `next`'s offsets are of. */
  readonly text: string;
  /** How deep in the value this merge is. */
  readonly depth: number;
}

// Recursion over the two values' nesting, which readValueWithCells bounded at mergeDepthMax, with its cells one below.
function merged(old: StaticValue, next: StaticValue, merge: Merge): readonly TextChange[] {
  const depth = merge.depth;
  assert(depth <= FRONTMATTER_MANAGER_LIMITS.mergeCellDepthMax, 'A merge goes no deeper than a value is read');
  if (old.kind === 'array' && next.kind === 'array') {
    return mergedArray(old, next, merge);
  }
  if (old.kind === 'object' && next.kind === 'object') {
    const sameKeys = old.fields.length === next.fields.length && old.fields.every((field, index) => field.key === next.fields[index]?.key);
    if (sameKeys) {
      return old.fields.flatMap((field, index) => {
        const counterpart = next.fields[index];
        assert(counterpart !== undefined, 'Objects with the same keys have a field at each index');
        return merged(field.value, counterpart.value, { ...merge, depth: merge.depth + 1 });
      });
    }
    return [{ from: old.span.from, to: old.span.to, text: refieldedText(old, next, merge) }];
  }
  if (old.kind === 'number' && next.kind === 'number') {
    // A number is compared as written: `1.` is on its way to `1.5`, and a box that gave back `1` could not be typed in.
    const change = replaced(old, next, merge);
    return change.text === merge.source.slice(old.span.from, old.span.to) ? [] : [change];
  }
  if (valueKey(old) === valueKey(next)) {
    return [];
  }
  if (old.kind === 'string' && next.kind === 'string') {
    return [{ from: old.span.from, to: old.span.to, text: quoted(next.value, old.quote) }];
  }
  return [replaced(old, next, merge)];
}

function replaced(old: StaticValue, next: StaticValue, merge: Merge): TextChange {
  return { from: old.span.from, to: old.span.to, text: merge.text.slice(next.span.from, next.span.to) };
}

// `old` with `next` merged into it, as text.
function mergedText(old: StaticValue, next: StaticValue, merge: Merge): string {
  const { from, to } = old.span;
  const changes = merged(old, next, { ...merge, depth: merge.depth + 1 });
  return appliedChanges(
    merge.source.slice(from, to),
    changes.map((change) => ({ from: change.from - from, to: change.to - from, text: change.text })),
  );
}

type ArrayValue = Extract<StaticValue, { readonly kind: 'array' }>;
type ObjectValue = Extract<StaticValue, { readonly kind: 'object' }>;

// An object given or losing a field: still one field per line when it was, each field nobody touched as it was written.
function refieldedText(old: ObjectValue, next: ObjectValue, merge: Merge): string {
  if (hasCommentsBetween(old, merge.source)) {
    const indexes = new Map(old.fields.map((field, index) => [field.key, index]));
    const entries = next.fields.map((field): NextEntry => {
      const index = indexes.get(field.key);
      const own = index === undefined ? undefined : old.fields[index];
      return index === undefined || own === undefined
        ? { kind: 'added', text: merge.text.slice(field.span.from, field.span.to) }
        : { kind: 'kept', index, value: own.value.span, text: mergedText(own.value, field.value, merge) };
    });
    return writtenWithEntries(old, merge.source, entries);
  }
  if (!old.multiline || next.fields.length === 0) {
    return merge.text.slice(next.span.from, next.span.to);
  }
  const before = new Map(old.fields.map((field) => [field.key, field.value]));
  return objectOnLines(next, { like: old, source: merge.source }, (field) => {
    const own = before.get(field.key);
    if (own !== undefined && own.kind !== 'number' && valueKey(own) === valueKey(field.value)) {
      return merge.source.slice(own.span.from, own.span.to);
    }
    return merge.text.slice(field.value.span.from, field.value.span.to);
  });
}

// An added item, laid out as the item it lands beside.
function addedItemText(old: ArrayValue, item: StaticValue, at: { readonly index: number; readonly merge: Merge }): string {
  const { index, merge } = at;
  const beside = old.items[index] ?? old.items[old.items.length - 1];
  if (item.kind === 'object' && item.fields.length > 0 && beside?.kind === 'object' && beside.multiline) {
    return objectOnLines(item, { like: beside, source: merge.source }, (field) => merge.text.slice(field.value.span.from, field.value.span.to));
  }
  return merge.text.slice(item.span.from, item.span.to);
}

// `object` one field per line, with the indents and the trailing comma of `like`, an object of `source`.
function objectOnLines(
  object: ObjectValue,
  layout: { readonly like: ObjectValue; readonly source: string },
  textOfField: (field: StaticField) => string,
): string {
  const { like, source } = layout;
  assert(like.multiline, 'The layout copied is one field per line');
  assert(object.fields.length > 0, 'An object on lines has a field');
  const breakText = lineBreakOf(source);
  const inner = /\n([ \t]*)\S/.exec(source.slice(like.span.from, like.span.to))?.[1];
  assert(inner !== undefined, 'A multi-line object has a line after its brace');
  const lines = object.fields.map((field) => {
    const key = field.keyQuote === undefined ? field.key : quoted(field.key, field.keyQuote);
    return `${inner}${key}: ${textOfField(field)}`;
  });
  return `{${breakText}${lines.join(`,${breakText}`)}${like.trailingComma ? ',' : ''}${breakText}${indentAt(source, like.span.to - 1)}}`;
}

function mergedArray(old: ArrayValue, next: ArrayValue, merge: Merge): readonly TextChange[] {
  const oldKeys = old.items.map((item) => valueKey(item));
  const nextKeys = next.items.map((item) => valueKey(item));
  if (oldKeys.length === nextKeys.length) {
    const moved = movedItems(old, oldKeys, nextKeys, merge);
    if (moved !== undefined) {
      return moved;
    }
    return old.items.flatMap((item, index) => {
      const counterpart = next.items[index];
      assert(counterpart !== undefined, 'Lists of one length have an item at each index');
      return merged(item, counterpart, { ...merge, depth: merge.depth + 1 });
    });
  }
  if (hasCommentsBetween(old, merge.source)) {
    return [{ from: old.span.from, to: old.span.to, text: relistedText(old, next, { oldKeys, nextKeys, merge }) }];
  }
  if (nextKeys.length === oldKeys.length + 1) {
    const index = firstDifference(oldKeys, nextKeys);
    if (sameAfter(oldKeys, nextKeys, { from: index, skip: 'next' })) {
      const item = next.items[index];
      assert(item !== undefined, 'An added item is in the new list');
      return [insertedItem(old, { index, text: addedItemText(old, item, { index, merge }) }, merge.source)];
    }
  }
  if (nextKeys.length === oldKeys.length - 1) {
    const index = firstDifference(oldKeys, nextKeys);
    if (sameAfter(oldKeys, nextKeys, { from: index, skip: 'old' })) {
      return [removedItem(old, index)];
    }
  }
  return [replaced(old, next, merge)];
}

// A list with comments given or losing items: each item still in it keeps its own comments.
function relistedText(
  old: ArrayValue,
  next: ArrayValue,
  { oldKeys, nextKeys, merge }: { readonly oldKeys: readonly string[]; readonly nextKeys: readonly string[]; readonly merge: Merge },
): string {
  // The items of one meaning are taken in their order, so of two alike the first one is the one kept.
  const unused = new Map<string, number[]>();
  for (const [index, key] of [...oldKeys.entries()].reverse()) {
    const indexes = unused.get(key);
    if (indexes === undefined) {
      unused.set(key, [index]);
    } else {
      indexes.push(index);
    }
  }
  const entries = next.items.map((item, position): NextEntry => {
    const index = unused.get(nextKeys[position] ?? '')?.pop();
    const own = index === undefined ? undefined : old.items[index];
    return index === undefined || own === undefined
      ? { kind: 'added', text: addedItemText(old, item, { index: position, merge }) }
      : { kind: 'kept', index, value: own.span, text: mergedText(own, item, merge) };
  });
  return writtenWithEntries(old, merge.source, entries);
}

function firstDifference(old: readonly string[], next: readonly string[]): number {
  let index = 0;
  while (index < old.length && index < next.length && old[index] === next[index]) {
    index++;
  }
  return index;
}

function sameAfter(old: readonly string[], next: readonly string[], at: { readonly from: number; readonly skip: 'old' | 'next' }): boolean {
  const oldRest = old.slice(at.skip === 'old' ? at.from + 1 : at.from);
  const nextRest = next.slice(at.skip === 'next' ? at.from + 1 : at.from);
  return oldRest.length === nextRest.length && oldRest.every((key, index) => key === nextRest[index]);
}

// One item moved: each slot between where it left and where it landed takes the text of the item that is now
// there, so every item keeps its own bytes and every separator stays where it was.
function movedItems(old: ArrayValue, oldKeys: readonly string[], nextKeys: readonly string[], merge: Merge): readonly TextChange[] | undefined {
  const first = firstDifference(oldKeys, nextKeys);
  if (first === oldKeys.length) {
    return undefined;
  }
  let last = oldKeys.length - 1;
  while (last > first && oldKeys[last] === nextKeys[last]) {
    last--;
  }
  const down = oldKeys[first] === nextKeys[last] && oldKeys.slice(first + 1, last + 1).every((key, index) => key === nextKeys[first + index]);
  const up = oldKeys[last] === nextKeys[first] && oldKeys.slice(first, last).every((key, index) => key === nextKeys[first + 1 + index]);
  if (!down && !up) {
    return undefined;
  }
  const changes: TextChange[] = [];
  for (let slot = first; slot <= last; slot++) {
    const sourceIndex = down ? (slot === last ? first : slot + 1) : slot === first ? last : slot - 1;
    const target = old.items[slot];
    const moving = old.items[sourceIndex];
    assert(target !== undefined, 'A slot of the move is an item');
    assert(moving !== undefined, 'The item a slot takes is in the list');
    changes.push({ from: target.span.from, to: target.span.to, text: merge.source.slice(moving.span.from, moving.span.to) });
  }
  return changes;
}

function insertedItem(old: ArrayValue, item: { readonly index: number; readonly text: string }, source: string): TextChange {
  const breakText = lineBreakOf(source);
  const before = old.items[item.index];
  const last = old.items[old.items.length - 1];
  if (last === undefined) {
    // An empty list: the item goes between its brackets, on a line of its own when the list is written so.
    return {
      from: old.span.from + 1,
      to: old.span.to - 1,
      text: old.multiline ? `${breakText}${indentAt(source, old.span.from)}  ${item.text}${breakText}${indentAt(source, old.span.from)}` : item.text,
    };
  }
  const indent = old.multiline ? indentAt(source, last.span.from) : '';
  const separator = old.multiline ? `,${breakText}${indent}` : ', ';
  if (before !== undefined) {
    return { from: before.span.from, to: before.span.from, text: `${item.text}${separator}` };
  }
  if (old.trailingComma) {
    const comma = source.indexOf(',', last.span.to);
    assert(comma !== -1, 'A trailing comma follows the last item');
    assert(comma < old.span.to, 'The trailing comma is inside the list');
    return { from: comma + 1, to: comma + 1, text: old.multiline ? `${breakText}${indent}${item.text},` : ` ${item.text},` };
  }
  return { from: last.span.to, to: last.span.to, text: `${separator}${item.text}` };
}

// The separator after the item goes with it; the last item takes the separator before it instead.
function removedItem(old: ArrayValue, index: number): TextChange {
  const item = old.items[index];
  assert(item !== undefined, 'A removed item is in the list');
  if (old.items.length === 1) {
    return { from: old.span.from + 1, to: old.span.to - 1, text: '' };
  }
  const next = old.items[index + 1];
  if (next !== undefined) {
    return { from: item.span.from, to: next.span.from, text: '' };
  }
  const previous = old.items[index - 1];
  assert(previous !== undefined, 'The last of two or more items has one before it');
  assert(previous.span.to <= item.span.from, 'Items are in order');
  return { from: previous.span.to, to: item.span.to, text: '' };
}

/** A value's meaning, without where it is written: two values with one key are the same data. */
export function valueKey(value: StaticValue, depth = 0): string {
  assert(depth <= FRONTMATTER_MANAGER_LIMITS.mergeCellDepthMax, 'A key goes no deeper than a value is read');
  switch (value.kind) {
    case 'string':
      return `s${JSON.stringify(value.value)}`;
    case 'number':
      return `n${value.value}`;
    case 'boolean':
      return `b${value.value}`;
    case 'null':
      return 'null';
    case 'reference':
      return `r${value.name}`;
    case 'expression':
      return `e${JSON.stringify(value.text)}`;
    case 'array':
      return `[${value.items.map((item) => valueKey(item, depth + 1)).join(',')}]`;
    case 'object':
      return `{${value.fields.map((field) => `${JSON.stringify(field.key)}:${valueKey(field.value, depth + 1)}`).join(',')}}`;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

/** `value` as a string literal in `quote`. */
export function quoted(value: string, quote: '"' | "'" | '`'): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(new RegExp(quote === '`' ? '`|\\$\\{' : quote, 'g'), (match) => `\\${match}`)
    .replace(/\n/g, quote === '`' ? '\n' : '\\n')
    .replace(/\r/g, '\\r');
  return `${quote}${escaped}${quote}`;
}
