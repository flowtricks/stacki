// The facts a file establishes about the names a chip can start with, indexed
// once per scope so every chip on screen is a map lookup. Two halves, matching
// the resolver's first two priorities (chipKind.ts):
//
// - roots, read from the file without running it: what each import is by its
//   file type (an image, a component, text from a `?raw` import), what each
//   declaration is by the literal it is written as, each prop by its declared
//   type, and what an imported module's export holds when the host read it;
// - nodes, the data tree the picker draws (dataTree), whose kinds come from the
//   values the dev server sampled and the shapes the frontmatter spells out.

import { assert } from '../../../shared/core/assert';
import { dataTree, parseDeclarations, sampleKind, type DataContext, type TreeNode } from '../../editor/dataSuggest';
import type { ImportLike } from '../../editor/dataSource';
import { isImagePathText } from '../../editor/imageValue';
import type { ImportedValue } from '../../editor/importedValues';
import type { SchemaField } from '../../editor/dataScope';
import { isWebAddress, kindOfExpression } from './chipExpression';
import { isDecisive, type ChipScope } from './chipKind';
import { CHIP_KIND_LIMITS, type ChipKind, type ChipValue } from './chipKindTypes';

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?)$/i;
const COMPONENT_EXTENSION = /\.(?:astro|tsx|jsx|svelte|vue)$/i;
// Files whose text is markup: an SVG drawing or a piece of HTML.
const MARKUP_FILE = /\.(?:svg|html?)$/i;
// Text that starts with a tag (`<svg viewBox…`, `<p>`) is markup rather than words.
const MARKUP_TEXT = /^\s*<(?:[A-Za-z][\w:-]*|!--)/;
// A query that turns any file into its text or its address: `?raw`, `?url`, `?inline`.
const TEXT_QUERY = /^(?:raw|url|inline)$/i;
// Astro's own image components, the only capitalized imports whose kind is certain without a file type.
const ASTRO_COMPONENTS = new Set(['Image', 'Picture', 'Code', 'Debug', 'Font', 'ClientRouter', 'ViewTransitions']);

/** What one import is by the module it names: undefined when the module type does not say. */
export function kindOfImport(imp: ImportLike): ChipValue | undefined {
  const spec = imp.path ?? '';
  const name = imp.name ?? '';
  if (imp.typeOnly === true || spec === '' || name === '') {
    return undefined;
  }
  const queryAt = spec.indexOf('?');
  const file = queryAt < 0 ? spec : spec.slice(0, queryAt);
  const query = queryAt < 0 ? '' : spec.slice(queryAt + 1);
  const named = imp.named === true;
  if (query.split('&').some((part) => TEXT_QUERY.test(part))) {
    return rawTextKind(file, query);
  }
  if (IMAGE_EXTENSION.test(file)) {
    // Only the default export of an image file is the image itself.
    return named ? undefined : { kind: 'image', detail: baseName(file), source: file };
  }
  if (COMPONENT_EXTENSION.test(file)) {
    return named ? undefined : { kind: 'component', detail: name };
  }
  if (spec === 'astro:assets' || spec === 'astro:components' || spec === 'astro:transitions/client') {
    return ASTRO_COMPONENTS.has(imp.imported ?? name) ? { kind: 'component', detail: name } : undefined;
  }
  return undefined;
}

function baseName(file: string): string {
  const cut = file.lastIndexOf('/');
  return cut < 0 ? file : file.slice(cut + 1);
}

/** The kind a value the app holds is: a sampled value, or a JSON module's data. */
export function kindOfValue(value: unknown): ChipValue {
  if (value === null || value === undefined) {
    return { kind: 'empty' };
  }
  if (typeof value === 'string') {
    return { kind: 'text' };
  }
  if (typeof value === 'number') {
    return { kind: 'number' };
  }
  if (typeof value === 'boolean') {
    return { kind: 'boolean' };
  }
  if (Array.isArray(value)) {
    return { kind: 'list', count: value.length };
  }
  if (sampleKind(value) === 'date') {
    return { kind: 'date' };
  }
  if (typeof value === 'object') {
    return { kind: 'object', count: Object.keys(value).length };
  }
  return { kind: 'unknown' };
}

function kindOfImportedValue(value: ImportedValue): ChipValue {
  switch (value.kind) {
    case 'literal':
      return kindOfExpression(value.text);
    case 'data':
      return kindOfValue(value.value);
    case 'function':
      return { kind: 'function' };
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

// The words the data tree and a prop's schema use for a kind, as the chip's kinds.
const TREE_KINDS: ReadonlyMap<string, ChipKind> = new Map<string, ChipKind>([
  ['text', 'text'],
  ['markup', 'markup'],
  ['string', 'text'],
  ['enum', 'text'],
  ['number', 'number'],
  ['boolean', 'boolean'],
  ['list', 'list'],
  ['object', 'object'],
  ['rest props', 'object'],
  ['date', 'date'],
  ['image', 'image'],
  ['image url', 'image'],
  ['function', 'function'],
  ['empty', 'empty'],
]);

/** A data tree or schema kind as a chip kind; `unknown` for one with no fixed meaning (`value`, `imported`). */
export function chipKindOfTreeKind(kind: string): ChipKind {
  return TREE_KINDS.get(kind) ?? 'unknown';
}

// The field kinds strong enough to stand in for a chip whose value is not known. A text field is left out:
// any value can be printed into text, so a text field says nothing about what its chip holds.
const EXPECTABLE: ReadonlySet<ChipKind> = new Set<ChipKind>(['image', 'number', 'boolean', 'list']);

/** The kind a field of `type` (a prop's type) tells a chip in it to fall back to, or undefined. */
export function expectedKindOfField(type: string | undefined): ChipKind | undefined {
  const kind = chipKindOfTreeKind(type ?? '');
  return EXPECTABLE.has(kind) ? kind : undefined;
}

/** The parts of a data tree node (or a picker's copy of one) its chip value is read from. */
export interface ChipNodeShape {
  readonly kind: string;
  readonly entryCount?: number | undefined;
  readonly children?: readonly { readonly key: string }[] | undefined;
  /** The sampled value as the tree previews it: text in quotes (`"https://…"`). */
  readonly preview?: string | undefined;
  /** The whole address of an image the sampled text names. */
  readonly image?: string | undefined;
}

// An Astro content entry: its id, its collection and its data, side by side.
function isEntry(node: ChipNodeShape): boolean {
  const keys = new Set((node.children ?? []).map((child) => child.key));
  if (keys.has('collection')) {
    return keys.has('data');
  }
  return false;
}

// An SVG or an HTML file read `?raw` is markup, written into the page with set:html; any other text query is text.
function rawTextKind(file: string, query: string): ChipValue {
  if (MARKUP_FILE.test(file)) {
    if (/(?:^|&)raw(?:&|$)/i.test(query)) {
      return { kind: 'markup' };
    }
  }
  return { kind: 'text' };
}

/** What a data tree node holds, as a chip's value: its kind, its count, an entry by its shape. */
export function chipValueOfNode(node: ChipNodeShape): ChipValue {
  if (isEntry(node)) {
    return { kind: 'entry' };
  }
  const kind = chipKindOfTreeKind(node.kind);
  if (kind === 'text') {
    return textValueOfNode(node);
  }
  if (kind === 'list') {
    return { kind, count: node.entryCount ?? node.children?.length };
  }
  if (kind === 'object') {
    return { kind, count: node.children?.length };
  }
  return { kind };
}

// Sampled text that names an image is the image; a whole web address is a link; the rest is text.
function textValueOfNode(node: ChipNodeShape): ChipValue {
  if (node.image !== undefined && node.image !== '') {
    return { kind: 'image' };
  }
  const preview = node.preview ?? '';
  // A clipped preview keeps its start: markup is known by its first tag.
  if (MARKUP_TEXT.test(preview.slice(1))) {
    if (preview.startsWith('"')) {
      return { kind: 'markup' };
    }
  }
  if (preview.length >= 2 && preview.startsWith('"') && preview.endsWith('"')) {
    const words = preview.slice(1, -1);
    // A path to an image file is an image; a clipped preview (ending in an ellipsis) lost its extension and stays text.
    if (isImagePathText(words)) {
      return { kind: 'image' };
    }
    if (isWebAddress(words)) {
      return { kind: 'link' };
    }
  }
  return { kind: 'text' };
}

/** Every node of `tree` by path, breadth first, at most scopeNodesMax of them. */
export function indexTree(tree: readonly TreeNode[]): Map<string, ChipValue> {
  const out = new Map<string, ChipValue>();
  const pending: TreeNode[] = [...tree];
  for (let index = 0; index < pending.length; index++) {
    if (out.size < CHIP_KIND_LIMITS.scopeNodesMax) {
      const node = pending[index];
      assert(node !== undefined, 'indexTree: a queued node');
      if (!out.has(node.path)) {
        out.set(node.path, chipValueOfNode(node));
      }
      for (const child of node.children ?? []) {
        if (pending.length < CHIP_KIND_LIMITS.scopeNodesMax) {
          pending.push(child);
        }
      }
    } else {
      break;
    }
  }
  assert(out.size <= CHIP_KIND_LIMITS.scopeNodesMax, 'indexTree: node limit');
  return out;
}

function schemaValue(field: SchemaField): ChipValue | undefined {
  if (field.shapeIsList === true) {
    return { kind: 'list' };
  }
  const kind = chipKindOfTreeKind(field.type ?? '');
  return isDecisive(kind) ? { kind } : undefined;
}

/** The scan half: imports, declarations, imported values and props, by name. */
export function scanRoots(context: DataContext): Map<string, ChipValue> {
  const roots = new Map<string, ChipValue>();
  const put = (name: string, value: ChipValue | undefined): void => {
    if (value !== undefined) {
      if (isDecisive(value.kind)) {
        roots.set(name, value);
      }
    }
  };
  for (const field of context.propsSchema ?? []) {
    put(field.name, schemaValue(field));
  }
  for (const [name, initializer] of parseDeclarations(context.frontmatter ?? '')) {
    put(name, initializer.length <= CHIP_KIND_LIMITS.expressionCharsMax ? kindOfExpression(initializer) : undefined);
  }
  for (const [name, value] of Object.entries(context.importedValues ?? {})) {
    put(name, kindOfImportedValue(value));
  }
  // An import's file type outranks a guess from its module: it is certain.
  for (const imp of context.imports ?? []) {
    put(imp.name ?? '', kindOfImport(imp));
  }
  for (const value of roots.values()) {
    assert(isDecisive(value.kind), 'scanRoots: a root says what it is or is left out');
  }
  return roots;
}

/** The whole scope for `context`: roots read from the file, nodes from the data tree. */
export function chipScopeOf(context: DataContext): ChipScope {
  const roots = scanRoots(context);
  const nodes = indexTree(treeOf(context));
  assert(nodes.size <= CHIP_KIND_LIMITS.scopeNodesMax, 'chipScopeOf: node limit');
  return { roots, nodes };
}

function treeOf(context: DataContext): readonly TreeNode[] {
  try {
    return dataTree(context);
  } catch (error: unknown) {
    // A half-written frontmatter can stop the tree, as it does the field's completions (scopeCompletions);
    // a chip then keeps the facts the scan established, and the picker shows the failure where it is opened.
    void error;
    return [];
  }
}
