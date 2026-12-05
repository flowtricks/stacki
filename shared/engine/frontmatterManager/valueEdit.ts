// A variable's value changed through its controls, written as the smallest edit of the literal as it is written.
// The controls (the list editor, the object fields, a text box) hand back the whole new value as code; this reads
// both values as data and changes only what differs: a scalar's own characters (in the quote it was written with),
// one item added, removed or moved in place, a field's value. A list written one item per line stays one per
// line, a trailing comma stays, and an item nobody touched keeps every byte. Only a change this cannot place (two
// items added at once, a field added to an object) replaces the whole value with the new code.
import { parser } from '@lezer/javascript';
import { assert } from '../../core/assert';
import { readStaticValue } from './staticValue';
import { indentAt, lineBreakOf } from './textChanges';
import { FRONTMATTER_MANAGER_LIMITS } from './managerLimits';
import type { FrontmatterInventory, ManagerPlan, StaticValue, TextChange } from './managerTypes';

const expressionParser = parser.configure({ dialect: 'ts' });
const PREFIX = 'const value = ';

/** The new value as data with its offsets in `text`, or undefined when it is not data. */
export function readValueText(text: string): StaticValue | undefined {
  const source = `${PREFIX}${text};`;
  const declaration = expressionParser.parse(source).topNode.firstChild ?? undefined;
  const value = declaration?.getChild('Equals')?.nextSibling ?? undefined;
  if (declaration === undefined || value === undefined || declaration.nextSibling !== null) {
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

// Recursion over the two values' nesting, which readStaticValue bounded at valueDepthMax.
function merged(old: StaticValue, next: StaticValue, merge: Merge): readonly TextChange[] {
  const depth = merge.depth;
  assert(depth <= FRONTMATTER_MANAGER_LIMITS.valueDepthMax, 'A merge goes no deeper than a value is read');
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
    return [replaced(old, next, merge)];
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

type ArrayValue = Extract<StaticValue, { readonly kind: 'array' }>;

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
  if (nextKeys.length === oldKeys.length + 1) {
    const index = firstDifference(oldKeys, nextKeys);
    if (sameAfter(oldKeys, nextKeys, { from: index, skip: 'next' })) {
      const item = next.items[index];
      assert(item !== undefined, 'An added item is in the new list');
      return [insertedItem(old, { index, text: merge.text.slice(item.span.from, item.span.to) }, merge.source)];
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
  assert(depth <= FRONTMATTER_MANAGER_LIMITS.valueDepthMax, 'A key goes no deeper than a value is read');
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
