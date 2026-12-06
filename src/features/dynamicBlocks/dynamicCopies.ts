// What the editor does with main's answer about dynamic tags (shared/page/dynamicComponents.ts): find the tag at a
// tree path, the copy a canvas click or a Navigator row names, the rows the Navigator draws for a tag's copies, and
// the props a copy passes as the attributes the Settings panel edits, and back.

import { assert } from '../../../shared/core/assert';
import type { Data } from '../../../shared/core/boundary';
import { copyAtOccurrence, renderedCopies, type DynamicComponentsReply, type DynamicCopy, type DynamicTag } from '../../../shared/page/dynamicComponents';
import type { Attr } from '../../../shared/page/pageNode';
import type { Result } from '../../../shared/core/result';

/** Main's answer by tree path (`0.0.0`), as the editor's tree index numbers nodes. */
export type DynamicTagIndex = ReadonlyMap<string, DynamicTag>;

export const NO_DYNAMIC_TAGS: DynamicTagIndex = new Map();

export function indexDynamicTags(reply: DynamicComponentsReply): DynamicTagIndex {
  const index = new Map(reply.tags.map((tag) => [tag.path, tag]));
  assert(index.size <= reply.tags.length, 'indexDynamicTags: one entry per tag');
  return index;
}

/** One row of the Navigator for a dynamic tag: a copy, the component it is, and its place among the canvas's copies. */
export interface DynamicRow {
  /** Unique among the tag's rows: the copy's place in each loop. */
  readonly key: string;
  readonly copy: DynamicCopy;
  /** The copy's place among the copies the canvas draws; undefined for a copy that renders nothing. */
  readonly occurrence: number | undefined;
}

/** The rows for a tag's copies, in render order, or undefined when its copies are not known. */
export function dynamicRowsOf(tag: DynamicTag): readonly DynamicRow[] | undefined {
  if (tag.copies === undefined) {
    return undefined;
  }
  let occurrence = 0;
  const rows = tag.copies.map((copy): DynamicRow => {
    const key = copy.iterations.join('.');
    if (copy.outcome.kind === 'none') {
      return { key, copy, occurrence: undefined };
    }
    const row = { key, copy, occurrence };
    occurrence += 1;
    return row;
  });
  assert(occurrence === (renderedCopies(tag)?.length ?? 0), 'dynamicRowsOf: each rendered copy has its own occurrence');
  return rows;
}

/** The copy a selection names: the copy the canvas or a row picked, or the first one drawn when none was picked. */
export function selectedCopy(tag: DynamicTag, occurrence: number | undefined): { readonly copy: DynamicCopy; readonly occurrence: number } | undefined {
  const at = occurrence ?? 0;
  const copy = copyAtOccurrence(tag, at);
  return copy === undefined ? undefined : { copy, occurrence: at };
}

/** The props a copy passes, as the attributes a component instance would carry them. */
export function copyAttrs(copy: DynamicCopy): Readonly<Record<string, Attr>> {
  const attrs: Record<string, Attr> = {};
  for (const prop of copy.props) {
    attrs[prop.name] =
      typeof prop.value === 'string' ? { type: 'string', value: prop.value } : { type: 'expr', value: JSON.stringify(prop.value) ?? 'undefined' };
  }
  return attrs;
}

/** The props a copy passes, as plain values: what the component is rendering with. */
export function copyValues(copy: DynamicCopy): Readonly<Record<string, Data>> {
  return Object.fromEntries(copy.props.map((prop) => [prop.name, prop.value]));
}

/** Why a field's value cannot be written to a data file: code is not data. */
export type DataRefusal = 'code';

/**
 * The data a field's value writes to the data file: text as text, a written value (`3`, `true`, `["a"]`) as what it
 * reads as, and nothing to remove the field. Anything else (`{title.toUpperCase()}`) is code, which a JSON file cannot hold.
 */
export function dataOfAttr(attr: Attr | undefined): Result<Data, DataRefusal> {
  if (attr === undefined) {
    return { ok: true, value: undefined };
  }
  switch (attr.type) {
    case 'string':
      return { ok: true, value: attr.value };
    case 'bare':
      return { ok: true, value: true };
    case 'expr':
      return jsonOf(attr.value);
    case 'spread':
      return { ok: false, error: 'code' };
    default: {
      const exhaustive: never = attr;
      return exhaustive;
    }
  }
}

function jsonOf(text: string): Result<Data, DataRefusal> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'code' };
  }
  if (parsed === null || typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean') {
    return { ok: true, value: parsed };
  }
  // A list or an object written as JSON: kept as the data it says, read back through JSON so it is plain data.
  const plain: unknown = JSON.parse(JSON.stringify(parsed));
  return isData(plain) ? { ok: true, value: plain } : { ok: false, error: 'code' };
}

function isData(value: unknown): value is Data {
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true;
  }
  // JSON.parse gives only plain lists and objects of the kinds above.
  return typeof value === 'object';
}
