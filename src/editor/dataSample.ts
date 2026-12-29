// Sample data as the pickers show it: a value at a path, its kind and a short
// preview, the references it needs loaded, and the tree of its fields
// (dataSuggest.ts).

import { LIMITS } from '../../shared/core/limits';
import { toRecord, toArray } from '../../shared/core/record';
import { ENGLISH_TRANSLATE } from '../../shared/properties/i18n/englishTranslator';
import { englishText, messageRef, type MessageKey, type Translator, type TypedMessageRef } from '../../shared/properties/i18n/messageRef';
import type { FrontmatterPart } from './dataParts';
import { isImageMetadata } from './imageValue';
import { parseDeclarations, firstObjectIn, objectEntries, kindOf, parseDestructures, referenceCallIn } from './dataSource';

/** One step of a data path, and where in the path's text it ends. */
export interface PathStep {
  readonly key: string | number;
  readonly end: number;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
// `.name`, `[0]`, or `["name"]` (a field a dot can't reach: `campus-description`).
const STEP = /^(?:\.?([A-Za-z_$][\w$]*)|\[(\d+)\]|\[("(?:[^"\\]|\\.)*")\])/;

/** A data path's steps: `post.data["campus-name"][0]` → post, data, campus-name, 0. */
export function pathSteps(path: string): readonly PathStep[] | undefined {
  const steps: PathStep[] = [];
  let at = 0;
  // Each step consumes at least one character, so the text's length bounds the loop.
  while (at < path.length) {
    const match = STEP.exec(path.slice(at));
    if (match === null || (steps.length === 0 && path.charAt(at) === '.')) {
      return undefined;
    }
    at += match[0].length;
    const quoted: unknown = match[3] === undefined ? undefined : JSON.parse(match[3]);
    const key = match[1] ?? (match[2] === undefined ? (typeof quoted === 'string' ? quoted : undefined) : Number(match[2]));
    if (key === undefined) {
      return undefined;
    }
    steps.push({ key, end: at });
  }
  return steps;
}

/** A field's path under its parent's: `.title`, or `["campus-name"]` when a dot can't reach it. */
export function childPath(base: string, key: string): string {
  return IDENTIFIER.test(key) ? `${base}.${key}` : `${base}[${JSON.stringify(key)}]`;
}

/** The value at a path inside sampled data: `post.data.author` → {id, collection}. */
export function sampleAt(sample: unknown, path: unknown): unknown {
  const steps = pathSteps(String(path || ''));
  if (steps === undefined) {
    return undefined;
  }
  let current: unknown = sample;
  for (const step of steps) {
    if (typeof step.key === 'number') {
      current = toArray(current)?.[step.key];
    } else {
      current = toRecord(current)?.[step.key];
    }
    if (current === undefined) {
      return undefined;
    }
  }
  return current;
}

// What an Astro reference looks like once it is data: the entry it points to,
// named by collection and id, with nothing loaded yet.
export const isRef = (candidate: unknown): candidate is { id: string; collection: string } => {
  const record = toRecord(candidate);
  return record !== undefined && typeof record['id'] === 'string' && typeof record['collection'] === 'string' && record['data'] === undefined;
};

/** How a fetched entry is keyed. One per collection+id, so refs to the same entry share. */
export const sampleKey = (collection: string, id?: string): string => (id ? `${collection}#${id}` : collection);

/**
 * How the entry at a position in a collection is keyed: `stats[2]`, written as
 * the page's code would index it. A collection name is a bare word (the data
 * route refuses anything else), so this never collides with `sampleKey`.
 */
export const entrySampleKey = (collection: string, index: number): string => `${collection}[${index}]`;

export interface ReferenceNeed {
  readonly key: string;
  readonly collection: string;
  readonly id: string;
}

/**
 * The entries this file resolves by reference — `const author = await
 * getEntry(post.data.author)` — as {key, collection, id} to fetch. Needs the
 * props sample, since the reference's target is in the data, not the source.
 */
export function referencesInScope(frontmatter: string | undefined, propsSample: unknown): ReferenceNeed[] {
  if (!propsSample) {
    return [];
  }
  const out: ReferenceNeed[] = [];
  const seen = new Set<string>();
  const consider = (valueText: string): void => {
    const call = referenceCallIn(valueText);
    if (!call) {
      return;
    }
    const at = sampleAt(propsSample, call.path);
    const list = toArray(at);
    const ref = list ? list.find(isRef) : at;
    if (!isRef(ref)) {
      return;
    }
    const key = sampleKey(ref.collection, ref.id);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    out.push({ key, collection: ref.collection, id: ref.id });
  };
  for (const [, value] of parseDeclarations(frontmatter ?? '')) {
    consider(value);
  }
  for (const destructure of parseDestructures(frontmatter ?? '')) {
    consider(destructure.from);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Sampled data, as something to show: what a value IS, and what is inside it.
// ---------------------------------------------------------------------------

// The markers the dev-server sampler leaves behind for what JSON can't hold.
// See PATHS_ENDPOINT in electron/preview/markerConfig.ts.
export const marker = (value: unknown): string | undefined => {
  const tag = toRecord(value)?.['__stacki'];
  return typeof tag === 'string' ? tag : undefined;
};

export function sampleKind(sample: unknown): string {
  // A sampled JSON `null` is data the dev server sent; it reads as empty.
  if (sample === null || sample === undefined) {
    return 'empty';
  }
  if (Array.isArray(sample)) {
    return 'list';
  }
  if (typeof sample === 'object') {
    return marker(sample) ?? 'object';
  }
  if (typeof sample === 'string') {
    return 'text';
  }
  if (typeof sample === 'number') {
    return 'number';
  }
  if (typeof sample === 'boolean') {
    return 'boolean';
  }
  return 'empty';
}

// Bookkeeping Astro puts on a content entry: where the file is, what its hash
// is, the rendered HTML. Real keys, and never what anyone means to bind — they
// would sit at the top of every entry, above the fields that matter.
export const ENTRY_INTERNALS = new Set(['filePath', 'digest', 'rendered', 'deferredRender', 'legacyId', 'assetImports']);
export const isEntry = (entry: Record<string, unknown>): boolean => 'collection' in entry && 'data' in entry;
export const shownKeys = (sample: unknown): string[] => {
  const record = toRecord(sample) ?? {};
  return isEntry(record) ? Object.keys(record).filter((key) => !ENTRY_INTERNALS.has(key)) : Object.keys(record);
};

export const clip = (text: unknown, max: number): string => (String(text).length > max ? `${String(text).slice(0, max)}…` : String(text));

// One line saying what a value IS — the thing a designer reads down the right
// of the picker to find the field they mean. A container says how much is in
// it rather than showing a wall of JSON; that's what expanding it is for.
export function samplePreview(sample: unknown): string {
  const kind = sampleKind(sample);
  if (kind === IMAGE_MARKER) {
    return imageMarkerOf(sample)?.file ?? '';
  }
  if (kind === CODE_MARKER) {
    return '';
  }
  if (kind === 'date') {
    const value = toRecord(sample)?.['value'];
    return value ? String(value).slice(0, 10) : 'date';
  }
  if (kind === 'deep') {
    return 'deeper…';
  }
  if (kind === 'more') {
    return `${String(toRecord(sample)?.['count'])} more`;
  }
  if (kind === 'empty') {
    return '—';
  }
  if (kind === 'text') {
    return sample === '' ? '""' : clip(`"${String(sample)}"`, 42);
  }
  if (kind === 'number' || kind === 'boolean') {
    return String(sample);
  }
  if (kind === 'list') {
    const list = toArray(sample) ?? [];
    const more = list.find((x) => marker(x) === 'more');
    const shown = list.length - (more ? 1 : 0);
    const count = toRecord(more)?.['count'];
    const total = more ? shown + (typeof count === 'number' ? count : 0) : shown;
    return englishText(messageRef('editor.dataTree.items', { count: total }));
  }
  const keys = shownKeys(sample);
  return keys.length ? englishText(messageRef('editor.dataTree.fields', { count: keys.length })) : '{}';
}

/**
 * The words of `samplePreview` as a reference the picker translates, or undefined when the preview is the value itself (`"hello"`, `42`) or a
 * symbol. `samplePreview` stays the English line: search matches against it and logs print it.
 */
export function samplePreviewRef(sample: unknown): TypedMessageRef | undefined {
  const kind = sampleKind(sample);
  if (kind === 'date') {
    return toRecord(sample)?.['value'] ? undefined : messageRef('editor.dataTree.kind.date');
  }
  if (kind === 'deep') {
    return messageRef('editor.dataTree.deeper');
  }
  if (kind === 'more') {
    return messageRef('editor.dataTree.more', { count: Number(toRecord(sample)?.['count']) });
  }
  if (kind === 'list') {
    const list = toArray(sample) ?? [];
    const more = list.find((x) => marker(x) === 'more');
    const shown = list.length - (more ? 1 : 0);
    const count = toRecord(more)?.['count'];
    return messageRef('editor.dataTree.items', { count: more ? shown + (typeof count === 'number' ? count : 0) : shown });
  }
  if (kind === 'object') {
    const count = shownKeys(sample).length;
    return count > 0 ? messageRef('editor.dataTree.fields', { count }) : undefined;
  }
  return undefined;
}

/** A tree node's preview in the language `translate` speaks: its reference when it has one, else the English line. */
export function previewText(node: Pick<TreeNode, 'preview' | 'previewRef'>, translate: Translator = ENGLISH_TRANSLATE): string {
  if (node.previewRef === undefined) {
    return node.preview;
  }
  return node.previewRef.params === undefined ? translate(node.previewRef.key) : translate(node.previewRef.key, node.previewRef.params);
}

/** The two fields a worded preview sets on a node: the English line in `preview`, the reference beside it in `previewRef`. */
export function previewFields(ref: TypedMessageRef): { readonly preview: string; readonly previewRef: TypedMessageRef } {
  return { preview: englishText(ref), previewRef: ref };
}

// The message that names each kind of tree node, for the kinds the picker draws as a word.
const TREE_KIND_KEYS: Readonly<Record<string, MessageKey>> = {
  text: 'editor.dataTree.kind.text',
  number: 'editor.dataTree.kind.number',
  boolean: 'editor.dataTree.kind.boolean',
  list: 'editor.dataTree.kind.list',
  object: 'editor.dataTree.kind.object',
  date: 'editor.dataTree.kind.date',
  image: 'editor.dataTree.kind.image',
  'image url': 'editor.dataTree.kind.imageUrl',
  imported: 'editor.dataTree.kind.imported',
  function: 'editor.dataTree.kind.function',
  value: 'editor.dataTree.kind.value',
  empty: 'editor.dataTree.kind.empty',
  'loop item': 'editor.dataTree.kind.loopItem',
};

/** The word a tree node's kind is drawn as, in the language `translate` speaks; a kind with no message (a schema's own type name) stays as it is. */
export function treeKindLabel(kind: string, translate: Translator = ENGLISH_TRANSLATE): string {
  const key = Object.hasOwn(TREE_KIND_KEYS, kind) ? TREE_KIND_KEYS[kind] : undefined;
  return key === undefined ? kind : translate(key);
}

// The data tree is as deep as the data: the bound is the nesting its walkers (and the stack) take, the same as a page's.
export const TREE_DEPTH_MAX = LIMITS.treeDepthMax;

/**
 * An import a pick writes before its path means anything: `exported` from the
 * module `spec`, read here as `name` (`import { SITE } from '@/consts'`). A
 * JSON file's data is its `default` export.
 */
export interface ImportNeed {
  readonly spec: string;
  readonly exported: string;
  readonly name: string;
}

export interface TreeNode {
  path: string;
  key: string;
  kind: string;
  preview: string;
  /** The same preview as a reference when it is worded ("3 items"), so the picker can translate it; `preview` is its English. */
  previewRef?: TypedMessageRef | undefined;
  children: TreeNode[] | undefined;
  section?: string;
  nav?: { index: number; count: number };
  /**
   * A list whose children are its entries (`[0]`, `[1]`, …): how many there
   * are, so the picker can show one at a time behind a pager rather than a
   * column of numbers. Counts the entries the picker can reach — a sampled
   * list's sampled ones, or a project collection's real total.
   */
  entryCount?: number;
  query?: { collection: string; name: string };
  /**
   * What picking anything under this node has to import first: an export of
   * a project data file the file does not import yet (projectDataSources.ts).
   */
  importNeed?: ImportNeed;
  /**
   * Why this row cannot be bound, when it cannot: an imported function is
   * something to call, and a binding to it would print the function itself.
   */
  unbindable?: string;
  /** `unbindable` as a reference the picker translates. */
  unbindableRef?: TypedMessageRef | undefined;
  /**
   * The type the value is declared with where the code writes one (`const label: string`, `x as Foo`), as written.
   * It wins over a kind guessed from the value; a type icon can read it.
   */
  declaredType?: string;
  /**
   * The code a value is written as when it cannot be known without running it
   * (`{formatPrice(price)}`): the row says "set in code" and its tooltip shows this.
   */
  code?: string;
  /** A muted word in the value column where there is no value to show: "not set". */
  note?: string;
  /** `note` as a reference the picker translates. */
  noteRef?: TypedMessageRef | undefined;
  /** A muted line under the name, as a reference the picker translates: the values a prop takes from the component it is handed to. */
  detailRef?: TypedMessageRef | undefined;
  /**
   * A data file export written as a list but computed (`[...a, ...b]`): it is a list,
   * and its items are known only to the code. The loop's Source menu lists it, disabled.
   */
  computedList?: boolean;
  lazy?: boolean;
  /** A project collection known to hold no entry, with no schema to say what one would hold. */
  noEntries?: boolean;
  /** An entry may leave this value out, so what is read beneath it is written with `?.` (entryFields.ts). */
  mayBeMissing?: boolean;
  /** The whole address of an image the value names: the preview is clipped. */
  image?: string;
  /** The module an imported image is read from (`../assets/hero.webp`): the picker draws its picture in the row's icon. */
  importSpec?: string;
  /**
   * The address the dev server serves an image's picture at (`/@fs/Users/…/hero.webp`, `/src/assets/hero.webp`): the picker
   * draws the picture from the project file it names.
   */
  imageAddress?: string;
  /**
   * The part of its group a root is listed under: `imports` for the file's asset imports, `imported-files` for the data
   * and code modules it imports (dataParts.ts). A root with none is the file's own variable or function.
   */
  part?: FrontmatterPart;
}

// A web address that names an image by its extension, or Sanity's image CDN.
const IMAGE_URL = /^https:\/\/(?:cdn\.sanity\.io\/images\/\S+|\S+\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#]\S*)?)$/i;

// A value the app has actually seen — every key is real, so the tree is the
// data rather than a guess at it.
export function fromSample(value: unknown, base: string, depth: number): TreeNode[] | undefined {
  if (depth >= TREE_DEPTH_MAX) {
    return undefined;
  }
  const kind = sampleKind(value);
  if (kind === 'object') {
    const record = toRecord(value) ?? {};
    const isImage = isImageMetadata(value);
    return shownKeys(value).map((key) => {
      const node = sampleNode(childPath(base, key), key, record[key], depth + 1);
      // The `src` of an image's metadata is the image's address: its row is an image url, not plain text,
      // read by its file name (`hero-pet.webp`, not `/@fs/Users/…/hero-pet.webp`) and drawn as its picture.
      return isImage && key === 'src' && node.kind === 'text' ? imageAddressNode(node, record[key]) : node;
    });
  }
  if (kind === 'list') {
    return (toArray(value) ?? [])
      .map((entry, i) => (marker(entry) === 'more' ? undefined : labelled(sampleNode(`${base}[${i}]`, String(i), entry, depth + 1), entry)))
      .filter((node): node is TreeNode => node !== undefined);
  }
  return undefined;
}

export function sampleNode(path: string, key: string, value: unknown, depth: number): TreeNode {
  const picture = imageMarkerOf(value);
  if (picture !== undefined) {
    // An imported image an instance passes: its file names it, and the picker draws its picture.
    return { path, key, kind: 'image', preview: picture.file, children: undefined, importSpec: picture.spec };
  }
  const code = codeMarkerOf(value);
  if (code !== undefined) {
    return { path, key, kind: 'value', preview: '', children: undefined, code, ...previewNote(messageRef('editor.dataTree.setInCode')) };
  }
  const children = fromSample(value, path, depth);
  if (isImageMetadata(value)) {
    // Astro's imported image (`{ src, width, height, format }`) is an image: one row, its picture and file name, picked as the
    // image itself, with its fields still open beneath it.
    const address = toRecord(value)?.['src'];
    const node: TreeNode = { path, key, kind: 'image', preview: typeof address === 'string' ? fileNameOf(address) : '', children };
    return typeof address === 'string' ? { ...node, imageAddress: address } : node;
  }
  const image = typeof value === 'string' && IMAGE_URL.test(value) ? value : undefined;
  const kind = sampleKind(value);
  const entryCount = kind === 'list' ? entryCountOf(children) : undefined;
  return {
    path,
    key,
    kind,
    preview: samplePreview(value),
    ...(samplePreviewRef(value) === undefined ? {} : { previewRef: samplePreviewRef(value) }),
    children: children && children.length ? children : undefined,
    ...(image === undefined ? {} : { image }),
    ...(entryCount === undefined ? {} : { entryCount }),
  };
}

// A list of records is a list of entries, browsed one at a time; a list of
// words or numbers reads best as it is, every value in a column.
function entryCountOf(children: readonly TreeNode[] | undefined): number | undefined {
  if (children === undefined) {
    return undefined;
  }
  if (children.length < 2) {
    return undefined;
  }
  return children.every((child) => child.children !== undefined) ? children.length : undefined;
}

// No live data, but the source says the shape outright: `const site = { … }`.
// A list contributes its FIRST item, which is the only one whose shape is
// knowable — and the one a loop over it will be handed.
export function fromLiteral(text: unknown, base: string, depth: number): TreeNode[] | undefined {
  if (depth >= TREE_DEPTH_MAX) {
    return undefined;
  }
  const trimmed = String(text || '').trim();
  if (trimmed.startsWith('{')) {
    const entries = objectEntries(trimmed);
    return entries.length ? entries.map((entry) => literalNode(childPath(base, entry.key), entry.key, entry.value, depth + 1)) : undefined;
  }
  if (trimmed.startsWith('[')) {
    const first = firstObjectIn(trimmed);
    if (!first) {
      return undefined;
    }
    const item = literalNode(`${base}[0]`, '0', first, depth + 1);
    return item.children ? [item] : undefined;
  }
  return undefined;
}

export function literalNode(path: string, key: string, valueText: unknown, depth: number): TreeNode {
  const trimmed = String(valueText || '').trim();
  const kind = kindOf(trimmed) || 'value';
  const children = fromLiteral(trimmed, path, depth);
  return {
    path,
    key,
    kind,
    // A literal IS its value, so it shows it. Anything else is an expression
    // — `await getEntry(post.data.author)` — and putting that in the value
    // column is showing a designer the code the picker exists to avoid.
    preview: kind === 'text' || kind === 'number' || kind === 'boolean' ? clip(trimmed, 42) : '',
    children: children && children.length ? children : undefined,
  };
}

/**
 * The markers an instance's resolved props carry where a value is not plain
 * data (instanceProps.ts): an imported image, by its module and file name, and
 * a value only the code can work out, by the code it is written as.
 */
export const IMAGE_MARKER = 'image';
export const CODE_MARKER = 'code';

/** An imported image as a sampled value: `{ __stacki: 'image', spec, file }`. */
export function imageMarker(spec: string): Readonly<Record<string, string>> {
  const file = spec.split('?')[0]?.split('/').pop() ?? spec;
  return { __stacki: IMAGE_MARKER, spec, file };
}

/** A value written as code that cannot be read without running it: `{ __stacki: 'code', text }`. */
export function codeMarker(text: string): Readonly<Record<string, string>> {
  return { __stacki: CODE_MARKER, text: clip(text, CODE_TEXT_CHARS_MAX) };
}

// A tooltip holds the code on one line; a longer expression is clipped.
const CODE_TEXT_CHARS_MAX = 200;

function imageMarkerOf(value: unknown): { readonly spec: string; readonly file: string } | undefined {
  if (marker(value) !== IMAGE_MARKER) {
    return undefined;
  }
  const record = toRecord(value);
  const spec = record?.['spec'];
  const file = record?.['file'];
  if (typeof spec === 'string') {
    if (typeof file === 'string') {
      return { spec, file };
    }
  }
  return undefined;
}

function codeMarkerOf(value: unknown): string | undefined {
  if (marker(value) !== CODE_MARKER) {
    return undefined;
  }
  const text = toRecord(value)?.['text'];
  return typeof text === 'string' ? text : undefined;
}

function previewNote(ref: TypedMessageRef): { readonly note: string; readonly noteRef: TypedMessageRef } {
  return { note: englishText(ref), noteRef: ref };
}

// The fields that name an item of a written-out list, in the order one is looked for.
const LABEL_KEYS = ['label', 'title', 'name', 'heading', 'text'] as const;

/**
 * An item of a list of plain objects (`buttons[0]`) read by what names it, "Book a
 * visit", rather than by how many fields it has: a list of buttons is a list of
 * their labels to the person looking for one. A content entry keeps its count.
 */
function labelled(node: TreeNode, entry: unknown): TreeNode {
  const record = toRecord(entry);
  if (record === undefined) {
    return node;
  }
  if (sampleKind(entry) !== 'object') {
    return node;
  }
  if (isEntry(record)) {
    return node;
  }
  for (const key of LABEL_KEYS) {
    const value = record[key];
    if (typeof value === 'string') {
      if (value !== '') {
        // The count's worded preview gives way to the label.
        return { ...node, preview: clip(`"${value}"`, 42), previewRef: undefined };
      }
    }
  }
  return node;
}

// The file an address names, without the dev server's query (`?v=…`, `?origW=…`): what a person calls the picture.
export function fileNameOf(address: string): string {
  const bare = address.split(/[?#]/)[0] ?? address;
  const name = bare.slice(bare.lastIndexOf('/') + 1);
  return name === '' ? address : decodeURIComponentSafe(name);
}

function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

// An image's `src` row: the address kept for its picture, the file name as its value.
function imageAddressNode(node: TreeNode, address: unknown): TreeNode {
  if (typeof address !== 'string') {
    return { ...node, kind: 'image url' };
  }
  return { ...node, kind: 'image url', preview: `"${fileNameOf(address)}"`, imageAddress: address };
}
