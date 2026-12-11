// Text a page prints from a content collection it loops over:
//
//   const posts = await getCollection('blog');
//   posts.map((post) => <h2>{post.data.title}</h2>)
//
// Each entry of the collection is a file (markdown, MDX, JSON, YAML) the editor can write, so the words typed in one copy go to
// that entry's field and nowhere else. The canvas finds a copy by its words (never by its position in the list: the page may
// sort, filter or slice), so every entry is offered as a text of its own, keyed by the entry's id; an entry the page does not
// print never matches a word on the canvas. Entries that spell the same field the same way cannot be told apart, so the text
// is refused as a whole (reason `duplicate`) instead of guessed at.
//
// Only a collection read exactly as `getCollection('literal')` (the filter argument and `filter` / `sort` / `slice` / `reverse`
// after it keep every entry's own words) is followed. Anything else the page does with the list (`map` to new objects, a
// second source, a computed name) leaves the text refused by the reasons the tracing already names.
// Pure: this module reads the page's source and the entries it is handed; the host reads and writes the files.

import { parser } from '@lezer/javascript';
import type { SyntaxNode } from '@lezer/common';
import { assert } from '../../../shared/core/assert';
import { LIMITS, PLATFORM_LIMITS } from '../../../shared/core/limits';
import { CANVAS_TEXT_LIMIT } from '../../../shared/properties/canvasText';
import { parseBoundPath } from '../../editor/boundText';
import type { LoopHead } from './canvasBoundSites';

export const COLLECTION_TEXT_LIMITS = {
  /** Entries of one collection offered as texts: all of them. */
  entriesMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Steps of the field path under `data`. */
  fieldDepthMax: PLATFORM_LIMITS.arrayLengthMax,
  /** Characters of the frontmatter that are read. */
  frontmatterCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  /** Calls chained after `getCollection(...)` that are read through. */
  chainMax: 8,
} as const;

/** One entry of a collection as the host read it: its id, the file it lives in (project relative) and its parsed data. */
export interface BoundCollectionEntry {
  readonly id: string;
  readonly file: string;
  readonly data: unknown;
}

/** What the host gives the canvas to follow and write the entries of a content collection. */
export interface BoundCollectionHost {
  /** The entries of a collection the editor may write, or undefined when it is unknown, read only, or its ids are guesses. */
  readonly entries: (collection: string) => Promise<readonly BoundCollectionEntry[] | undefined>;
  /**
   * Replaces one string field of one entry as one undo step, only while the entry still holds `before` there.
   * Throws when the entry changed, no longer validates, or cannot be written.
   */
  readonly writeField: (write: {
    readonly collection: string;
    readonly id: string;
    readonly file: string;
    readonly fields: readonly string[];
    readonly before: string;
    readonly after: string;
  }) => Promise<void>;
}

/** One entry's words for a text of a loop: what to match on the canvas, and where typing goes. */
export interface CollectionItem {
  readonly collection: string;
  readonly id: string;
  readonly file: string;
  /** The field path inside the entry's data: `['title']`, `['hero', 'heading']`. */
  readonly fields: readonly string[];
  readonly value: string;
}

export type CollectionTexts = { readonly kind: 'items'; readonly items: readonly CollectionItem[] } | { readonly kind: 'duplicate'; readonly file: string };

const KEEPS_ENTRIES = new Set(['filter', 'slice', 'sort', 'toSorted', 'reverse', 'toReversed']);
const LIST_NAME = /^[A-Za-z_$][\w$]*$/;
const COLLECTION_NAME = /^[\w-]+$/;
const typescript = parser.configure({ dialect: 'ts' });

/** The collection the top-level `const <list>` of the page's frontmatter holds, or undefined when it holds anything else. */
export function collectionOfList(source: string, list: string): string | undefined {
  if (!LIST_NAME.test(list)) {
    return undefined;
  }
  const code = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1];
  if (code === undefined || code.length > COLLECTION_TEXT_LIMITS.frontmatterCharsMax) {
    return undefined;
  }
  if (!/import\s*\{[^}]*\bgetCollection\b[^}]*\}\s*from\s*['"]astro:content['"]/.test(code)) {
    return undefined;
  }
  const tree = typescript.parse(code);
  let found: string | undefined;
  let definitions = 0;
  let invalid = false;
  tree.iterate({
    enter: (entry) => {
      if (entry.type.isError) {
        invalid = true;
      }
      if (entry.name === 'VariableDefinition' && code.slice(entry.from, entry.to) === list) {
        definitions += 1;
        const declaration = entry.node.parent;
        if (declaration?.name === 'VariableDeclaration' && declaration.parent?.name === 'Script' && declaration.firstChild?.name === 'const') {
          found = collectionRead(code, declaration.getChild('Equals')?.nextSibling ?? undefined, 0);
        }
      }
    },
  });
  // A name written more than once, or a file that does not parse, is not read: the list could be anything.
  return !invalid && definitions === 1 ? found : undefined;
}

// `await getCollection('blog')`, parenthesised, with the calls that only keep or reorder entries chained after it.
function collectionRead(code: string, node: SyntaxNode | undefined, depth: number): string | undefined {
  assert(depth <= LIMITS.treeDepthMax, 'A collection chain stays within the tree depth bound');
  if (node === undefined || depth > COLLECTION_TEXT_LIMITS.chainMax + 4) {
    return undefined;
  }
  switch (node.name) {
    case 'ParenthesizedExpression':
      return collectionRead(code, node.firstChild?.nextSibling ?? undefined, depth + 1);
    case 'AwaitExpression':
      return collectionRead(code, node.lastChild ?? undefined, depth + 1);
    case 'CallExpression':
      return collectionCall(code, node, depth);
    default:
      return undefined;
  }
}

function collectionCall(code: string, call: SyntaxNode, depth: number): string | undefined {
  const callee = call.firstChild;
  if (callee === null) {
    return undefined;
  }
  if (callee.name === 'VariableName') {
    const name = callee.nextSibling?.name === 'ArgList' ? callee.nextSibling.firstChild?.nextSibling : undefined;
    const literal = name?.name === 'String' ? code.slice(name.from + 1, name.to - 1) : undefined;
    return callee !== null && code.slice(callee.from, callee.to) === 'getCollection' && literal !== undefined && COLLECTION_NAME.test(literal)
      ? literal
      : undefined;
  }
  if (callee.name === 'MemberExpression') {
    const method = callee.lastChild;
    const keeps = method?.name === 'PropertyName' && KEEPS_ENTRIES.has(code.slice(method.from, method.to));
    return keeps ? collectionRead(code, callee.firstChild ?? undefined, depth + 1) : undefined;
  }
  return undefined;
}

/** The fields an expression reads from the loop's item: `post.data.title` is `['title']`. Undefined for anything but plain `item.data.field…` keys. */
export function collectionFieldsOf(expression: string, item: string): readonly string[] | undefined {
  const path = parseBoundPath(expression);
  if (path === undefined || path.root !== item || path.steps.length < 2 || path.steps.length > COLLECTION_TEXT_LIMITS.fieldDepthMax + 1) {
    return undefined;
  }
  const names: string[] = [];
  for (const step of path.steps) {
    if (step.kind !== 'key') {
      return undefined;
    }
    names.push(step.name);
  }
  const [data, ...fields] = names;
  return data === 'data' && fields.length > 0 ? fields : undefined;
}

/** The string at `fields` of an entry's data, or undefined when the data holds anything else there. */
export function collectionFieldValue(data: unknown, fields: readonly string[]): string | undefined {
  let value = data;
  for (const field of fields) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return undefined;
    }
    value = Object.getOwnPropertyDescriptor(value, field)?.value;
  }
  return typeof value === 'string' ? value : undefined;
}

/**
 * Every entry's words for `expression` printed inside `loops`, when the innermost loop reads a collection and the expression is
 * one of the item's data fields. Undefined when it is not a collection loop (the other source kinds follow), so the caller goes on.
 */
export async function collectionTexts(
  source: string,
  host: BoundCollectionHost,
  loops: readonly LoopHead[],
  expression: string,
): Promise<CollectionTexts | undefined> {
  const loop = loops.length === 1 ? loops[0] : undefined;
  const collection = loop === undefined ? undefined : collectionOfList(source, loop.list);
  const fields = loop === undefined ? undefined : collectionFieldsOf(expression, loop.item);
  if (collection === undefined || fields === undefined) {
    return undefined;
  }
  const entries = await host.entries(collection);
  if (entries === undefined) {
    return undefined;
  }
  const items: CollectionItem[] = [];
  for (const entry of entries.slice(0, COLLECTION_TEXT_LIMITS.entriesMax)) {
    const value = collectionFieldValue(entry.data, fields);
    if (value !== undefined && value.trim() !== '' && value.length <= CANVAS_TEXT_LIMIT) {
      items.push({ collection, id: entry.id, file: entry.file, fields, value });
    }
  }
  assert(items.length <= COLLECTION_TEXT_LIMITS.entriesMax, 'Collection texts stay within the entry bound');
  const words = new Set(items.map((item) => item.value.trim()));
  if (words.size < items.length) {
    return { kind: 'duplicate', file: items[0]?.file ?? '' };
  }
  return { kind: 'items', items };
}
