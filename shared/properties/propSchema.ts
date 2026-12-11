// Component schemas travel as arrays over IPC and as Maps in local symbol reads.
// Parse the metadata the props panel consumes, including branch-specific defaults,
// rather than carrying unknown shapes into control and visibility decisions.
import { assert } from '../core/assert';
import { LIMITS, PLATFORM_LIMITS } from '../core/limits';
import { toArray, toRecord } from '../core/record';
import { definedFields } from '../core/boundary';
import { parseValueShape, type ValueShape } from './valueShape';

export type PropDefault = string | number | boolean;
export interface DefaultRule {
  readonly prop: string;
  readonly is: string;
  readonly then: string;
  readonly otherwise: string;
}
export interface UnionBranch {
  readonly forbids: readonly string[];
  readonly pins: Readonly<Record<string, readonly string[]>>;
  readonly defaults: Readonly<Record<string, string | number>>;
  readonly rules: Readonly<Record<string, DefaultRule>>;
  readonly docs: Readonly<Record<string, string>>;
}
export interface PropUnion {
  readonly names: readonly string[];
  readonly branches: readonly UnionBranch[];
}
/**
 * One member of an object type, or of each item of a list of objects. Beyond
 * its name and type it can carry what the type cannot say on its own: the
 * `@format` word of a text member (`color`, `date`), the choices of an enum,
 * and, for a nested list or object, its own members (`shape`, with
 * `shapeIsList` for a list of them).
 */
export interface PropShapeField {
  readonly name: string;
  readonly type: string;
  readonly format?: string;
  readonly options?: readonly string[];
  readonly shape?: readonly PropShapeField[];
  readonly shapeIsList?: boolean;
  // A member declared with `?`, which an object written from fields leaves out until it is given.
  readonly optional?: boolean;
}
/**
 * One kind of item a list of a union holds (`(string | { src: string; alt: string })[]`):
 * plain words, or an object of these members. `tag` is the member whose one
 * literal word names the kind (`type: "image"`) when the union is discriminated.
 */
export type PropItemVariant = { readonly kind: 'text' } | { readonly kind: 'object'; readonly shape: readonly PropShapeField[]; readonly tag?: PropVariantTag };
export interface PropVariantTag {
  readonly key: string;
  readonly value: string;
}
// Kinds of item one list holds: as many as the component declares (propModel.ts listVariantsMax).
export const PROP_ITEM_VARIANTS_MAX = PLATFORM_LIMITS.arrayLengthMax;
// What a value only code can give is (see propModelSchema.ts schemaTypeOf): an object,
// a function (an action) or a type no field can fill in (`any`, a promise).
export const CODE_KINDS = ['object', 'function', 'opaque'] as const;
export type CodeKind = (typeof CODE_KINDS)[number];
/**
 * What each item of a list prop is when its type says so (`widths: number[]`,
 * `Array<string>`, `("a" | "b")[]`): the editor draws every item with that kind's control.
 * Absent for a list of objects (its `shape` says) and for one whose type does not say.
 */
export const PROP_ITEM_KINDS = ['text', 'number', 'switch', 'choice'] as const;
export type PropItemKind = (typeof PROP_ITEM_KINDS)[number];
/**
 * A default the component computes from its other props, as code an instance
 * panel weighs for the values one instance sets (src/features/props/propRules.ts):
 * the `named[variant]` of `label ?? named[variant]`, or a destructure default
 * such as `variant === "play" ? "Play" : "Close"`. `locals` names the prop each
 * destructured local holds (`{ variant: "variant", kind: "type" }`), and
 * `tables` the frontmatter's `const` lookup tables the code indexes, each
 * option's entry as code (`{ named: { play: 'pressed ? "Pause" : "Play"' } }`).
 * Main reads it (electron/properties/variantDefaults.ts computedDefaultsOf).
 */
export interface ComputedDefault {
  readonly code: string;
  readonly locals: Readonly<Record<string, string>>;
  readonly tables: Readonly<Record<string, Readonly<Record<string, string>>>>;
}
/**
 * A value a control of its own fills and writes as code (propModelSchema.ts valueTypeOf): an entry of a
 * content collection (`CollectionEntry<"clinics">`), a `Date`, an imported picture's `ImageMetadata`.
 */
export type PropValueType =
  | { readonly kind: 'entry'; readonly collection: string }
  | { readonly kind: 'date' }
  | { readonly kind: 'image' }
  // Structured data a designer builds by hand: a record, a list of them, a choice of shapes (valueShape.ts).
  | { readonly kind: 'shape'; readonly shape: ValueShape };
export const PROP_VALUE_TYPE_KINDS = ['entry', 'date', 'image', 'shape'] as const satisfies readonly PropValueType['kind'][];

export interface PropField {
  readonly name: string;
  // Type text stays open: local schema readers may retain the authored type name.
  readonly type: string;
  readonly optional: boolean;
  readonly options?: readonly string[];
  readonly numeric?: boolean;
  // Options of a mixed choice written as expressions (`flag={true}`), not strings.
  readonly expressionOptions?: readonly string[];
  readonly codeKind?: CodeKind;
  // The declared type as written, one line, on props whose value is set in code.
  readonly typeText?: string;
  // What the value is when a control of its own fills it; absent for a plain value.
  readonly valueType?: PropValueType;
  readonly default?: PropDefault | undefined;
  readonly defaultExpr?: boolean;
  // The default computed from other props, which an instance weighs for its own values.
  readonly computedDefault?: ComputedDefault;
  // The project file an expression default imports, for its thumbnail only:
  // the default itself is still the expression.
  readonly defaultAsset?: string;
  readonly hint?: string;
  readonly doc?: string;
  // What a text value is when the component's own code says so: `link` for a value its template hands to an `href`
  // (`<a href={cta}>`). A `@format` in `doc` says more and wins (propKinds.ts isLinkProp).
  readonly format?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly minExclusive?: boolean;
  readonly maxExclusive?: boolean;
  readonly shape?: readonly PropShapeField[];
  readonly shapeIsList?: boolean;
  // The kind of each item of a list prop whose items are plain values; a choice's words are `options`.
  readonly itemKind?: PropItemKind;
  // The kinds of item a list of a union holds, two or more; absent when its items are one kind.
  readonly itemVariants?: readonly PropItemVariant[];
  readonly unions?: readonly PropUnion[];
  // The prop's `@deprecated` notice ('' for the bare tag); absent when it is not deprecated.
  readonly deprecated?: string;
  // 'unread' when the component never reads the prop (the "Not used" tag); absent when it does or cannot tell.
  readonly usage?: PropFieldUsage;
  // The component this prop is handed to and takes its type from (`<Section theme={theme}>`): its name, as
  // the scan lists it. Absent when the prop's own type is what the field shows (propForwarding.ts).
  readonly forwardedFrom?: string;
}
/** Whether a component reads a prop, as the prop model states it (propModel.ts PROP_USAGES). */
export const PROP_FIELD_USAGES = ['read', 'unread', 'unknown'] as const;
export type PropFieldUsage = (typeof PROP_FIELD_USAGES)[number];
export type PropSchema = ReadonlyMap<string, PropField>;

export function parseField(input: unknown, where: string): PropField {
  const value = schemaRecord(input, where);
  const name = schemaText(value['name'], `${where}.name`);
  if (!name.length) {
    fail(where, 'name: expected non-empty string');
  }
  const field = {
    name,
    type: schemaText(value['type'], `${where}.type`),
    optional: schemaBoolean(value['optional'], `${where}.optional`),
    ...schemaOptionalMetadata(value, where),
    ...definedFields({
      options: schemaOptional(value, 'options', where, (input, at) => schemaStrings(input, at, LIMITS.propOptionsMax)),
      expressionOptions: schemaOptional(value, 'expressionOptions', where, (input, at) => schemaStrings(input, at, LIMITS.propOptionsMax)),
      codeKind: schemaOptional(value, 'codeKind', where, schemaCodeKind),
      valueType: schemaOptional(value, 'valueType', where, schemaValueType),
      itemKind: schemaOptional(value, 'itemKind', where, schemaItemKind),
      itemVariants: schemaOptional(value, 'itemVariants', where, schemaItemVariants),
      usage: schemaOptional(value, 'usage', where, schemaUsage),
      format: schemaOptional(value, 'format', where, schemaText),
      forwardedFrom: schemaOptional(value, 'forwardedFrom', where, schemaComponentName),
      computedDefault: schemaOptional(value, 'computedDefault', where, schemaComputedDefault),
      shape: schemaOptional(value, 'shape', where, (input, at) => schemaShape(input, at, 1, shapeBudget())),
      unions: schemaOptional(value, 'unions', where, (input, at) => schemaArray(input, at, LIMITS.propOptionsMax).map((union) => schemaUnion(union, at))),
    }),
  };
  // An explicit undefined default is part of the existing in-process protocol.
  return 'default' in value
    ? {
        ...field,
        default: value['default'] === undefined ? undefined : schemaDefault(value['default'], `${where}.default`),
      }
    : field;
}

export function parsePropSchema(input: unknown): PropSchema {
  if (!(input instanceof Map)) {
    fail('root', 'expected Map');
  }
  if (input.size > LIMITS.propSchemaFieldsMax) {
    fail('root', `exceeds ${LIMITS.propSchemaFieldsMax} fields`);
  }
  const entries: ReadonlyMap<unknown, unknown> = input;
  const out = new Map<string, PropField>();
  for (const [key, value] of entries) {
    if (typeof key !== 'string') {
      fail('root', 'expected string keys');
    }
    const field = parseField(value, key);
    if (field.name !== key) {
      fail(key, `field name ${JSON.stringify(field.name)} does not match its key`);
    }
    out.set(key, field);
  }
  assert(out.size === entries.size, 'parsePropSchema: every key becomes one field');
  return out;
}

function fail(where: string, what: string): never {
  throw new Error(`PropSchema.${where}: ${what}`);
}
function schemaRecord(input: unknown, where: string): Record<string, unknown> {
  const value = toRecord(input);
  if (!value) {
    fail(where, 'expected object');
  }
  if (Object.keys(value).length > LIMITS.propSchemaFieldsMax) {
    fail(where, 'too many fields');
  }
  return value;
}
function schemaText(input: unknown, where: string): string {
  if (typeof input !== 'string') {
    if (where.endsWith('.name')) {
      fail(where, 'expected non-empty string');
    }
    fail(where, 'expected string');
  }
  if (input.length > LIMITS.attrCharsMax) {
    fail(where, 'string exceeds limit');
  }
  return input;
}
function schemaBoolean(input: unknown, where: string): boolean {
  if (typeof input !== 'boolean') {
    fail(where, 'expected boolean');
  }
  return input;
}
function schemaNumber(input: unknown, where: string): number {
  if (typeof input !== 'number') {
    fail(where, 'expected number');
  }
  if (!Number.isFinite(input)) {
    fail(where, 'expected finite number');
  }
  return input;
}
function schemaDefault(input: unknown, where: string): PropDefault {
  if (typeof input === 'string') {
    return schemaText(input, where);
  }
  if (typeof input === 'boolean') {
    return input;
  }
  return schemaNumber(input, where);
}
function schemaArray(input: unknown, where: string, maximum: number): readonly unknown[] {
  const value = toArray(input);
  if (!value) {
    fail(where, 'expected array');
  }
  if (value.length > maximum) {
    if (where.endsWith('.options')) {
      fail(where, `options exceed ${maximum}`);
    }
    fail(where, `array exceeds ${maximum}`);
  }
  return value;
}
function schemaStrings(input: unknown, where: string, maximum: number): readonly string[] {
  const values = schemaArray(input, where, maximum);
  if (values.some((value) => typeof value !== 'string')) {
    fail(where, 'expected string array');
  }
  const strings = values.map((value) => schemaText(value, where));
  assert(strings.length === values.length, 'schemaStrings: every value is kept');
  return strings;
}

// Undefined metadata is omitted because absence has meaning to the field renderer.
function schemaOptional<T>(record: Readonly<Record<string, unknown>>, key: string, where: string, parse: (input: unknown, where: string) => T): T | undefined {
  return record[key] === undefined ? undefined : parse(record[key], `${where}.${key}`);
}
function schemaOptionalMetadata(value: Readonly<Record<string, unknown>>, where: string) {
  return definedFields({
    numeric: schemaOptional(value, 'numeric', where, schemaBoolean),
    defaultExpr: schemaOptional(value, 'defaultExpr', where, schemaBoolean),
    shapeIsList: schemaOptional(value, 'shapeIsList', where, schemaBoolean),
    minExclusive: schemaOptional(value, 'minExclusive', where, schemaBoolean),
    maxExclusive: schemaOptional(value, 'maxExclusive', where, schemaBoolean),
    min: schemaOptional(value, 'min', where, schemaNumber),
    max: schemaOptional(value, 'max', where, schemaNumber),
    step: schemaOptional(value, 'step', where, schemaNumber),
    doc: schemaOptional(value, 'doc', where, schemaText),
    defaultAsset: schemaOptional(value, 'defaultAsset', where, schemaText),
    hint: schemaOptional(value, 'hint', where, schemaText),
    typeText: schemaOptional(value, 'typeText', where, schemaText),
    deprecated: schemaOptional(value, 'deprecated', where, schemaText),
  });
}
function schemaValueType(input: unknown, where: string): PropValueType {
  const value = schemaRecord(input, where);
  const kind = PROP_VALUE_TYPE_KINDS.find((candidate) => candidate === value['kind']);
  if (kind === undefined) {
    fail(`${where}.kind`, `expected one of ${PROP_VALUE_TYPE_KINDS.join(', ')}`);
  }
  if (kind === 'shape') {
    return { kind, shape: parseValueShape(value['shape'], `${where}.shape`) };
  }
  if (kind !== 'entry') {
    return { kind };
  }
  const collection = schemaText(value['collection'], `${where}.collection`);
  if (!/^[A-Za-z0-9_$-]+$/.test(collection)) {
    fail(`${where}.collection`, 'expected a collection name');
  }
  return { kind, collection };
}
function schemaCodeKind(input: unknown, where: string): CodeKind {
  const kind = CODE_KINDS.find((candidate) => candidate === input);
  if (kind === undefined) {
    fail(where, `expected one of ${CODE_KINDS.join(', ')}`);
  }
  return kind;
}
function schemaItemKind(input: unknown, where: string): PropItemKind {
  const kind = PROP_ITEM_KINDS.find((candidate) => candidate === input);
  if (kind === undefined) {
    fail(where, `expected one of ${PROP_ITEM_KINDS.join(', ')}`);
  }
  return kind;
}
// Two or more kinds; an object's shape is bounded as any shape is, and its tag names one of its members.
function schemaItemVariants(input: unknown, where: string): readonly PropItemVariant[] {
  const variants = schemaArray(input, where, PROP_ITEM_VARIANTS_MAX).map((item, index): PropItemVariant => {
    const at = `${where}[${index}]`;
    const value = schemaRecord(item, at);
    if (value['kind'] === 'text') {
      return { kind: 'text' };
    }
    if (value['kind'] !== 'object') {
      fail(`${at}.kind`, 'expected text or object');
    }
    const shape = schemaShape(value['shape'], `${at}.shape`, 1, shapeBudget());
    if (shape.length === 0) {
      fail(`${at}.shape`, 'an object kind has a member');
    }
    const tag = schemaOptional(value, 'tag', at, schemaVariantTag);
    if (tag !== undefined && !shape.some((member) => member.name === tag.key)) {
      fail(`${at}.tag`, 'the tag names a member of the shape');
    }
    return tag === undefined ? { kind: 'object', shape } : { kind: 'object', shape, tag };
  });
  if (variants.length < 2) {
    fail(where, 'a list of a union has at least two kinds of item');
  }
  return variants;
}
function schemaVariantTag(input: unknown, where: string): PropVariantTag {
  const value = schemaRecord(input, where);
  const key = schemaText(value['key'], `${where}.key`);
  if (key.length === 0) {
    fail(`${where}.key`, 'expected non-empty string');
  }
  return { key, value: schemaText(value['value'], `${where}.value`) };
}
// A component's name as the scan lists it: a file's base name, one line.
const COMPONENT_NAME_RE = /^[^\u0000-\u001f\u007f]+$/;
function schemaComponentName(input: unknown, where: string): string {
  const name = schemaText(input, where);
  if (name.length > LIMITS.tagNameCharsMax) {
    fail(where, `exceeds ${LIMITS.tagNameCharsMax} characters`);
  }
  if (!COMPONENT_NAME_RE.test(name)) {
    fail(where, 'expected a component name');
  }
  return name;
}
function schemaUsage(input: unknown, where: string): PropFieldUsage {
  const usage = PROP_FIELD_USAGES.find((candidate) => candidate === input);
  if (usage === undefined) {
    fail(where, `expected one of ${PROP_FIELD_USAGES.join(', ')}`);
  }
  return usage;
}
// A computed default's code is non-empty; its locals and tables are bounded like a schema's props and options.
function schemaComputedDefault(input: unknown, where: string): ComputedDefault {
  const value = schemaRecord(input, where);
  const code = schemaText(value['code'], `${where}.code`).trim();
  if (code.length === 0) {
    fail(`${where}.code`, 'expected non-empty string');
  }
  const locals = schemaDictionary(value['locals'], `${where}.locals`, schemaText);
  const tablesRecord = schemaRecord(value['tables'] ?? {}, `${where}.tables`);
  if (Object.keys(tablesRecord).length > LIMITS.propOptionsMax) {
    fail(`${where}.tables`, `exceeds ${LIMITS.propOptionsMax} tables`);
  }
  const tables = schemaDictionary(tablesRecord, `${where}.tables`, (entries, at) => {
    const record = schemaRecord(entries, at);
    if (Object.keys(record).length > LIMITS.propOptionsMax) {
      fail(at, `exceeds ${LIMITS.propOptionsMax} entries`);
    }
    return schemaDictionary(record, at, schemaText);
  });
  assert(Object.keys(locals).length <= LIMITS.propSchemaFieldsMax, 'schemaComputedDefault: locals are bounded');
  return { code, locals, tables };
}
interface ShapeBudget {
  readonly take: () => boolean;
}
function shapeBudget(): ShapeBudget {
  let remaining = LIMITS.propSchemaFieldsMax;
  return {
    take: () => {
      remaining -= 1;
      return remaining >= 0;
    },
  };
}
// A nested shape is bounded in depth (LIMITS.listFieldDepthMax) and in how many members it holds in all.
function schemaShape(input: unknown, where: string, depth: number, budget: ShapeBudget): readonly PropShapeField[] {
  if (depth > LIMITS.listFieldDepthMax) {
    fail(where, `shape nesting exceeds ${LIMITS.listFieldDepthMax}`);
  }
  return schemaArray(input, where, LIMITS.propSchemaFieldsMax).map((item) => {
    if (!budget.take()) {
      fail(where, `shape exceeds ${LIMITS.propSchemaFieldsMax} members`);
    }
    const value = schemaRecord(item, where);
    const nested = schemaOptional(value, 'shape', where, (input, at) => schemaShape(input, at, depth + 1, budget));
    const options = schemaOptional(value, 'options', where, (input, at) => schemaStrings(input, at, LIMITS.propOptionsMax));
    const format = schemaOptional(value, 'format', where, schemaText);
    const isList = schemaOptional(value, 'shapeIsList', where, schemaBoolean);
    const optional = schemaOptional(value, 'optional', where, schemaBoolean);
    return {
      name: schemaText(value['name'], `${where}.name`),
      type: schemaText(value['type'], `${where}.type`),
      ...definedFields({ format, options, shape: nested, shapeIsList: isList, optional }),
    };
  });
}
function schemaDictionary<T>(input: unknown, where: string, parse: (value: unknown, where: string) => T): Readonly<Record<string, T>> {
  const record = schemaRecord(input === undefined ? {} : input, where);
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [schemaText(key, where), parse(value, `${where}.${key}`)]));
}
function schemaUnion(input: unknown, where: string): PropUnion {
  const value = schemaRecord(input, where);
  return {
    names: schemaStrings(value['names'], `${where}.names`, LIMITS.propSchemaFieldsMax),
    branches: schemaArray(value['branches'], `${where}.branches`, LIMITS.propOptionsMax).map((branch) => schemaBranch(branch, where)),
  };
}
function schemaBranch(input: unknown, where: string): UnionBranch {
  const value = schemaRecord(input, where);
  return {
    forbids: schemaStrings(value['forbids'], `${where}.forbids`, LIMITS.propSchemaFieldsMax),
    pins: schemaDictionary(value['pins'], `${where}.pins`, (input, at) => schemaStrings(input, at, LIMITS.propOptionsMax)),
    defaults: schemaDictionary(value['defaults'], `${where}.defaults`, (input, at) =>
      typeof input === 'string' ? schemaText(input, at) : schemaNumber(input, at),
    ),
    rules: schemaDictionary(value['rules'], `${where}.rules`, schemaRule),
    docs: schemaDictionary(value['docs'], `${where}.docs`, schemaText),
  };
}
function schemaRule(input: unknown, where: string): DefaultRule {
  const value = schemaRecord(input, where);
  return {
    prop: schemaText(value['prop'], `${where}.prop`),
    is: schemaText(value['is'], `${where}.is`),
    then: schemaText(value['then'], `${where}.then`),
    otherwise: schemaText(value['otherwise'], `${where}.otherwise`),
  };
}
