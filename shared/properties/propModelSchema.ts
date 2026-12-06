// The prop model (propModel.ts) projected onto the field schema the instance
// Settings panel, the palette and Studio have always read (PropField in
// propSchema.ts). It is the only way a schema field is made, so a field can
// only say what the model says. The shape of each field — which keys exist,
// and which are present but undefined — is the one the retired regex reader
// produced, so every consumer reads it as before; new facts arrive as new
// optional keys (`deprecated`, `usage`), never as renamed ones.

import { assert } from '../core/assert';
import { LIMITS } from '../core/limits';
import type { CodeKind, PropDefault, PropItemKind, PropItemVariant, PropShapeField, PropUnion, PropValueType, PropVariantTag } from './propSchema';
import type { ComponentPropModel, PropControl, PropMember, PropModel, PropUsage } from './propModel';
import { VALUE_SHAPE_LIMITS, type ValueShape } from './valueShape';

/** The schema's own word for each kind of value a field takes. */
export type SchemaFieldType = 'enum' | 'attrs' | 'code' | 'string' | 'number' | 'boolean' | 'other';

/** One schema field, as made from the model. */
export interface ModelSchemaField {
  readonly name: string;
  readonly type: SchemaFieldType;
  readonly optional: boolean;
  readonly default: PropDefault | undefined;
  readonly defaultExpr?: boolean;
  readonly hint?: string;
  readonly options?: readonly string[] | undefined;
  readonly numeric?: boolean | undefined;
  readonly expressionOptions?: readonly string[];
  readonly codeKind?: CodeKind;
  readonly typeText?: string;
  readonly valueType?: PropValueType;
  readonly doc?: string | undefined;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly minExclusive?: boolean;
  readonly maxExclusive?: boolean;
  readonly shape?: readonly PropShapeField[];
  readonly shapeIsList?: boolean;
  readonly itemKind?: PropItemKind;
  readonly itemVariants?: readonly PropItemVariant[];
  readonly unions?: readonly PropUnion[] | undefined;
  // The `@deprecated` text ('' for the bare tag); absent when the prop is not deprecated.
  readonly deprecated?: string;
  // Present only when the component never reads the prop (the "Not used" tag, plan §7.4).
  readonly usage?: PropUsage;
}

/** The schema fields of a component's model, in the model's order. */
export function schemaFieldsOf(model: ComponentPropModel): ModelSchemaField[] {
  const fields = model.props.map((prop) => schemaFieldOf(prop, model.unions));
  assert(fields.length === model.props.length, 'schemaFieldsOf: one field per prop');
  assert(new Set(fields.map((field) => field.name)).size === fields.length, 'schemaFieldsOf: field names stay unique');
  return fields;
}

/** The schema type and code kind a control is shown as. */
export function schemaTypeOf(control: PropControl): { readonly type: SchemaFieldType; readonly codeKind: CodeKind | undefined } {
  switch (control.kind) {
    case 'text':
      return { type: 'string', codeKind: undefined };
    case 'number':
      return { type: 'number', codeKind: undefined };
    case 'switch':
      return { type: 'boolean', codeKind: undefined };
    case 'choice':
      return { type: 'enum', codeKind: undefined };
    case 'attributes':
      return { type: 'attrs', codeKind: undefined };
    case 'list':
      return { type: 'code', codeKind: undefined };
    case 'group':
      return { type: 'code', codeKind: 'object' };
    case 'callback':
      return { type: 'other', codeKind: 'function' };
    // Each is written as code (`clinic={eastAustin}`, `new Date(…)`, an import), and its own control says so (valueType).
    case 'entry':
    case 'date':
    case 'image':
    case 'record':
    case 'union':
      return { type: 'other', codeKind: undefined };
    case 'code':
      switch (control.reason) {
        case 'opaque':
          return { type: 'other', codeKind: 'opaque' };
        case 'tuple':
          return { type: 'code', codeKind: undefined };
        case 'nestingDepth':
          return { type: 'code', codeKind: 'object' };
        case 'untyped':
        case 'unrecognized':
          return { type: 'other', codeKind: undefined };
        default: {
          const exhaustive: never = control.reason;
          return exhaustive;
        }
      }
    default: {
      const exhaustive: never = control;
      return exhaustive;
    }
  }
}

// The longest type text a schema carries for the code row; longer text is cut.
const TYPE_TEXT_CHARS_MAX = 512;

/** A type's text as the panel shows it beside a value set in code: one line, bounded. */
export function shownTypeText(typeText: string): string {
  const flat = typeText.replace(/\s+/g, ' ').trim();
  const shown = flat.length <= TYPE_TEXT_CHARS_MAX ? flat : `${flat.slice(0, TYPE_TEXT_CHARS_MAX - 1)}…`;
  assert(shown.length <= TYPE_TEXT_CHARS_MAX, 'shownTypeText: bounded');
  return shown;
}

function schemaFieldOf(prop: PropModel, unions: readonly PropUnion[]): ModelSchemaField {
  const { type, codeKind } = schemaTypeOf(prop.control);
  const base = prop.declared ? declaredField(prop, type, codeKind, unions) : undeclaredField(prop, type, codeKind);
  const fallback = prop.fallback;
  const withFallback: ModelSchemaField = (() => {
    switch (fallback.kind) {
      case 'none':
        return base;
      case 'literal':
        // A destructure default makes the prop one a page may leave out.
        return fallback.source === 'destructure' ? { ...base, optional: true, default: fallback.value } : { ...base, default: fallback.value };
      case 'expression':
        return { ...base, optional: true, default: fallback.code, defaultExpr: true };
      case 'hint':
        return { ...base, hint: fallback.hint };
      default: {
        const exhaustive: never = fallback;
        return exhaustive;
      }
    }
  })();
  const deprecated = prop.deprecated === undefined ? withFallback : { ...withFallback, deprecated: prop.deprecated };
  const field = prop.usage === 'unread' ? { ...deprecated, usage: prop.usage } : deprecated;
  assert(field.name === prop.name, 'schemaFieldOf: the field is the prop');
  return field;
}

function declaredField(prop: PropModel, type: SchemaFieldType, codeKind: CodeKind | undefined, unions: readonly PropUnion[]): ModelSchemaField {
  const control = prop.control;
  // A list of plain values states its items' kind; a list of choices lists the words.
  const items = control.kind === 'list' ? control.item : undefined;
  const choice = control.kind === 'choice' ? control : items?.kind === 'choice' ? items : undefined;
  const itemKind = items === undefined ? undefined : itemKindOf(items);
  const variants = control.kind === 'list' && control.variants !== undefined ? itemVariantsOf(control.variants) : undefined;
  const written =
    choice === undefined || choice.numeric ? [] : choice.options.filter((option) => option.written === 'expression').map((option) => option.value);
  const shape = shapeOf(control, 1);
  // A value only code can give carries its type, so the panel can say what it
  // takes — when the type says so; a kind read from a default has no type to show.
  // A type no control fills (`Clinic` from a package) carries it too: the field says what it expects.
  const valueType = valueTypeOf(control);
  // A union that takes a word (`Date | string`) keeps its text field, and says nothing more.
  const takesWords = /(^|\|)\s*string\s*(\||$)/.test(prop.typeText);
  const unresolved = control.kind === 'code' && control.reason === 'unrecognized' && prop.typeText.trim() !== '' && !takesWords;
  const typed = prop.recognition.source === 'type' && (codeKind !== undefined || valueType !== undefined || unresolved);
  return {
    name: prop.name,
    type,
    options: choice?.options.map((option) => option.value),
    numeric: choice?.numeric === true ? true : undefined,
    ...(written.length > 0 ? { expressionOptions: written } : {}),
    ...(codeKind === undefined ? {} : { codeKind }),
    ...(typed ? { typeText: shownTypeText(prop.typeText) } : {}),
    ...(valueType === undefined ? {} : { valueType }),
    optional: prop.presence === 'optional',
    ...(shape === undefined ? {} : { shape: shape.fields, shapeIsList: shape.list }),
    ...(itemKind === undefined ? {} : { itemKind }),
    ...(variants === undefined ? {} : { itemVariants: variants }),
    default: undefined,
    doc: prop.documentation === '' ? undefined : prop.documentation,
    // What a text prop holds when its type says no more: `link` for a value the template hands to an href (propLinkUses.ts).
    ...(control.kind === 'text' && control.format !== undefined ? { format: control.format } : {}),
    ...(control.kind === 'number' ? numberKeys(control) : items?.kind === 'number' ? numberKeys(items) : {}),
    // The union shapes this component declares, so the panel can show only the
    // branch that matches what's set. The same table on every field: it
    // describes the type, not the prop.
    unions: unions.length > 0 ? unions : undefined,
  };
}

/** The value a control of its own writes as code: a collection's entry, a Date, an imported picture. */
export function valueTypeOf(control: PropControl): PropValueType | undefined {
  switch (control.kind) {
    case 'entry':
      return { kind: 'entry', collection: control.collection };
    case 'date':
      return { kind: 'date' };
    case 'image':
      return { kind: 'image' };
    case 'record':
    case 'union':
      return { kind: 'shape', shape: valueShapeOf(control, 0) };
    case 'list':
      // A list of records (or of different shapes) is built by hand like one; a list of known objects keeps the list editor.
      return control.item.kind === 'record' || control.item.kind === 'union' ? { kind: 'shape', shape: valueShapeOf(control, 0) } : undefined;
    case 'text':
    case 'number':
    case 'switch':
    case 'choice':
    case 'attributes':
    case 'group':
    case 'callback':
    case 'code':
      return undefined;
    default: {
      const exhaustive: never = control;
      return exhaustive;
    }
  }
}

/** A control as the value shape a designer builds by hand (shared/properties/valueShape.ts). */
export function valueShapeOf(control: PropControl, depth: number): ValueShape {
  assert(depth <= VALUE_SHAPE_LIMITS.depthMax, 'valueShapeOf: the shape is no deeper than the model');
  switch (control.kind) {
    case 'text':
      return { kind: 'text' };
    case 'number':
      return { kind: 'number' };
    case 'switch':
      return { kind: 'switch' };
    case 'choice':
      return { kind: 'choice', options: control.options.map((option) => option.value) };
    case 'attributes':
      return { kind: 'record', value: { kind: 'text' } };
    case 'list':
      return { kind: 'list', item: anyOrShape(control.item, depth) };
    case 'group':
      return {
        kind: 'group',
        fields: control.fields.map((field) => ({ name: field.name, shape: valueShapeOf(field.control, depth + 1), optional: field.presence === 'optional' })),
      };
    case 'record':
      return { kind: 'record', value: control.value === undefined ? undefined : anyOrShape(control.value, depth) };
    case 'union':
      return { kind: 'union', branches: control.branches.map((branch) => valueShapeOf(branch, depth + 1)), off: control.off };
    case 'callback':
    case 'entry':
    case 'date':
    case 'image':
    case 'code':
      return { kind: 'code' };
    default: {
      const exhaustive: never = control;
      return exhaustive;
    }
  }
}

// What a field or item holds: its shape, or undefined when the type says it may be anything.
function anyOrShape(control: PropControl, depth: number): ValueShape | undefined {
  if (control.kind === 'code' && (control.reason === 'opaque' || control.reason === 'untyped')) {
    return undefined;
  }
  return valueShapeOf(control, depth + 1);
}

// The kind of a list's items when they are plain values, as the editor names it.
function itemKindOf(item: PropControl): PropItemKind | undefined {
  switch (item.kind) {
    case 'text':
      return 'text';
    case 'number':
      return 'number';
    case 'switch':
      return 'switch';
    case 'choice':
      return 'choice';
    case 'attributes':
    case 'list':
    case 'group':
    case 'callback':
    case 'entry':
    case 'date':
    case 'image':
    case 'record':
    case 'union':
    case 'code':
      return undefined;
    default: {
      const exhaustive: never = item;
      return exhaustive;
    }
  }
}

// The kinds of item a list of a union holds, as the schema carries them: words,
// or an object's shape with the member whose one literal word tags it.
function itemVariantsOf(variants: readonly PropControl[]): readonly PropItemVariant[] {
  assert(variants.length >= 2, 'itemVariantsOf: a union has two kinds of item');
  const out = variants.map((variant): PropItemVariant => {
    if (variant.kind !== 'group') {
      assert(variant.kind === 'text', 'itemVariantsOf: a kind of item is words or an object');
      return { kind: 'text' };
    }
    const shape = variant.fields.map((field) => shapeFieldOf(field, 1));
    const tag = variantTagOf(variant.fields);
    return tag === undefined ? { kind: 'object', shape } : { kind: 'object', shape, tag };
  });
  assert(out.length === variants.length, 'itemVariantsOf: one schema kind per model kind');
  return out;
}

// The required member typed as one literal word (`type: "image"`), which names the kind of object.
const LITERAL_WORD_RE = /^(["'`])([^"'`\\]{1,64})\1$/;
function variantTagOf(fields: readonly PropMember[]): PropVariantTag | undefined {
  for (const field of fields) {
    const match = LITERAL_WORD_RE.exec(field.typeText.trim());
    if (match !== null && field.presence === 'required' && match[2] !== undefined) {
      return { key: field.name, value: match[2] };
    }
  }
  return undefined;
}

function undeclaredField(prop: PropModel, type: SchemaFieldType, codeKind: CodeKind | undefined): ModelSchemaField {
  assert(prop.presence === 'optional', 'undeclaredField: nothing declares an undeclared prop required');
  const field: ModelSchemaField = { name: prop.name, type, optional: true, default: undefined };
  return codeKind === undefined ? field : { ...field, codeKind };
}

function numberKeys(control: Extract<PropControl, { kind: 'number' }>): Pick<ModelSchemaField, 'min' | 'max' | 'step' | 'minExclusive' | 'maxExclusive'> {
  return {
    ...(control.min === undefined ? {} : { min: control.min }),
    ...(control.max === undefined ? {} : { max: control.max }),
    ...(control.step === undefined ? {} : { step: control.step }),
    ...(control.minExclusive ? { minExclusive: true } : {}),
    ...(control.maxExclusive ? { maxExclusive: true } : {}),
  };
}

// What one of these is made of, when the type says: the fields of an object,
// or of each item of a list of objects (`list` tells `ServiceTime[]`, which a
// loop over it hands one of, from a plain object). A field that is itself an
// object or a list of them carries its own shape, down to the depth a List
// property's item fields nest (LIMITS.listFieldDepthMax).
function shapeOf(control: PropControl, depth: number): { readonly fields: readonly PropShapeField[]; readonly list: boolean } | undefined {
  assert(depth <= LIMITS.listFieldDepthMax, 'shapeOf: the shape nests within its bound');
  const group = control.kind === 'group' ? control : control.kind === 'list' && control.item.kind === 'group' ? control.item : undefined;
  if (group === undefined || group.fields.length === 0) {
    return undefined;
  }
  return { fields: group.fields.map((field) => shapeFieldOf(field, depth)), list: control.kind === 'list' };
}

// One member of a shape: its type, and what the type cannot say on its own.
function shapeFieldOf(field: PropMember, depth: number): PropShapeField {
  const control = field.control;
  const nested = depth < LIMITS.listFieldDepthMax ? shapeOf(control, depth + 1) : undefined;
  // Options written as expressions (`flag={true}`) are not words an Option field can hold.
  const options =
    control.kind === 'choice' && !control.numeric && control.options.every((option) => option.written === 'string')
      ? control.options.map((option) => option.value)
      : undefined;
  return {
    name: field.name,
    type: schemaTypeOf(control).type,
    ...(control.kind === 'text' && control.format !== undefined ? { format: control.format } : {}),
    ...(options === undefined ? {} : { options }),
    ...(nested === undefined ? {} : { shape: nested.fields, shapeIsList: nested.list }),
    ...(field.presence === 'optional' ? { optional: true } : {}),
  };
}
