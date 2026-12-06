// What a structured-data prop's field shows (ShapeValueField.tsx), decided from its type and its written value alone.
//
// `schema: Record<string, unknown> | Record<string, unknown>[] | false` used to open on a segmented switch of Off, One
// item and List. It is now drawn with the panel's own pieces: one item is its fields, as an object prop's or a list
// item's fields are (ListField.tsx GroupFields), and a list is the list editor's rows (ListField). Which of the two it
// is follows the value; switching is a quiet action of the field's ⋯ menu. A value neither reads (a variable, a call)
// is code, drawn as any prop's expression is. Nothing is dropped: the readers here refuse what they cannot hold
// whole. Pure, so each case is pinned by a table (test/renderer/props/shapeValueField.test.js).

import { assert } from '../../../shared/core/assert';
import type { Attr } from '../../../shared/page/pageNode';
import type { ValueShape } from '../../../shared/properties/valueShape';
import { arrayItems, arrayText, type Item, type ItemField } from './arrayValue';
import { objectGroupFieldsOf } from './objectGroupValue';

/** The field's view: one item's fields (none yet when unset), the rows of a list, or code. */
export type ShapeView =
  | { readonly kind: 'one'; readonly fields: readonly ItemField[]; readonly set: boolean }
  | { readonly kind: 'list'; readonly text: string; readonly items: readonly Item[] }
  | { readonly kind: 'code' };

/** What the type lets the value be: one item of named fields, a list, or both. */
export interface ShapeTakes {
  readonly one: boolean;
  readonly list: boolean;
}

/** Which of one item and a list the type takes. */
export function shapeTakes(shape: ValueShape): ShapeTakes {
  const branches = shape.kind === 'union' ? shape.branches : [shape];
  return {
    one: branches.some((branch) => branch.kind === 'record' || branch.kind === 'group'),
    list: branches.some((branch) => branch.kind === 'list'),
  };
}

/** The view of the written value. */
export function shapeViewOf(shape: ValueShape, written: Attr | undefined): ShapeView {
  const takes = shapeTakes(shape);
  if (written === undefined) {
    // Unset: a list type starts as its rows, anything else as one item with no fields yet.
    return takes.one ? { kind: 'one', fields: [], set: false } : takes.list ? { kind: 'list', text: '[]', items: [] } : { kind: 'code' };
  }
  if (written.type !== 'expr') {
    return { kind: 'code' };
  }
  const text = written.value.trim();
  if (isOff(shape, text)) {
    return takes.one ? { kind: 'one', fields: [], set: false } : { kind: 'code' };
  }
  if (text.startsWith('{')) {
    const fields = text === '{}' || /^\{\s*\}$/.test(text) ? [] : objectGroupFieldsOf(text);
    return takes.one && fields !== undefined ? { kind: 'one', fields, set: true } : { kind: 'code' };
  }
  if (text.startsWith('[')) {
    const items = arrayItems(text, 0, 'bindable');
    return takes.list && items !== undefined ? { kind: 'list', text, items } : { kind: 'code' };
  }
  return { kind: 'code' };
}

// The union's "nothing" (`false`, `null`) reads as unset: no fields yet.
function isOff(shape: ValueShape, text: string): boolean {
  if (shape.kind !== 'union' || shape.off === undefined) {
    return false;
  }
  return text === shape.off;
}

/** One item's fields as the object literal written for them; `{}` for none. */
export function oneText(fields: readonly ItemField[]): string {
  if (fields.length === 0) {
    return '{}';
  }
  const text = arrayText([{ fields }]).slice(1, -1);
  assert(objectGroupFieldsOf(text)?.length === fields.length, 'oneText: the literal reads back as its fields');
  return text;
}

/** Make it a list: the one item as the list's first item, or an empty list when it has no fields. */
export function oneAsList(fields: readonly ItemField[]): string {
  return fields.length === 0 ? '[]' : arrayText([{ fields }]);
}

/**
 * Make it one item: the list's only item, `{}` for an empty list, or undefined when the list holds more than one item
 * or an item that is not an object (the others would be lost, so the action is not offered).
 */
export function listAsOne(items: readonly Item[]): string | undefined {
  if (items.length > 1) {
    return undefined;
  }
  const only = items[0];
  if (only === undefined) {
    return '{}';
  }
  return only.fields === undefined ? undefined : oneText(only.fields);
}

/** A field name a person typed, ready to add: trimmed, or undefined when empty or already a field. */
export function newFieldName(typed: string, fields: readonly ItemField[]): string | undefined {
  const name = typed.trim();
  if (name === '') {
    return undefined;
  }
  if (fields.some((field) => field.key === name)) {
    return undefined;
  }
  // A quote or a backslash would end or escape the quoted key it is written in.
  if (/["\\]/.test(name)) {
    return undefined;
  }
  return name;
}

/** A new words field: written with quotes around its key when the key is not a plain name (`"@type"`). */
export function blankField(name: string, quote: string): ItemField {
  assert(name.trim() === name, 'blankField: the name is trimmed');
  assert(name !== '', 'blankField: the name is given');
  const plain = /^[A-Za-z_$][\w$]*$/.test(name);
  return { key: name, keyQuote: plain ? undefined : '"', text: '', quote };
}
