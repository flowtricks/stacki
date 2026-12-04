// Which rows of the data picker a field can take, when the field takes one kind
// of value: a loop's Source or a list prop takes a list, a text prop takes text,
// a switch takes on or off. Every row of another kind is drawn dimmed, says
// why, and picks nothing (the picker's `disabled` tone, as an imported function
// is drawn). A row that holds a row the field can take (an entry holding a list)
// stays open to reach it, drawn as a row kept only for the way down; it is
// dimmed only when nothing beneath it could be taken.
//
// A row whose kind the tree cannot say (an import's value, a prop typed only in
// code, a value sampled as empty) is never dimmed: hiding a row that would have
// worked is worse than offering one that might not, the rule fitting a
// component's props follows too (newPropModel.ts). A field that takes anything
// passes no kind, and nothing is dimmed.
//
// Pure, so the rules are pinned by tests without a renderer.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import { BINDING_ACCEPTS, type BindingAccepts } from '../../../shared/properties/bindingAccepts';
import type { MessageKey } from '../../../shared/properties/i18n/messageRef';
import type { PropField } from '../../../shared/properties/propSchema';
import { MEDIA_WORDS, mediaWord } from '../../editor/fieldNames';
import { kindOfFormat, type StringFieldKind } from '../../editor/itemFields';
import { PROP_TAG_LIMITS, readPropTags } from '../../../shared/properties/propTags';
import { chipValueOfNode, type ChipNodeShape } from '../../ui/chipKind/chipScope';

/**
 * What a row can do for a field: be picked, be opened to reach a row that can
 * be, or neither (dimmed).
 */
export type RowFit = 'pick' | 'reach' | 'blocked';

/** A row of the picker's tree, as far as fitting reads it. */
export interface AcceptNode extends ChipNodeShape {
  readonly path: string;
  readonly key: string;
  readonly children?: readonly AcceptNode[] | undefined;
  readonly lazy?: boolean | undefined;
}

/** How each row of `tree` fits a field that takes `accepts`, by row; a row the map leaves out is picked as before. */
export type RowFits = ReadonlyMap<AcceptNode, RowFit>;

const NO_FITS: RowFits = new Map();

/**
 * Every row of `tree` with how it fits a field taking `accepts`. Undefined
 * `accepts` (a field that takes anything) answers an empty map: every row is
 * picked as it was. The row at `current`, the value the field holds now, is
 * never dimmed: the field already takes it, whatever its kind is read as.
 */
export function rowFitsOf(tree: readonly AcceptNode[], accepts: BindingAccepts | undefined, current?: string): RowFits {
  assert(tree.length <= LIMITS.treeNodesMax, 'rowFitsOf: the roots are bounded');
  if (accepts === undefined) {
    return NO_FITS;
  }
  assert(BINDING_ACCEPTS.includes(accepts), 'rowFitsOf: a known kind');
  const order = preorder(tree);
  const fits = new Map<AcceptNode, RowFit>();
  // Children before their parents: a row's fit reads its children's.
  for (let index = order.length - 1; index >= 0; index--) {
    const node = order[index];
    assert(node !== undefined, 'rowFitsOf: a visited row');
    fits.set(node, node.path === current ? 'pick' : fitOfRow(node, accepts, fits));
  }
  assert(fits.size <= order.length, 'rowFitsOf: one fit per row at most');
  return fits;
}

/** The kind of value a field takes, from its prop's declared type and name; undefined when it takes anything or the type does not say. */
export function acceptsOfField(
  field: Pick<PropField, 'type' | 'name' | 'codeKind' | 'numeric'> & { readonly valueType?: PropField['valueType']; readonly doc?: string | undefined },
): BindingAccepts | undefined {
  assert(field.name.length <= LIMITS.attrCharsMax, 'acceptsOfField: a field name is bounded');
  const accepts = acceptsOfType(field);
  assert(accepts === undefined || BINDING_ACCEPTS.includes(accepts), 'acceptsOfField: a known kind or none');
  return accepts;
}

/** The message a dimmed row says it is dimmed with: `This field takes a list`. */
export function acceptsReasonKey(accepts: BindingAccepts): MessageKey {
  switch (accepts) {
    case 'text':
      return 'props.dataPicker.accepts.text';
    case 'number':
      return 'props.dataPicker.accepts.number';
    case 'boolean':
      return 'props.dataPicker.accepts.boolean';
    case 'list':
      return 'props.dataPicker.accepts.list';
    case 'object':
      return 'props.dataPicker.accepts.object';
    case 'image':
      return 'props.dataPicker.accepts.image';
    case 'media':
      return 'props.dataPicker.accepts.media';
    default: {
      const exhaustive: never = accepts;
      return exhaustive;
    }
  }
}

/** The empty state's line when every row is of another kind: `Nothing here takes a list`. */
export function nothingTakesKey(accepts: BindingAccepts): MessageKey {
  switch (accepts) {
    case 'text':
      return 'props.dataPicker.nothingTakes.text';
    case 'number':
      return 'props.dataPicker.nothingTakes.number';
    case 'boolean':
      return 'props.dataPicker.nothingTakes.boolean';
    case 'list':
      return 'props.dataPicker.nothingTakes.list';
    case 'object':
      return 'props.dataPicker.nothingTakes.object';
    case 'image':
      return 'props.dataPicker.nothingTakes.image';
    case 'media':
      return 'props.dataPicker.nothingTakes.media';
    default: {
      const exhaustive: never = accepts;
      return exhaustive;
    }
  }
}

/**
 * The rows a picker shows when only rows the field can take are shown: every row but the blocked ones (a container is
 * blocked only when nothing beneath it fits, so the way to every fitting row stays).
 */
export function shownRoots<Node extends AcceptNode>(roots: readonly Node[], fits: RowFits): readonly Node[] {
  const out = roots.filter((node) => fits.get(node) !== 'blocked');
  assert(out.length <= roots.length, 'shownRoots: showing only removes rows');
  return out;
}

// The media words that name a picture: an `<img>`'s or an `<Image>`'s `src` among
// them. `icon`, `video` and `audio` take text or an image instead: an icon is as
// often a name as a picture, and a video's address is text to an image field.
const IMAGE_WORDS: ReadonlySet<string> = new Set(['src', 'image', 'poster', 'logo', 'avatar', 'thumb', 'thumbnail', 'photo', 'banner', 'cover']);

function acceptsOfType(
  field: Pick<PropField, 'type' | 'name' | 'codeKind' | 'numeric'> & { readonly valueType?: PropField['valueType']; readonly doc?: string | undefined },
): BindingAccepts | undefined {
  const image = IMAGE_WORDS.has(mediaWord(field.name));
  switch (field.type) {
    case 'string':
      return acceptsOfString(field.name, formatOf(field.doc));
    case 'other':
      // A collection's entry is an object; an imported picture an image; a Date nothing the tree names as one.
      if (field.valueType?.kind === 'entry') {
        return 'object';
      }
      if (field.valueType?.kind === 'image') {
        return 'image';
      }
      if (field.valueType?.kind === 'shape') {
        // Fields take an object and a list a list; a choice of shapes takes any of them.
        const shape = field.valueType.shape;
        return shape.kind === 'record' || shape.kind === 'group' ? 'object' : shape.kind === 'list' ? 'list' : undefined;
      }
      // A value typed only in code: an image's ImageMetadata when the name says so, anything otherwise.
      if (field.codeKind === undefined) {
        return image ? 'image' : undefined;
      }
      return undefined;
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'enum':
      return field.numeric === true ? 'number' : 'text';
    case 'attrs':
      return 'object';
    case 'code':
      return acceptsOfCode(field.codeKind);
    default:
      return undefined;
  }
}

// A string field: its `@format` (a list item's Text/Image choice) first, then its name.
function acceptsOfString(name: string, format: StringFieldKind | undefined): BindingAccepts {
  const word = mediaWord(name);
  switch (format) {
    case 'image':
      return 'image';
    case undefined:
      if (IMAGE_WORDS.has(word)) {
        return 'image';
      }
      return MEDIA_WORDS.has(word) ? 'media' : 'text';
    case 'text':
    case 'longText':
    case 'richText':
    case 'video':
    case 'file':
    case 'link':
    case 'email':
    case 'phone':
    case 'color':
    case 'date':
      // Text mode, or a video or file address: a media name still takes an imported picture.
      return MEDIA_WORDS.has(word) ? 'media' : 'text';
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
}

// The string kind a field's `@format` tag names, or undefined when it has none.
function formatOf(documentation: string | undefined): StringFieldKind | undefined {
  if (documentation === undefined) {
    return undefined;
  }
  if (documentation.length <= PROP_TAG_LIMITS.docCharsMax) {
    return kindOfFormat(readPropTags(documentation).format);
  }
  return undefined;
}

// A list or a tuple is edited as rows, and either is an array; an object's fields are its own control.
function acceptsOfCode(codeKind: PropField['codeKind']): BindingAccepts | undefined {
  if (codeKind === undefined) {
    return 'list';
  }
  return codeKind === 'object' ? 'object' : undefined;
}

// Every row of the tree in order, parents before children, bounded by the picker's node limit.
function preorder(tree: readonly AcceptNode[]): readonly AcceptNode[] {
  const pending: { readonly node: AcceptNode; readonly depth: number }[] = tree.map((node) => ({ node, depth: 0 })).reverse();
  const out: AcceptNode[] = [];
  for (let visited = 0; pending.length > 0; visited++) {
    assert(visited < LIMITS.treeNodesMax, 'rowFitsOf: node limit exceeded');
    const next = pending.pop();
    assert(next !== undefined, 'rowFitsOf: a queued row');
    assert(next.depth <= LIMITS.treeDepthMax, 'rowFitsOf: depth limit exceeded');
    out.push(next.node);
    const children = next.node.children ?? [];
    for (let index = children.length - 1; index >= 0; index--) {
      const child = children[index];
      assert(child !== undefined, 'rowFitsOf: a child row');
      pending.push({ node: child, depth: next.depth + 1 });
    }
  }
  return out;
}

// One row's fit, its children's already known.
function fitOfRow(node: AcceptNode, accepts: BindingAccepts, fits: ReadonlyMap<AcceptNode, RowFit>): RowFit {
  const kinds = valueKindsOf(node);
  if (kinds === 'unknown') {
    return 'pick';
  }
  if (takes(kinds, accepts)) {
    return 'pick';
  }
  const children = node.children ?? [];
  if (children.length === 0) {
    // A list not read yet (a collection nobody opened) may hold what the field takes.
    return node.lazy === true ? 'reach' : 'blocked';
  }
  for (const child of children) {
    const fit = fits.get(child);
    assert(fit !== undefined, 'fitOfRow: a child is fitted before its parent');
    if (fit !== 'blocked') {
      return 'reach';
    }
  }
  return 'blocked';
}

// Whether a value of `kinds` is one a field taking `accepts` takes: `media` takes text and images both.
function takes(kinds: ReadonlySet<BindingAccepts>, accepts: BindingAccepts): boolean {
  if (accepts === 'media') {
    return kinds.has('text') || kinds.has('image');
  }
  return kinds.has(accepts);
}

const TEXT: ReadonlySet<BindingAccepts> = new Set(['text']);
const TEXT_IMAGE: ReadonlySet<BindingAccepts> = new Set(['text', 'image']);
const NUMBER: ReadonlySet<BindingAccepts> = new Set(['number']);
const BOOLEAN: ReadonlySet<BindingAccepts> = new Set(['boolean']);
const LIST: ReadonlySet<BindingAccepts> = new Set(['list']);
const OBJECT: ReadonlySet<BindingAccepts> = new Set(['object']);
const IMAGE: ReadonlySet<BindingAccepts> = new Set(['image']);
const NONE: ReadonlySet<BindingAccepts> = new Set();

/**
 * What a row's value can be taken as, from its tree kind (dataSample.ts kinds
 * and a prop's schema type), or `unknown` when the kind does not say. Text that
 * names an image or a web address is an image as well as text: an image field
 * takes the address.
 */
export function valueKindsOf(node: AcceptNode): ReadonlySet<BindingAccepts> | 'unknown' {
  switch (node.kind) {
    case 'text':
    case 'string':
    case 'style':
      return textKindsOf(node);
    case 'enum':
      // A choice's words are never an image.
      return TEXT;
    case 'image url':
      return TEXT_IMAGE;
    case 'image':
      return IMAGE;
    case 'number':
      return NUMBER;
    case 'boolean':
      return BOOLEAN;
    case 'list':
    case 'collection':
      return LIST;
    case 'object':
    case 'attrs':
    case 'rest props':
      // Rest props are the attributes an instance passes on: an object, never a value of its own.
      return OBJECT;
    case 'date':
    case 'function':
    case 'slot':
      return NONE;
    default:
      // `value`, `imported`, `empty`, `code`, `loop item`, a missing field's words: nothing certain.
      return 'unknown';
  }
}

// Text is an image as well when its value names one (a file with an image's
// extension, a web address) or when its value is not known: an image field takes
// such a string, and hiding one that would have worked is worse than offering it.
// Text whose known value is words (a label, a page's path, an alt text) is text only.
function textKindsOf(node: AcceptNode): ReadonlySet<BindingAccepts> {
  const chip = chipValueOfNode(node).kind;
  if (chip === 'image') {
    return TEXT_IMAGE;
  }
  if (chip === 'link') {
    return TEXT_IMAGE;
  }
  const preview = node.preview ?? '';
  assert(preview.length <= LIMITS.attrCharsMax, 'textKindsOf: a preview is bounded');
  return preview === '' ? TEXT_IMAGE : TEXT;
}
