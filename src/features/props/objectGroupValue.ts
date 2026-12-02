// The value of a prop whose type is an object of plain fields, read and
// written as fields: `scene={{ src: paw, alt: "A paw" }}` for
// `scene: { src: ImageMetadata; alt?: string }`.
//
// The component's type names the fields (the schema's `shape`), and each one
// is drawn with the control its kind takes, the way a list item's fields are
// (listItemShape.ts, ListField.tsx GroupFields). The value is read with the
// list reader, so a field can hold code (an imported image, a bound value).
// Writing keeps what the file says: the keys in the order they were written,
// keys the type does not name kept as they are, and a field nobody has given
// left out rather than written empty. An optional field emptied again is left
// out too. Pure, so the rules are pinned by tests without a renderer.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { PropShapeField } from '../../../shared/properties/propSchema';
import { arrayItems, arrayText, type ItemField } from './arrayValue';
import { blankItemOf, itemShapeOf, type ItemShapeField } from './listItemShape';
import type { FieldDefinition } from './propRules';

/** The fields an object prop is edited as, or undefined when its type names none (or names a list). */
export function objectGroupShape(field: Pick<FieldDefinition, 'type' | 'codeKind' | 'shape' | 'shapeIsList'>): readonly ItemShapeField[] | undefined {
  if (field.type !== 'code' || field.codeKind !== 'object' || field.shapeIsList === true) {
    return undefined;
  }
  return itemShapeOf(field.shape);
}

/** The names of the members the type declares without `?`. */
export function requiredMembers(shape: readonly PropShapeField[] | undefined): ReadonlySet<string> {
  return new Set((shape ?? []).filter((member) => member.optional !== true).map((member) => member.name));
}

/** The fields an object value holds: none for no value, undefined for code that is not one object literal. */
export function objectGroupFieldsOf(valueText: string | undefined): readonly ItemField[] | undefined {
  const text = (valueText ?? '').trim();
  if (text === '') {
    return [];
  }
  if (!text.startsWith('{') || !text.endsWith('}') || text.length > LIMITS.attrCharsMax) {
    return undefined;
  }
  const items = arrayItems(`[${text}]`, 0, 'bindable');
  if (items?.length !== 1) {
    return undefined;
  }
  const fields = items[0]?.fields;
  if (fields === undefined) {
    return undefined;
  }
  assert(fields.length <= LIMITS.propSchemaFieldsMax * 4, 'objectGroupFieldsOf: the fields are bounded');
  return fields;
}

/**
 * The object literal for the edited fields, or undefined when nothing is left
 * in it (the prop is then unset). `edited` are the fields as the form holds
 * them (every declared one, blanks included); `original` those the file wrote.
 */
export function objectGroupText(
  edited: readonly ItemField[],
  original: readonly ItemField[],
  shape: readonly ItemShapeField[],
  required: ReadonlySet<string>,
  quote: string,
): string | undefined {
  assert(quote === '"' || quote === "'" || quote === '`', 'objectGroupText: a quote is one');
  const written = new Set(original.map((field) => field.key));
  const byKey = new Map(edited.map((field) => [field.key, field]));
  // The file's own keys first, in its order, then the fields given here, in the type's order.
  const ordered = [...original.map((field) => byKey.get(field.key) ?? field), ...edited.filter((field) => !written.has(field.key))];
  const kept = ordered.filter((field) => {
    const declaration = shape.find((member) => member.name === field.key);
    if (declaration === undefined) {
      return true;
    }
    if (!written.has(field.key)) {
      return field.text !== blankTextOf(declaration, quote);
    }
    // An optional field emptied again is left out, as it was before it was given.
    return required.has(field.key) || !(field.quote !== undefined && field.text === '');
  });
  assert(kept.length <= ordered.length, 'objectGroupText: no field is added');
  if (kept.length === 0) {
    return undefined;
  }
  const text = arrayText([{ fields: kept }]).slice(1, -1);
  assert(objectGroupFieldsOf(text)?.length === kept.length, 'objectGroupText: the literal reads back as its fields');
  return text;
}

// The text a field of this kind starts as: `""` words, `0`, `false`, `[]`.
function blankTextOf(declaration: ItemShapeField, quote: string): string {
  const blank = blankItemOf([declaration], quote).fields?.[0];
  assert(blank !== undefined, 'blankTextOf: a declaration has a blank');
  return blank.text;
}
