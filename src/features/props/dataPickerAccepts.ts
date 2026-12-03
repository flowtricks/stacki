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
import { mediaWord } from '../../editor/fieldNames';
import { chipValueOfNode, type ChipNodeShape } from '../../ui/chipKind/chipScope';

/**
 * What a row can do for a field: be picked, be opened to reach a row that can
 * be, or neither (dimmed).
 */
export type RowFit = 'pick' | 'reach' | 'blocked';

/** A row of the picker's tree, as far as fitting reads it. */
export interface AcceptNode extends ChipNodeShape {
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
 * picked as it was.
 */
export function rowFitsOf(tree: readonly AcceptNode[], accepts: BindingAccepts | undefined): RowFits {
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
    fits.set(node, fitOfRow(node, accepts, fits));
  }
  assert(fits.size <= order.length, 'rowFitsOf: one fit per row at most');
  return fits;
}

/** The kind of value a field takes, from its prop's declared type and name; undefined when it takes anything or the type does not say. */
export function acceptsOfField(field: Pick<PropField, 'type' | 'name' | 'codeKind' | 'numeric'>): BindingAccepts | undefined {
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
    default: {
      const exhaustive: never = accepts;
      return exhaustive;
    }
  }
}

// The media words that name a picture. `src`, `icon`, `video` and `audio` are
// left out: a `src` may be a video's, and an icon is as often a name as a picture.
const IMAGE_WORDS: ReadonlySet<string> = new Set(['image', 'poster', 'logo', 'avatar', 'thumb', 'thumbnail', 'photo', 'banner', 'cover']);

function acceptsOfType(field: Pick<PropField, 'type' | 'name' | 'codeKind' | 'numeric'>): BindingAccepts | undefined {
  const image = IMAGE_WORDS.has(mediaWord(field.name));
  switch (field.type) {
    case 'string':
      return image ? 'image' : 'text';
    case 'other':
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
  if (kinds.has(accepts)) {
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
    case 'enum':
    case 'style': {
      const chip = chipValueOfNode(node).kind;
      return chip === 'image' || chip === 'link' ? TEXT_IMAGE : TEXT;
    }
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
      return OBJECT;
    case 'date':
    case 'function':
    case 'slot':
      return NONE;
    default:
      // `value`, `imported`, `empty`, `code`, `rest props`, `loop item`, a missing field's words: nothing certain.
      return 'unknown';
  }
}
