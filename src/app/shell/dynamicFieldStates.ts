// What each field of a loop item's component holds in the item's CMS data (dynamicSettings.ts): the Settings panel shows
// every prop the component declares as the chip of the value the tag passes (`props.theme`), and this says, per field,
// whether the item's data has that key, what kind of value the chip stands for, and whether the item can be written at
// all. The panel draws it as:
//
//   - present: the normal chip; its tooltip names the kind and the value ("Text · Build pages"); Reset deletes the key;
//   - missing: a dimmed chip with "Not set" (and the component's default, "Not set · defaults to dark"); setting a
//     value adds the key to this item;
//   - required and missing: the same, with a warning tint and the required marker's warning;
//   - read-only: the item's data is not in a file the editor writes (a Markdown entry's frontmatter, a list written in
//     the page): the field is greyed out and says why.
//
// A chip's kind comes from the component's declared prop first (a string is text, a list is a list, a value its
// template hands to an `href` is a link), then from the value the item holds, and is `unknown` only when neither says.
// An object the item holds shows its fields as chips (dynamicBindings.ts), each stated the same way, the fields the
// component declares for it but the item leaves out included.
//
// Pure: the panel's own hook turns these into the field extras (propFieldExtras.ts), so every rule is pinned by a table
// (test/renderer/structure/dynamicFieldStates.test.js). Every walk visits the item's own values and the component's own
// declarations once, so it ends within their size; nothing here caps either.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Data } from '../../../shared/core/boundary';
import type { DynamicCopy } from '../../../shared/page/dynamicComponents';
import type { Attr } from '../../../shared/page/pageNode';
import type { CodeKind, PropItemKind, PropItemVariant, PropShapeField, PropValueType } from '../../../shared/properties/propSchema';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import type { FieldDefinition } from '../../features/props/propRules';
import { isRequiredField } from '../../features/props/propFieldModel';
import { isLinkProp } from '../../features/props/propKinds';
import { isMediaName } from '../../editor/fieldNames';
import { isImagePathText } from '../../editor/imageValue';
import { readPropDocumentation } from '../../editor/propDocumentation';
import { isWebAddress } from '../../ui/chipKind/chipExpression';
import { kindOfValue } from '../../ui/chipKind/chipScope';
import type { ChipKind, ChipValue } from '../../ui/chipKind/chipKindTypes';
import { chipFactsAttribute, type ChipHostFact } from '../../ui/chipKind/chipHostFacts';
import { memberPath, spreadSourceOf } from './dynamicBindings';

/** Whether the item's data holds a field's key. */
export type DynamicPresence =
  { readonly kind: 'present'; readonly value: Data } | { readonly kind: 'missing'; readonly required: boolean; readonly fallback: string | undefined };

/** One field as the panel draws it. */
export interface DynamicFieldState {
  readonly presence: DynamicPresence;
  /** Whether a value given here can be written to the item's data file. */
  readonly writable: boolean;
  /** The chip facts of the field and of each field of an object it holds, as the holder's attribute. */
  readonly chipFacts: string;
}

/** The parts of a declared prop, or of a field of one (a `PropShapeField`), that say what kind of value it is. */
interface DeclaredField {
  readonly name: string;
  readonly type: string;
  readonly format?: string | undefined;
  readonly shape?: readonly PropShapeField[] | undefined;
  readonly shapeIsList?: boolean | undefined;
  readonly doc?: string | undefined;
  readonly valueType?: PropValueType | undefined;
  readonly itemKind?: PropItemKind | undefined;
  readonly itemVariants?: readonly PropItemVariant[] | undefined;
  readonly codeKind?: CodeKind | undefined;
  readonly defaultAsset?: string | undefined;
  readonly typeText?: string | undefined;
}

/** Whether the item's data for `name` lives in a data file the editor writes (src/, as cms:write takes it). */
export function writableOrigin(copy: DynamicCopy, name: string): boolean {
  const read = copy.props.find((prop) => prop.name === name)?.origin;
  const origin = read ?? copy.propsOrigin;
  if (origin === undefined) {
    return false;
  }
  return origin.file.startsWith('src/');
}

/**
 * Each field the panel binds through the tag's spread, by name: what the item holds for it, whether it can be written,
 * and the facts of its chips. A field the tag writes itself (`title={item.title}`) is the tag's, not the item's data,
 * and is left out, as is every field when the tag has no spread.
 */
export function dynamicFieldStates(
  copy: DynamicCopy,
  tag: { readonly props?: Readonly<Record<string, Attr>> | undefined; readonly attrOrder?: readonly string[] | undefined },
  schema: readonly FieldDefinition[],
  translate: Translator,
): ReadonlyMap<string, DynamicFieldState> {
  const spread = spreadSourceOf(tag.props, tag.attrOrder);
  const states = new Map<string, DynamicFieldState>();
  if (spread === undefined) {
    return states;
  }
  const values = new Map(copy.props.map((prop) => [prop.name, prop.value]));
  for (const field of schema) {
    const written = tag.props?.[field.name];
    if (written === undefined || written.type === 'spread') {
      const present = values.has(field.name);
      const presence: DynamicPresence = present
        ? { kind: 'present', value: values.get(field.name) }
        : { kind: 'missing', required: isRequiredField(field, undefined), fallback: fallbackOf(field) };
      const facts = new Map<string, ChipHostFact>();
      addFacts(facts, memberPath(spread, field.name), field, presence, translate, 0);
      states.set(field.name, { presence, writable: writableOrigin(copy, field.name), chipFacts: chipFactsAttribute(facts) });
    }
  }
  assert(states.size <= schema.length, 'dynamicFieldStates: one state per declared field');
  return states;
}

// The component's own default, as words: `theme = 'dark'` gives "dark". A default only code computes says nothing.
function fallbackOf(field: FieldDefinition): string | undefined {
  if (field.default === undefined || field.defaultExpr === true) {
    return undefined;
  }
  const words = String(field.default);
  return words.length === 0 ? undefined : words;
}

// The facts for the chip at `path`, and, for an object the item holds, for the chip of each of its fields: the ones
// the item holds and the ones the component declares for it that the item leaves out.
function addFacts(facts: Map<string, ChipHostFact>, path: string, field: DeclaredField, presence: DynamicPresence, translate: Translator, depth: number): void {
  facts.set(path, factOf(field, presence, translate));
  if (presence.kind === 'missing') {
    return;
  }
  const value = presence.value;
  // An object nested deeper than a page tree can nest is one chip (dynamicBindings.ts bindingText), so it is one fact.
  if (!isRecord(value) || depth >= LIMITS.treeDepthMax) {
    return;
  }
  const declared = field.shapeIsList === true ? [] : (field.shape ?? []);
  const names = [...Object.keys(value), ...declared.map((member) => member.name).filter((name) => !Object.hasOwn(value, name))];
  for (const name of names) {
    const member = declared.find((candidate) => candidate.name === name) ?? { name, type: '' };
    const inner: DynamicPresence = Object.hasOwn(value, name)
      ? { kind: 'present', value: value[name] }
      : { kind: 'missing', required: member.optional === false, fallback: undefined };
    addFacts(facts, memberPath(path, name), member, inner, translate, depth + 1);
  }
}

function factOf(field: DeclaredField, presence: DynamicPresence, translate: Translator): ChipHostFact {
  if (presence.kind === 'present') {
    return { value: chipValueOf(field, presence.value), tip: valueTip(presence.value) };
  }
  const notSet = translate('contentUi.field.notSet');
  const note = presence.fallback === undefined ? notSet : `${notSet} · ${translate('contentUi.field.defaultsTo', { value: presence.fallback })}`;
  return {
    value: chipValueOf(field, undefined),
    note,
    tip: presence.required ? `${note} · ${translate('props.field.requiredNeeds')}` : note,
    state: presence.required ? 'required' : 'missing',
  };
}

// What the tooltip says the value is: words, a number or a switch as they are. A list or an object is said by its kind
// ("List of 5 items"), and its fields by their own chips.
function valueTip(value: Data): string | undefined {
  if (typeof value === 'string') {
    return value.length === 0 ? undefined : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return undefined;
}

/**
 * The kind a chip shows for a field: what the component declares first, then what the item holds (`undefined` when
 * the key is absent), else `unknown`. A list's or an object's count comes from the value when there is one.
 */
export function chipValueOf(field: DeclaredField, value: Data): ChipValue {
  const declared = declaredKind(field);
  const held = value === undefined ? undefined : heldValue(value);
  if (declared === undefined) {
    return held ?? { kind: 'unknown' };
  }
  if (held !== undefined && held.kind === declared && held.count !== undefined) {
    return { kind: declared, count: held.count };
  }
  return { kind: declared };
}

// The kind the component's declaration names, or undefined when it says nothing a chip can show.
function declaredKind(field: DeclaredField): ChipKind | undefined {
  const valueType = field.valueType;
  if (valueType !== undefined) {
    switch (valueType.kind) {
      case 'image':
        return 'image';
      case 'entry':
        return 'entry';
      case 'date':
        return 'date';
      case 'shape':
        return field.shapeIsList === true ? 'list' : 'object';
      default: {
        const exhaustive: never = valueType;
        return exhaustive;
      }
    }
  }
  if (field.shapeIsList === true || field.itemKind !== undefined || field.itemVariants !== undefined) {
    return 'list';
  }
  if (field.shape !== undefined || field.codeKind === 'object') {
    return 'object';
  }
  return scalarKind(field);
}

const MARKUP_FORMATS: ReadonlySet<string> = new Set(['richtext', 'html', 'markup']);
const IMAGE_FORMATS: ReadonlySet<string> = new Set(['image', 'img', 'media']);
// A type written as a component the template draws (`AstroComponentFactory`, `typeof Button`).
const COMPONENT_TYPE = /(?:^typeof\s+[A-Z]|ComponentFactory|Component\b)/;

function scalarKind(field: DeclaredField): ChipKind | undefined {
  const format = readPropDocumentation(field.doc).format ?? field.format;
  switch (field.type) {
    case 'boolean':
      return 'boolean';
    case 'number':
      return 'number';
    case 'enum':
      return 'text';
    case 'code':
      // A value only code gives with no kind of its own is a list (FieldTypeIcon.tsx fieldIconType).
      if (field.codeKind === undefined) {
        return 'list';
      }
      return field.codeKind === 'function' ? 'function' : undefined;
    case 'string':
    case 'other':
      return textKind(field, format);
    default:
      return COMPONENT_TYPE.test(field.typeText ?? '') ? 'component' : undefined;
  }
}

function textKind(field: DeclaredField, format: string | undefined): ChipKind | undefined {
  if (format !== undefined && MARKUP_FORMATS.has(format)) {
    return 'markup';
  }
  if (format !== undefined && IMAGE_FORMATS.has(format)) {
    return 'image';
  }
  if (
    isLinkProp({
      name: field.name,
      type: field.type,
      ...(field.doc === undefined ? {} : { doc: field.doc }),
      ...(field.format === undefined ? {} : { format: field.format }),
    })
  ) {
    return 'link';
  }
  if (field.defaultAsset !== undefined || isMediaName(field.name)) {
    return 'image';
  }
  if (COMPONENT_TYPE.test(field.typeText ?? '')) {
    return 'component';
  }
  // `other` with no type the panel reads says nothing; a string is text.
  return field.type === 'string' ? 'text' : undefined;
}

// What the item's value is by itself: words that name an image file are an image, a whole web address a link.
function heldValue(value: Data): ChipValue {
  if (typeof value === 'string') {
    if (isImagePathText(value)) {
      return { kind: 'image' };
    }
    if (isWebAddress(value)) {
      return { kind: 'link' };
    }
  }
  return kindOfValue(value);
}

function isRecord(value: Data): value is { readonly [key: string]: Data } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
