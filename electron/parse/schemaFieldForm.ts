// A reader's schema field (SchemaField, astroParserTypes.ts) and the shared
// schema's (PropField, shared/properties/propSchema.ts) are one field in two
// spellings: the reader's leaves keys present but undefined, the shared one
// leaves them out, as exact optional types say. Forwarding
// (shared/properties/propForwarding.ts) works on the shared spelling; both
// scans (Desktop's and Studio's) turn their fields into it and back here.

import { assert } from '../../shared/core/assert';
import { definedFields } from '../../shared/core/boundary';
import type { PropField } from '../../shared/properties/propSchema';
import type { SchemaFieldType } from '../../shared/properties/propModelSchema';
import type { SchemaField } from './astroParserTypes';

const SCHEMA_FIELD_TYPES = ['enum', 'attrs', 'code', 'string', 'number', 'boolean', 'other'] as const satisfies readonly SchemaFieldType[];

/** A reader's field in the shared spelling: undefined keys absent; an undefined default stays explicit, as parseField keeps it. */
export function propFieldOf(field: SchemaField): PropField {
  const out: PropField = { ...definedFields({ ...field }), name: field.name, type: field.type, optional: field.optional, default: field.default };
  assert(out.name === field.name, 'propFieldOf: the field keeps its name');
  return out;
}

/**
 * A shared field back in the reader's spelling. Forwarding only writes a type
 * some reader made, so a type outside the reader's words is a field no reader
 * made: undefined, and the caller leaves it out.
 */
export function schemaFieldOf(field: PropField): SchemaField | undefined {
  const type = SCHEMA_FIELD_TYPES.find((candidate) => candidate === field.type);
  if (type === undefined) {
    return undefined;
  }
  const out: SchemaField = { ...field, type, default: field.default };
  assert(out.type === field.type, 'schemaFieldOf: the type is kept');
  return out;
}
