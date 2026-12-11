// The kinds of item a list holds when its items are not all one thing.
//
// `parts: (string | { src: ImageMetadata; alt: string })[]` mixes words and
// images, and a designer adding to it has to say which one comes next. The
// kinds come from the prop's declared type when it says (the schema's
// `itemVariants`, read from the union on the TypeScript syntax tree), else
// from the items already in the list: plain words are one kind, and objects
// are told apart by a member every one of them carries with one word in it
// (`type: "image"`), or failing that by the members they have.
//
// Each kind has a look (text, image, link, or another object) that picks its
// icon, and a name a designer reads: the look's own word for a text, an image
// or a link, else the tag's word or the kind's first member, capitalised. A
// list with fewer than two kinds has none here, and keeps its one-click Add
// item. Pure, so the rules are pinned by tests without a renderer.

import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { assert } from '../../../shared/core/assert';
import type { PropItemVariant } from '../../../shared/properties/propSchema';
import { PROP_ITEM_VARIANTS_MAX } from '../../../shared/properties/propSchema';
import { itemHoldsCode, type Item, type ItemField } from './arrayValue';
import { blankItemOf, inferredField, itemShapeOf, type ItemShapeField } from './listItemShape';

/** How a kind of item looks in a row and in the Add item menu. */
export type ItemVariantLook = 'text' | 'image' | 'link' | 'object';

/** One kind of item a list holds. */
export type ItemVariant =
  | { readonly kind: 'text'; readonly id: string; readonly look: 'text' }
  | {
      readonly kind: 'object';
      /** Stable within its list: the menu row's id and how a test finds it. */
      readonly id: string;
      readonly look: ItemVariantLook;
      /** The name a designer reads when the look has no word of its own: "Quote". */
      readonly name: string;
      readonly shape: readonly ItemShapeField[];
      /** The member whose one word names this kind (`type: "image"`), when the items are tagged. */
      readonly tag: { readonly key: string; readonly value: string } | undefined;
    };

const TEXT_VARIANT: ItemVariant = { kind: 'text', id: 'text', look: 'text' };

/** The kinds a list holds: the declared ones when there are two or more, else those its items show; none for one kind. */
export function listVariantsOf(declared: readonly PropItemVariant[] | undefined, items: readonly Item[]): readonly ItemVariant[] {
  assert(items.length <= ITEMS_READ_MAX, 'listVariantsOf: the items are bounded');
  const fromType = declared === undefined ? [] : declaredVariantsOf(declared);
  if (fromType.length >= 2) {
    return fromType;
  }
  const fromItems = inferredVariantsOf(items);
  return fromItems.length >= 2 ? fromItems : [];
}

/** The schema's kinds as the editor's: an object's members as item fields. */
export function declaredVariantsOf(declared: readonly PropItemVariant[]): readonly ItemVariant[] {
  assert(declared.length <= PROP_ITEM_VARIANTS_MAX, 'declaredVariantsOf: the kinds are bounded');
  const out = declared.map((variant, index): ItemVariant => {
    if (variant.kind === 'text') {
      return TEXT_VARIANT;
    }
    const shape = itemShapeOf(variant.shape) ?? [];
    return objectVariant(shape, variant.tag, index);
  });
  return uniqueNames(out);
}

/**
 * The kinds the items show, for a list whose type does not say: words are one
 * kind; objects are grouped by a tag every object has, else by their members.
 * Items that are code (bound to data) say nothing.
 */
export function inferredVariantsOf(items: readonly Item[]): readonly ItemVariant[] {
  assert(items.length <= ITEMS_READ_MAX, 'inferredVariantsOf: the items are bounded');
  const objects = items.flatMap((item) => (item.fields === undefined ? [] : [item.fields]));
  const words = items.some((item) => item.fields === undefined && item.quote !== undefined);
  const tagKey = sharedTagKey(objects);
  const groups = new Map<string, { readonly fields: readonly ItemField[]; readonly tag: { readonly key: string; readonly value: string } | undefined }>();
  for (const fields of objects) {
    const tagValue = tagKey === undefined ? undefined : fields.find((field) => field.key === tagKey)?.text;
    const signature =
      tagValue === undefined
        ? `keys:${fields
            .map((field) => field.key)
            .sort()
            .join(',')}`
        : `tag:${tagValue}`;
    if (!groups.has(signature) && groups.size < PROP_ITEM_VARIANTS_MAX) {
      groups.set(signature, { fields, tag: tagKey === undefined || tagValue === undefined ? undefined : { key: tagKey, value: tagValue } });
    }
  }
  const out: ItemVariant[] = words ? [TEXT_VARIANT] : [];
  for (const group of groups.values()) {
    out.push(
      objectVariant(
        group.fields.map((field) => inferredField(field)),
        group.tag,
        out.length,
      ),
    );
  }
  assert(out.length <= PROP_ITEM_VARIANTS_MAX + 1, 'inferredVariantsOf: the kinds are bounded');
  return uniqueNames(out.slice(0, PROP_ITEM_VARIANTS_MAX));
}

/** Which kind an item is, or undefined for code and for an object no kind fits. */
export function variantOfItem(item: Item, variants: readonly ItemVariant[]): ItemVariant | undefined {
  assert(variants.length <= PROP_ITEM_VARIANTS_MAX, 'variantOfItem: the kinds are bounded');
  if (item.fields === undefined) {
    if (itemHoldsCode(item)) {
      return undefined;
    }
    return variants.find((variant) => variant.kind === 'text');
  }
  const fields = item.fields;
  let best: ItemVariant | undefined;
  let bestScore = 0;
  for (const variant of variants) {
    if (variant.kind === 'text') {
      continue;
    }
    if (variant.tag !== undefined) {
      const tag = variant.tag;
      // A tagged kind is its tag, whatever else the item holds.
      if (fields.some((field) => field.key === tag.key && field.text === tag.value)) {
        return variant;
      }
      continue;
    }
    const score = fields.filter((field) => variant.shape.some((member) => member.name === field.key)).length;
    if (score > bestScore) {
      best = variant;
      bestScore = score;
    }
  }
  return best;
}

/** A new item of a kind: empty words, or the kind's blank fields with its tag written in. */
export function blankItemOfVariant(variant: ItemVariant, quote: string): Item {
  assert(quote === '"' || quote === "'" || quote === '`', 'blankItemOfVariant: a quote is one');
  if (variant.kind === 'text') {
    return { text: '', quote };
  }
  const blank = blankItemOf(variant.shape, quote);
  const tag = variant.tag;
  if (tag === undefined) {
    return blank;
  }
  const fields = (blank.fields ?? []).map((field) => (field.key === tag.key ? { ...field, text: tag.value, quote: field.quote ?? quote } : field));
  assert(
    fields.some((field) => field.key === tag.key),
    'blankItemOfVariant: the tag is one of the fields',
  );
  return { fields };
}

/** The fields the item dialog shows for a kind: all but its tag, which the kind switch writes. */
export function editableShape(variant: ItemVariant | undefined): readonly ItemShapeField[] | undefined {
  if (variant === undefined || variant.kind === 'text') {
    return undefined;
  }
  const tag = variant.tag;
  const shown = tag === undefined ? variant.shape : variant.shape.filter((member) => member.name !== tag.key);
  assert(shown.length <= variant.shape.length, 'editableShape: no member is added');
  return shown;
}

/**
 * Whether a text item is edited as rich text: only in a list that mixes words and images (`(string | { src; alt })[]`),
 * where the words are prose between pictures and may carry `<em>`. Words beside any other kind are plain strings:
 * `options: (string | { value; label })[]` holds `"Designer"`, which is one line of words a variable chip may stand in,
 * never a paragraph (owner report: a Select's options opened a rich text editor with a Paragraph menu).
 */
export function richTextItems(variants: readonly ItemVariant[]): boolean {
  if (!variants.some((variant) => variant.kind === 'text')) {
    return false;
  }
  return variants.some((variant) => variant.kind === 'object' && variant.look === 'image');
}

/** What an image item's row says: its alt text, or undefined when it has none. */
export function imageAltOf(item: Item): string | undefined {
  const alt = item.fields?.find((field) => field.key === 'alt' && field.quote !== undefined)?.text.trim();
  return alt === undefined || alt === '' ? undefined : alt;
}

/** The field holding an image item's picture: the one whose kind is image (`src`). */
export function imageSourceOf(item: Item, variant: ItemVariant | undefined): ItemField | undefined {
  if (variant === undefined || variant.kind === 'text' || item.fields === undefined) {
    return undefined;
  }
  const member = variant.shape.find((entry) => entry.kind === 'image');
  return member === undefined ? undefined : item.fields.find((field) => field.key === member.name);
}

// A list editor reads at most this many items to tell its kinds; ListField bounds the list itself.
const ITEMS_READ_MAX = PLATFORM_LIMITS.arrayLengthMax;

function objectVariant(shape: readonly ItemShapeField[], tag: { readonly key: string; readonly value: string } | undefined, index: number): ItemVariant {
  assert(shape.length > 0, 'objectVariant: an object kind has a member');
  const look = lookOf(shape, tag);
  const first = shape.find((member) => member.name !== tag?.key) ?? shape[0];
  const word = tag?.value ?? first?.name ?? `item${index + 1}`;
  return {
    kind: 'object',
    id: tag === undefined ? `object:${shape.map((member) => member.name).join(',')}` : `tag:${tag.value}`,
    look,
    name: titleCase(word),
    shape,
    tag,
  };
}

// An image kind holds a picture; a link kind an address. A tag that says so wins.
function lookOf(shape: readonly ItemShapeField[], tag: { readonly value: string } | undefined): ItemVariantLook {
  const word = tag?.value.toLowerCase();
  if (word === 'image' || word === 'img' || word === 'picture' || word === 'photo') {
    return 'image';
  }
  if (word === 'link') {
    return 'link';
  }
  if (word === 'text') {
    return 'text';
  }
  if (shape.some((member) => member.kind === 'image')) {
    return 'image';
  }
  if (shape.some((member) => member.kind === 'link')) {
    return 'link';
  }
  return 'object';
}

// The one member every object holds as a quoted word with at most a handful of values: `type`, `kind`.
function sharedTagKey(objects: readonly (readonly ItemField[])[]): string | undefined {
  if (objects.length < 2) {
    return undefined;
  }
  const first = objects[0] ?? [];
  for (const candidate of TAG_KEYS) {
    const tagged = first.some((field) => field.key === candidate && field.quote !== undefined);
    if (tagged && objects.every((fields) => fields.some((field) => field.key === candidate && field.quote !== undefined && field.text.trim() !== ''))) {
      return candidate;
    }
  }
  return undefined;
}
// `@type` is how JSON-LD (schema.org structured data) names its kinds: a list of Questions is one kind, not two told
// apart by an optional member.
const TAG_KEYS = ['type', 'kind', '_type', '@type', 'variant', 'as'] as const;

// Two kinds named alike ("Text" words and a `{ text }` object) are told apart by the object's first member.
function uniqueNames(variants: readonly ItemVariant[]): readonly ItemVariant[] {
  const seen = new Set<string>();
  return variants.map((variant) => {
    const key = variant.kind === 'text' ? 'look:text' : variant.look === 'object' ? `name:${variant.name}` : `look:${variant.look}`;
    if (!seen.has(key)) {
      seen.add(key);
      return variant;
    }
    if (variant.kind === 'text') {
      return variant;
    }
    return { ...variant, look: 'object' as const };
  });
}

function titleCase(word: string): string {
  const spaced = word
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return spaced.length === 0 ? word : `${spaced.charAt(0).toUpperCase()}${spaced.slice(1)}`;
}
