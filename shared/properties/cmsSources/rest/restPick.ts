// The reading half of a REST source: how a reply's text becomes the rows the site builds. Stacki runs this for the
// preview, the table and Refresh; the generated loader (restLoaderSource.ts) carries a second, dependency-free copy
// of the same rules, and restLoaderParity.test.ts runs both on one corpus and on seeded random replies and requires
// the same rows, ids and counts. Rules:
//   - a reply nested deeper than `jsonDepthMax` is refused before JSON.parse (a scan of the text, not a walk);
//   - the list is the array at `itemsPath` (dotted own keys; empty = the reply itself), at most `itemsMax` items kept;
//   - each field is read by its path (one key, or a key inside an object: one level), own properties only, never
//     `__proto__`, `constructor` or `prototype`; a plain value is kept, a list of plain values stays a list, and
//     anything deeper is written as JSON text; null, missing or over-long values are left out (optional fields);
//   - an item's id is its address field as a slug; an item without one, or repeating an earlier id, is left out and
//     counted.
import { assert } from '../../../core/assert';
import { err, ok, type Result } from '../../../core/result';
import { isUnsafeKey, REST_SOURCE_LIMITS } from './restLimits';

/** How a field's value is kept: a plain value, a list of plain values, or nested data written as JSON text. */
export type RestFieldKind = 'value' | 'list' | 'json';

/** One field the source keeps: the key the schema names it by, and where it is read in an item. */
export interface RestFieldPath {
  readonly key: string;
  readonly path: readonly string[];
  readonly kind: RestFieldKind;
}

export type PlainValue = string | number | boolean;
export type RestValue = PlainValue | readonly PlainValue[];

/** One row as the build stores it: its page address and its fields. */
export interface RestRow {
  readonly id: string;
  readonly data: Readonly<Record<string, RestValue>>;
}

export interface RestRows {
  readonly rows: readonly RestRow[];
  /** Items left out: no page address, or one an earlier item already has. */
  readonly skipped: number;
  /** Items past `itemsMax`, left out. */
  readonly capped: number;
}

/** Why a reply gives no rows; each has one plain sentence (`cmsRest.problem.*`). */
export type ReplyProblem = 'too-deep' | 'not-json' | 'no-list';

/** A reply's text as JSON, refused when it nests deeper than the bound (checked on the text, before parsing). */
export function parseReply(text: string): Result<unknown, ReplyProblem> {
  if (jsonDepthOf(text) > REST_SOURCE_LIMITS.jsonDepthMax) {
    return err('too-deep');
  }
  try {
    const value: unknown = JSON.parse(text);
    return ok(value);
  } catch {
    return err('not-json');
  }
}

/** The deepest nesting of `[` and `{` outside strings: one pass over the text, no recursion. */
export function jsonDepthOf(text: string): number {
  let depth = 0;
  let deepest = 0;
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charCodeAt(index);
    if (inString) {
      if (char === 92) {
        index += 1; // A backslash escapes the next character, a quote included.
      } else if (char === 34) {
        inString = false;
      }
    } else if (char === 34) {
      inString = true;
    } else if (char === 91 || char === 123) {
      depth += 1;
      deepest = Math.max(deepest, depth);
    } else if (char === 93 || char === 125) {
      depth -= 1;
    }
  }
  return deepest;
}

/** The dotted list path's segments, or undefined when one is not a key Stacki reads. Empty text is the reply itself. */
export function pathSegments(itemsPath: string): readonly string[] | undefined {
  if (itemsPath === '') {
    return [];
  }
  if (itemsPath.length > REST_SOURCE_LIMITS.pathCharsMax) {
    return undefined;
  }
  const segments = itemsPath.split('.');
  return segments.every(isReadableKey) ? segments : undefined;
}

/** A key Stacki reads from a reply: plain characters, bounded, never one that could reach a prototype. */
export function isReadableKey(key: string): boolean {
  return key.length > 0 && key.length <= REST_SOURCE_LIMITS.keyCharsMax && /^[A-Za-z_$][\w$-]*$/.test(key) && !isUnsafeKey(key);
}

/** The array at the list path, or undefined when the path leads elsewhere. */
export function itemsAt(reply: unknown, itemsPath: string): readonly unknown[] | undefined {
  const segments = pathSegments(itemsPath);
  if (segments === undefined) {
    return undefined;
  }
  let node: unknown = reply;
  for (const segment of segments) {
    node = ownValue(node, segment);
  }
  return Array.isArray(node) ? node : undefined;
}

/** An own property of a plain object, never an inherited one; undefined for anything else. */
export function ownValue(node: unknown, key: string): unknown {
  if (typeof node !== 'object' || node === null || Array.isArray(node) || isUnsafeKey(key)) {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(node, key) ? Reflect.get(node, key) : undefined;
}

/** One item's fields as the schema reads them; values that are absent, null or too long are left out. */
export function pickFields(item: unknown, fields: readonly RestFieldPath[]): Readonly<Record<string, RestValue>> {
  const data: Record<string, RestValue> = {};
  for (const field of fields) {
    assert(!isUnsafeKey(field.key), 'pickFields: a field key is never a prototype key');
    assert(field.path.length >= 1, 'pickFields: a field has a path');
    assert(field.path.length <= REST_SOURCE_LIMITS.fieldPathSegmentsMax, 'pickFields: a field path is one or two keys');
    let value: unknown = item;
    for (const segment of field.path) {
      value = ownValue(value, segment);
    }
    const kept = keptValue(value, field.kind);
    if (kept !== undefined) {
      data[field.key] = kept;
    }
  }
  return data;
}

function keptValue(value: unknown, kind: RestFieldKind): RestValue | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  switch (kind) {
    case 'value':
      return plainValue(value);
    case 'list':
      return plainList(value);
    case 'json': {
      const text = JSON.stringify(value);
      return text.length <= REST_SOURCE_LIMITS.textCharsMax ? text : undefined;
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function plainValue(value: unknown): PlainValue | undefined {
  if (typeof value === 'string') {
    return value.length <= REST_SOURCE_LIMITS.textCharsMax ? value : undefined;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  return typeof value === 'boolean' ? value : undefined;
}

function plainList(value: unknown): readonly PlainValue[] | undefined {
  if (!Array.isArray(value) || value.length > REST_SOURCE_LIMITS.listItemsMax) {
    return undefined;
  }
  const items: PlainValue[] = [];
  for (const each of value) {
    const plain = plainValue(each);
    if (plain === undefined) {
      return undefined;
    }
    items.push(plain);
  }
  return items;
}

/** A page address from any text: the CSV source's slug rule, so every source's addresses look alike. */
export function restSlugOf(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** An item's page address from its address field: text or a whole number, as a slug; undefined when it has none. */
export function idOf(data: Readonly<Record<string, RestValue>>, idField: string): string | undefined {
  const value = Object.prototype.hasOwnProperty.call(data, idField) ? data[idField] : undefined;
  if (typeof value !== 'string' && typeof value !== 'number') {
    return undefined;
  }
  const slug = restSlugOf(String(value));
  return slug.length > 0 && slug.length <= REST_SOURCE_LIMITS.idCharsMax ? slug : undefined;
}

/** The rows a list of items makes: the first `itemsMax`, each picked and given its address; the rest counted. */
export function restRows(items: readonly unknown[], fields: readonly RestFieldPath[], idField: string): RestRows {
  const kept = items.slice(0, REST_SOURCE_LIMITS.itemsMax);
  const rows: RestRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const item of kept) {
    const data = pickFields(item, fields);
    const id = idOf(data, idField);
    if (id === undefined || seen.has(id)) {
      skipped += 1;
    } else {
      seen.add(id);
      rows.push({ id, data });
    }
  }
  assert(rows.length + skipped === kept.length, 'restRows: every kept item is a row or counted as left out');
  assert(rows.length <= REST_SOURCE_LIMITS.itemsMax, 'restRows: rows stay within the item bound');
  return { rows, skipped, capped: items.length - kept.length };
}
