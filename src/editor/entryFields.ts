// The fields a collection's schema declares, laid under the fields read from one of its entries.
//
// Why: an entry holds only the fields somebody filled in. A field just added to a collection, an optional one the
// sampled entry leaves out, and every field of a collection with no entries yet were missing from the binding picker,
// though a page can bind to them. The schema names them all, so the picker lists the two together:
//   - What was read wins: its rows keep their values, their order and everything beneath them.
//   - A declared field with no value is added after them, with the kind its schema gives it and the word "empty".
//   - A field the schema lets an entry leave out marks its row `mayBeMissing`, which is what makes a binding beneath it
//     written with `?.` (`post.data.seo?.title`): without it, one entry with no `seo` stops the whole page.
//
// The schema is read by the CMS panel's own reader (src/features/content/contentSchema.ts), which the app layer runs
// (src/app/state/pickerCollections.ts). `EntryField` is the part of its answer the picker reads, so this layer needs no
// reader of its own. A schema that cannot be read has no fields here, and the picker shows what was sampled, as before.

import { assert } from '../../shared/core/assert';
import { toArray, toRecord } from '../../shared/core/record';
import { englishText, messageRef } from '../../shared/properties/i18n/messageRef';
import { TREE_DEPTH_MAX, childPath, previewFields, sampleKind, type TreeNode } from './dataSample';

/** One declared field, as the CMS panel's schema reader describes it (FieldDescriptor). */
export interface EntryField {
  readonly key: string | undefined;
  readonly control: string;
  readonly required: boolean;
  readonly nullable: boolean;
  /** The page reads what a transform makes of the value, which the schema does not say. */
  readonly transform?: boolean;
  readonly default?: unknown;
  readonly const?: unknown;
  readonly options?: readonly unknown[];
  /** The definition this field is, when the schema holds itself. */
  readonly recursive?: string;
  readonly fields?: readonly EntryField[];
  readonly item?: EntryField;
}

/** A collection of the project, as the picker needs it. */
export interface PickerCollection {
  readonly name: string;
  /** How many entries it holds; absent when only running its loader would tell. */
  readonly count?: number;
  /** What its schema declares; absent when it has none, or one that could not be read. */
  readonly fields?: readonly EntryField[];
}

export type PickerCollections = ReadonlyMap<string, PickerCollection>;

/** The rows of `node`, sampled from `value`, with what the schema of each entry in it adds. A value that is no entry is left as it is. */
export function withEntryFields(node: TreeNode, value: unknown, collections: PickerCollections): TreeNode {
  const entries = toArray(value);
  if (entries === undefined) {
    return entryWithFields(node, value, collections);
  }
  if (node.children === undefined) {
    return node;
  }
  const children = node.children.map((child) => entryWithFields(child, entries[Number(child.key)], collections));
  assert(children.length === node.children.length, 'withEntryFields: a list keeps its entries');
  return { ...node, children };
}

function entryWithFields(node: TreeNode, value: unknown, collections: PickerCollections): TreeNode {
  const collection = toRecord(value)?.['collection'];
  const fields = typeof collection === 'string' ? collections.get(collection)?.fields : undefined;
  return fields === undefined ? node : withDataFields(node, 'data', fields);
}

/** `node` with `fields` laid under its `key` child, where a page keeps an entry's own fields (`data`). */
export function withDataFields(node: TreeNode, key: string, fields: readonly EntryField[]): TreeNode {
  if (node.children === undefined) {
    return node;
  }
  return { ...node, children: node.children.map((child) => (child.key === key ? withFields(child, fields, 1) : child)) };
}

/** The entry of a collection nothing was read from, as its schema describes it; undefined without a schema. */
export function declaredEntry(path: string, key: string, collection: PickerCollection | undefined): TreeNode | undefined {
  const fields = collection?.fields;
  if (fields === undefined) {
    return undefined;
  }
  // An entry still being read is not called empty: its rows say what each field holds until its values arrive.
  const state: RowState = collection?.count === 0 ? 'empty' : 'unread';
  const data = childPath(path, 'data');
  return {
    ...declaredRow(path, key, 'object', state),
    // With entries, the first one is there. Without, or when nobody can say, reading it must not stop the page.
    ...(collection?.count !== undefined && collection.count > 0 ? {} : { mayBeMissing: true }),
    children: [
      declaredRow(childPath(path, 'id'), 'id', 'text', state),
      declaredRow(childPath(path, 'collection'), 'collection', 'text', state),
      { ...declaredRow(data, 'data', 'object', state), children: declaredRows(data, fields, { state, depth: 1, open: new Set() }) },
    ],
  };
}

/**
 * How the row at `path` is written into code: its path, with `?.` after every value on the way that an entry may leave
 * out, so a missing one renders as nothing. A path the tree does not hold is written as it is.
 */
export function writtenPathOf(tree: readonly TreePathNode[], path: string): string {
  const trail = trailTo(tree, path);
  let written = '';
  let from = '';
  let guard = false;
  for (const node of trail) {
    const step = node.path.slice(from.length);
    written += guard ? `?.${step.replace(/^\./, '')}` : step;
    from = node.path;
    guard = node.mayBeMissing === true;
  }
  return trail.length === 0 ? path : written;
}

/** The list at `path` as a loop reads it: an empty list stands in for one that may be missing, which has no `.map`. */
export function writtenListOf(tree: readonly TreePathNode[], path: string): string {
  const written = writtenPathOf(tree, path);
  const last = trailTo(tree, path).at(-1);
  const missable = last?.mayBeMissing === true || written.includes('?.');
  return missable ? `(${written} ?? [])` : written;
}

interface TreePathNode {
  readonly path: string;
  readonly mayBeMissing?: boolean | undefined;
  readonly children: readonly TreePathNode[] | undefined;
}

// The rows from a root down to the one at `path`, or none when the tree does not hold it.
function trailTo(tree: readonly TreePathNode[], path: string): readonly TreePathNode[] {
  const trail: TreePathNode[] = [];
  let level: readonly TreePathNode[] = tree;
  // Each step lands on a longer part of the path, so the walk ends within its length.
  for (let steps = 0; steps <= path.length; steps++) {
    const node = level.find((candidate) => candidate.path === path) ?? level.find((candidate) => holds(candidate.path, path));
    if (node === undefined) {
      return [];
    }
    trail.push(node);
    if (node.path === path) {
      return trail;
    }
    level = node.children ?? [];
  }
  return [];
}

const holds = (parent: string, path: string): boolean => path.startsWith(`${parent}.`) || path.startsWith(`${parent}[`);

type RowState = 'empty' | 'unread';

interface Declaring {
  readonly state: RowState;
  readonly depth: number;
  /** The definitions being drawn: one that holds itself is drawn once, since it has no last level. */
  readonly open: ReadonlySet<string>;
}

/** A row with its declared fields laid under the ones it was read with. */
export function withFields(node: TreeNode, fields: readonly EntryField[], depth: number): TreeNode {
  assert(depth <= TREE_DEPTH_MAX, 'withFields: the tree is as deep as the sample, which is bounded');
  const read = node.children ?? [];
  const declared = new Map(fields.map((field) => [field.key, field]));
  const readKeys = new Set(read.map((child) => child.key));
  const kept = read.map((child) => {
    const field = declared.get(child.key);
    return field === undefined ? child : withField(child, field, depth + 1);
  });
  const missing = fields.filter((field) => field.key !== undefined && !readKeys.has(field.key));
  const children = [...kept, ...declaredRows(node.path, missing, { state: 'empty', depth: depth + 1, open: new Set() })];
  if (children.length === read.length) {
    return { ...node, children: node.children === undefined ? undefined : children };
  }
  return { ...node, ...previewFields(messageRef('editor.dataTree.fields', { count: children.length })), children };
}

function withField(node: TreeNode, field: EntryField, depth: number): TreeNode {
  if (node.kind === 'empty') {
    // A `null` in the file: the value is empty, and the schema still says what it would be.
    return declaredField(node.path, node.key, field, { state: 'empty', depth, open: new Set() });
  }
  const marked = canBeMissing(field) ? { ...node, mayBeMissing: true } : node;
  if (depth >= TREE_DEPTH_MAX) {
    return marked;
  }
  if (node.kind === 'object' && field.control === 'object') {
    return withFields(marked, field.fields ?? [], depth);
  }
  if (node.kind === 'list' && field.item !== undefined) {
    return withItems(marked, field, field.item, depth);
  }
  return marked;
}

function withItems(node: TreeNode, field: EntryField, item: EntryField, depth: number): TreeNode {
  if (node.children === undefined) {
    const declared = declaredItem(node.path, field, { state: 'empty', depth, open: new Set() });
    return declared === undefined ? node : { ...node, children: [declared] };
  }
  // Another entry's list may be shorter, so an item read by its place may not be there.
  return { ...node, children: node.children.map((child) => ({ ...withField(child, item, depth + 1), mayBeMissing: true })) };
}

function declaredRows(base: string, fields: readonly EntryField[], declaring: Declaring): TreeNode[] {
  return fields.flatMap((field) => (field.key === undefined ? [] : [declaredField(childPath(base, field.key), field.key, field, declaring)]));
}

function declaredField(path: string, key: string, field: EntryField, declaring: Declaring): TreeNode {
  const children = declaredChildren(path, field, declaring);
  return {
    ...declaredRow(path, key, kindOf(field), declaring.state),
    ...(canBeMissing(field) ? { mayBeMissing: true } : {}),
    children: children.length === 0 ? undefined : children,
  };
}

// What is inside a field nothing was read from, as a sampled one shows it.
function declaredChildren(path: string, field: EntryField, declaring: Declaring): TreeNode[] {
  if (declaring.depth >= TREE_DEPTH_MAX || field.transform === true) {
    return [];
  }
  const leaf = (key: string, kind: string): TreeNode => declaredRow(childPath(path, key), key, kind, declaring.state);
  switch (field.control) {
    case 'object': {
      const definition = field.recursive;
      if (definition !== undefined && declaring.open.has(definition)) {
        return [];
      }
      const open = definition === undefined ? declaring.open : new Set([...declaring.open, definition]);
      return declaredRows(path, field.fields ?? [], { ...declaring, depth: declaring.depth + 1, open });
    }
    case 'list':
    case 'references': {
      const item = declaredItem(path, field, declaring);
      return item === undefined ? [] : [item];
    }
    case 'reference':
      return [leaf('id', 'text'), leaf('collection', 'text')];
    case 'image':
      // What Astro makes of an image field (ImageMetadata). i18n-ignore: kind ids, not text.
      return [leaf('src', 'image url'), leaf('width', 'number'), leaf('height', 'number'), leaf('format', 'text')];
    default:
      return [];
  }
}

// The one item a list of records opens to, so its fields can be read and looped over; a list of words has none to show.
function declaredItem(path: string, field: EntryField, declaring: Declaring): TreeNode | undefined {
  const item = field.control === 'references' ? REFERENCE_ITEM : field.item;
  if (item === undefined) {
    return undefined;
  }
  const row = declaredField(`${path}[0]`, '0', item, { ...declaring, depth: declaring.depth + 1 });
  return row.children === undefined ? undefined : { ...row, mayBeMissing: true };
}

const REFERENCE_ITEM: EntryField = { key: undefined, control: 'reference', required: true, nullable: false };

function declaredRow(path: string, key: string, kind: string, state: RowState): TreeNode {
  const empty = messageRef('editor.dataTree.kind.empty');
  return { path, key, kind, preview: '', children: undefined, ...(state === 'empty' ? { note: englishText(empty), noteRef: empty } : {}) };
}

// An entry may leave the field out, or hold `null` for it. A default fills one left out.
function canBeMissing(field: EntryField): boolean {
  if (field.nullable) {
    return true;
  }
  return !field.required && field.default === undefined;
}

// The kind a sampled value of the field would have, which is what says whether a prop can take it.
function kindOf(field: EntryField): string {
  if (field.transform === true) {
    return 'value';
  }
  switch (field.control) {
    case 'image':
    case 'date':
    case 'boolean':
    case 'number':
      return field.control;
    case 'enum':
      return kindOfLiteral(field.options?.[0]);
    case 'const':
      return kindOfLiteral(field.const);
    case 'object':
    case 'record':
    case 'reference':
      return 'object';
    case 'list':
    case 'tags':
    case 'references':
      return 'list';
    case 'markdown':
    case 'code':
    case 'url':
    case 'email':
    case 'longtext':
    case 'text':
      return 'text';
    default:
      // A union, or a type the schema could not describe: it may hold anything, so every field can take it.
      return 'value';
  }
}

function kindOfLiteral(value: unknown): string {
  const kind = sampleKind(value);
  return kind === 'text' || kind === 'number' || kind === 'boolean' ? kind : 'value';
}
