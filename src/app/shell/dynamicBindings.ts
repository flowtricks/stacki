// What a loop item's `<Block>` passes, as the bindings its source writes: the Settings panel shows each field of the
// component the item renders as the purple chip of the value it reads, never the item's data as if it were written
// in the page. The page writes
//
//   {home.sections.map(({ _type, ...props }) => { const Block = blocks[_type]; return <Block {...(props as any)} /> })}
//
// so Hero's `eyebrow` is `props.eyebrow`, and its `button` is `{ label: props.button.label, href: props.button.href }`:
// an object the item holds is shown as its fields, each a chip, so every field reads where its value comes from. A
// list (or a value that is no plain object) is one chip. An attribute the tag writes itself (`title={item.title}`)
// is shown as written.
//
// An edit is a value, written to the data file (dynamicSettings.ts): `dataEditsOf` compares what a field now holds with
// the binding it showed and answers where in the item the new value goes. A field that names other data, or code,
// cannot be written to a data file and is refused. Pure, so every spelling is pinned by a table
// (test/renderer/structure/dynamicBindings.test.js).

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Data } from '../../../shared/core/boundary';
import type { DynamicCopy } from '../../../shared/page/dynamicComponents';
import type { Attr } from '../../../shared/page/pageNode';
import type { Result } from '../../../shared/core/result';
import { copyAttrs, dataOfAttr, type DataRefusal } from '../../features/dynamicBlocks/dynamicCopies';
import { objectGroupFieldsOf } from '../../features/props/objectGroupValue';
import type { ItemField } from '../../features/props/arrayValue';

/** One value an edit writes: the steps below the prop's own place in the data file, and the value (undefined removes it). */
export interface DataEdit {
  readonly pointer: readonly (string | number)[];
  readonly value: Data;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
// A member path the chip draws: a name, then `.name`, `?.name`, `[0]` or `["key"]` steps.
const MEMBER_PATH = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*|\[(?:\d+|"[^"\\]*"|'[^'\\]*')\])*$/;
// `x as T`, `x satisfies T` at the end of a spread: a type, which passes nothing.
const TYPE_TAIL = /^([\s\S]*?)\s+(?:as|satisfies)\s+[^()]*$/;

/**
 * The expression a tag's props are spread from (`props` for `{...(props as any)}`), or undefined when the tag has no
 * spread. With several, the last: it is the one whose fields win.
 */
export function spreadSourceOf(props: Readonly<Record<string, Attr>> | undefined, attrOrder: readonly string[] | undefined): string | undefined {
  const names = attrOrder ?? Object.keys(props ?? {});
  let found: string | undefined;
  for (const name of names) {
    const attr = props?.[name];
    if (attr?.type === 'spread') {
      found = attr.value;
    }
  }
  return found === undefined ? undefined : withoutTypes(found);
}

// Parentheses, type assertions and `!` say nothing about the value: `(props as any)!` is `props`. Each pass takes a
// character or more off, so the loop ends within the text's own length.
function withoutTypes(source: string): string {
  let text = source.trim();
  for (let pass = 0; pass <= source.length; pass += 1) {
    const before = text;
    if (text.endsWith('!')) {
      text = text.slice(0, -1).trim();
    }
    const typed = TYPE_TAIL.exec(text);
    if (typed?.[1] !== undefined) {
      text = typed[1].trim();
    }
    if (text.startsWith('(') && text.endsWith(')') && wrapsWhole(text)) {
      text = text.slice(1, -1).trim();
    }
    if (text === before) {
      return text;
    }
  }
  assert(false, 'withoutTypes: every pass shortens the text');
}

// Whether the opening parenthesis closes at the very end: `(a)(b)` is a call, not a wrapped value.
function wrapsWhole(text: string): boolean {
  let depth = 0;
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth === 0) {
        return index === text.length - 1;
      }
    }
  }
  return false;
}

/** The path of `key` inside `base`: `props.eyebrow`, `props["campus-name"]`, `(load()).title` for code. */
export function memberPath(base: string, key: string): string {
  const owner = MEMBER_PATH.test(base) ? base : `(${base})`;
  return IDENTIFIER.test(key) ? `${owner}.${key}` : `${owner}[${JSON.stringify(key)}]`;
}

/** A plain object of data (not a list), with fields to show. */
function isRecord(value: Data): value is { readonly [key: string]: Data } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The binding a value at `path` is shown as: an object the item holds as its fields (`{ label: props.button.label }`),
 * each bound the same way, anything else the path itself. A key no object literal can name plainly keeps the object one
 * chip. The walk visits each value of the item once, so it ends within the item's own size; an object nested deeper
 * than a page tree can nest is shown as one chip rather than refused. `declared` names the fields the component declares
 * for the object: one the item leaves out is still a chip, so it can be given (dynamicFieldStates.ts shows it Not set).
 */
export function bindingText(value: Data, path: string, depth = 0, declared: readonly string[] = []): string {
  if (depth > LIMITS.treeDepthMax) {
    return path;
  }
  if (!isRecord(value)) {
    return path;
  }
  const keys = [...Object.keys(value), ...declared.filter((key) => !Object.hasOwn(value, key))];
  if (keys.length === 0) {
    return path;
  }
  const parts: string[] = [];
  for (const key of keys) {
    if (!IDENTIFIER.test(key) && /["'\\]/.test(key)) {
      return path;
    }
    const child = value[key];
    parts.push(`${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${bindingText(child, memberPath(path, key), depth + 1)}`);
  }
  return `{ ${parts.join(', ')} }`;
}

/**
 * The attributes the Settings panel shows for a copy: each prop the item passes, and each field the component declares,
 * as the binding the source writes for it. Without a spread there is nothing to bind to, and the item's values are shown.
 */
export function boundAttrs(
  copy: DynamicCopy,
  tag: { readonly props?: Readonly<Record<string, Attr>> | undefined; readonly attrOrder?: readonly string[] | undefined },
  fieldNames: readonly string[],
  /** The fields the component declares for each object prop, by prop name. */
  members: ReadonlyMap<string, readonly string[]> = new Map(),
): Readonly<Record<string, Attr>> {
  const spread = spreadSourceOf(tag.props, tag.attrOrder);
  const values = new Map(copy.props.map((prop) => [prop.name, prop.value]));
  if (spread === undefined) {
    return copyAttrs(copy);
  }
  const attrs: Record<string, Attr> = {};
  const names = [...copy.props.map((prop) => prop.name), ...fieldNames.filter((name) => !values.has(name))];
  for (const name of names) {
    const written = tag.props?.[name];
    // An attribute the tag writes is the source of that prop; the spread only fills the rest.
    if (written !== undefined && written.type !== 'spread' && values.has(name)) {
      attrs[name] = written;
    } else {
      attrs[name] = { type: 'expr', value: bindingText(values.get(name), memberPath(spread, name), 0, members.get(name)) };
    }
  }
  assert(Object.keys(attrs).length <= names.length, 'boundAttrs: one attribute per prop');
  return attrs;
}

/**
 * Where a field's new value goes in the item, below the prop's own place: nothing when it still holds the binding it
 * showed, one edit per field of an object that changed, the whole value otherwise. Code, or another binding, is
 * refused: a data file holds values.
 */
export function dataEditsOf(bound: Attr | undefined, next: Attr | undefined): Result<readonly DataEdit[], DataRefusal> {
  if (next === undefined) {
    return { ok: true, value: [{ pointer: [], value: undefined }] };
  }
  if (bound !== undefined && sameAttr(bound, next)) {
    return { ok: true, value: [] };
  }
  if (bound?.type === 'expr' && next.type === 'expr') {
    const shown = objectFieldsOf(bound.value);
    const edited = objectFieldsOf(next.value);
    if (shown !== undefined && edited !== undefined) {
      return fieldEditsOf(shown, edited);
    }
  }
  const data = dataOfAttr(next);
  return data.ok ? { ok: true, value: [{ pointer: [], value: data.value }] } : data;
}

// An object literal's fields, or undefined for anything else (a path, an empty object, code).
function objectFieldsOf(text: string): readonly ItemField[] | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{')) {
    return undefined;
  }
  const fields = objectGroupFieldsOf(trimmed);
  return fields === undefined || fields.length === 0 ? undefined : fields;
}

// The fields of an object that changed, each as the edit at its key. A field given up is removed from the item.
function fieldEditsOf(shown: readonly ItemField[], edited: readonly ItemField[]): Result<readonly DataEdit[], DataRefusal> {
  const edits: DataEdit[] = [];
  const before = new Map(shown.map((field) => [field.key, field]));
  for (const field of edited) {
    const was = before.get(field.key);
    const inner = dataEditsOf(was === undefined ? undefined : fieldAttr(was), fieldAttr(field));
    if (!inner.ok) {
      return inner;
    }
    edits.push(...inner.value.map((edit) => ({ pointer: [field.key, ...edit.pointer], value: edit.value })));
  }
  const kept = new Set(edited.map((field) => field.key));
  for (const field of shown) {
    if (!kept.has(field.key)) {
      edits.push({ pointer: [field.key], value: undefined });
    }
  }
  assert(edits.length >= edited.length - shown.length, 'fieldEditsOf: every new field is written');
  return { ok: true, value: edits };
}

// A field of an object literal as the attribute it would be: words as text, anything else as the code it is.
function fieldAttr(field: ItemField): Attr {
  return field.quote === undefined ? { type: 'expr', value: field.text } : { type: 'string', value: field.text };
}

function sameAttr(left: Attr, right: Attr): boolean {
  if (left.type === 'expr' && right.type === 'expr') {
    return left.value.trim() === right.value.trim();
  }
  return JSON.stringify(left) === JSON.stringify(right);
}
