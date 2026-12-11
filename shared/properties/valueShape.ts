// The shape of a value a designer builds by hand in a prop's field, when its type is structured data
// rather than one word: `schema: Record<string, unknown> | Record<string, unknown>[] | false` is a choice
// of three shapes (off, one item of named fields, a list of them), and each item is a set of named
// fields whose values may be anything. The prop model (propModel.ts, kinds `record` and `union`)
// says it; the schema carries it to both panels as `valueType: { kind: 'shape' }` (propSchema.ts);
// the instance panel draws it (src/features/props/ShapeValueField.tsx) and writes a JS literal.
//
// A value shape is finite data the producer derived from a type that may name itself
// (`type Json = … | Json[]`); the producer ends such a type where it repeats (cycle detection on
// the aliases it follows), so a shape is a tree. The parser below checks it is one, and bounds its
// depth by the page tree's (a shape deeper than any page could hold is a broken producer).

import { assert } from '../core/assert';
import { LIMITS, PLATFORM_LIMITS } from '../core/limits';
import { toArray, toRecord } from '../core/record';

/** How a union says "nothing": written `false`, written `null`, or the prop left out. */
export const SHAPE_OFF = ['false', 'null'] as const;
export type ShapeOff = (typeof SHAPE_OFF)[number];

export type ValueShape =
  | { readonly kind: 'text' }
  | { readonly kind: 'number' }
  | { readonly kind: 'switch' }
  | { readonly kind: 'choice'; readonly options: readonly string[] }
  // Named fields the designer names: `Record<string, T>`, `{ [key: string]: T }`, `object`.
  // `value` undefined: any value (`unknown`, `any`), each field choosing its own kind.
  | { readonly kind: 'record'; readonly value: ValueShape | undefined }
  // Named fields the type names.
  | { readonly kind: 'group'; readonly fields: readonly ShapeField[] }
  // `item` undefined: items of any kind.
  | { readonly kind: 'list'; readonly item: ValueShape | undefined }
  // Different shapes: the designer picks one, then fills it. `off` is the "nothing" the type allows.
  | { readonly kind: 'union'; readonly branches: readonly ValueShape[]; readonly off: ShapeOff | undefined }
  // A value only code can give (a function, a type nothing fills).
  | { readonly kind: 'code' };
export type ValueShapeKind = ValueShape['kind'];
export const VALUE_SHAPE_KINDS = [
  'text',
  'number',
  'switch',
  'choice',
  'record',
  'group',
  'list',
  'union',
  'code',
] as const satisfies readonly ValueShapeKind[];

export interface ShapeField {
  readonly name: string;
  readonly shape: ValueShape;
  readonly optional: boolean;
}

/** A union holds at least two shapes, or one shape and its "off". */
export const VALUE_SHAPE_LIMITS = {
  depthMax: LIMITS.treeDepthMax,
  branchesMax: PLATFORM_LIMITS.arrayLengthMax,
  fieldsMax: LIMITS.propSchemaFieldsMax,
  optionsMax: LIMITS.propOptionsMax,
  nameCharsMax: LIMITS.attrCharsMax,
} as const;

/** A value shape from elsewhere (IPC, a stored schema), parsed: every kind known, every bound checked. */
export function parseValueShape(input: unknown, where = 'shape', depth = 0): ValueShape {
  if (depth > VALUE_SHAPE_LIMITS.depthMax) {
    fail(where, `nesting exceeds ${VALUE_SHAPE_LIMITS.depthMax}`);
  }
  const value = toRecord(input);
  if (value === undefined) {
    fail(where, 'expected object');
  }
  const kind = VALUE_SHAPE_KINDS.find((candidate) => candidate === value['kind']);
  if (kind === undefined) {
    fail(`${where}.kind`, `expected one of ${VALUE_SHAPE_KINDS.join(', ')}`);
  }
  switch (kind) {
    case 'text':
    case 'number':
    case 'switch':
    case 'code':
      return { kind };
    case 'choice': {
      const options = strings(value['options'], `${where}.options`, VALUE_SHAPE_LIMITS.optionsMax);
      if (options.length === 0) {
        fail(`${where}.options`, 'a choice has options');
      }
      return { kind, options };
    }
    case 'record':
      return { kind, value: value['value'] === undefined ? undefined : parseValueShape(value['value'], `${where}.value`, depth + 1) };
    case 'list':
      return { kind, item: value['item'] === undefined ? undefined : parseValueShape(value['item'], `${where}.item`, depth + 1) };
    case 'group': {
      const list = toArray(value['fields']);
      if (list === undefined || list.length > VALUE_SHAPE_LIMITS.fieldsMax) {
        fail(`${where}.fields`, 'expected a bounded list');
      }
      const fields = list.map((field, index) => parseShapeField(field, `${where}.fields[${index}]`, depth + 1));
      if (new Set(fields.map((field) => field.name)).size !== fields.length) {
        fail(`${where}.fields`, 'field names must be unique');
      }
      return { kind, fields };
    }
    case 'union': {
      const list = toArray(value['branches']);
      if (list === undefined || list.length > VALUE_SHAPE_LIMITS.branchesMax) {
        fail(`${where}.branches`, 'expected a bounded list');
      }
      const branches = list.map((branch, index) => parseValueShape(branch, `${where}.branches[${index}]`, depth + 1));
      const off = value['off'] === undefined ? undefined : SHAPE_OFF.find((candidate) => candidate === value['off']);
      if (value['off'] !== undefined && off === undefined) {
        fail(`${where}.off`, `expected one of ${SHAPE_OFF.join(', ')}`);
      }
      if (branches.length + (off === undefined ? 0 : 1) < 2) {
        fail(`${where}.branches`, 'a union has two shapes, or a shape and off');
      }
      if (branches.some((branch) => branch.kind === 'union')) {
        fail(`${where}.branches`, 'a union is flat');
      }
      return { kind, branches, off };
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function parseShapeField(input: unknown, where: string, depth: number): ShapeField {
  const value = toRecord(input);
  if (value === undefined) {
    fail(where, 'expected object');
  }
  const name = value['name'];
  if (typeof name !== 'string' || name === '' || name.length > VALUE_SHAPE_LIMITS.nameCharsMax) {
    fail(`${where}.name`, 'expected a bounded non-empty string');
  }
  if (typeof value['optional'] !== 'boolean') {
    fail(`${where}.optional`, 'expected boolean');
  }
  return { name, shape: parseValueShape(value['shape'], `${where}.shape`, depth), optional: value['optional'] };
}

function strings(input: unknown, where: string, max: number): readonly string[] {
  const list = toArray(input);
  if (list === undefined || list.length > max) {
    fail(where, 'expected a bounded list');
  }
  return list.map((item, index) => {
    if (typeof item !== 'string' || item.length > VALUE_SHAPE_LIMITS.nameCharsMax) {
      fail(`${where}[${index}]`, 'expected a bounded string');
    }
    return item;
  });
}

function fail(where: string, what: string): never {
  throw new Error(`ValueShape.${where}: ${what}`);
}

/** Whether a shape is one a designer fills by hand (structured data, or a choice between shapes). */
export function isStructuredShape(shape: ValueShape): boolean {
  assert(VALUE_SHAPE_KINDS.includes(shape.kind), 'isStructuredShape: a known kind');
  return shape.kind === 'record' || shape.kind === 'list' || shape.kind === 'union' || shape.kind === 'group';
}
