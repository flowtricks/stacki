// The zod each REST field type writes into the collection's schema. Only API that zod 3 (Astro 5) and zod 4 (Astro 6
// and 7) both have (docs/cms-sources-astro-facts.md §5). Text coerces, so an API that sends `12` where it sent "12"
// still builds; a number coerces from text; true/false never coerces (zod reads the text "false" as true).
import type { RestFieldType } from './restDetect';

export const REST_FIELD_SCHEMA = {
  text: 'z.coerce.string()',
  'long-text': 'z.coerce.string()',
  number: 'z.coerce.number()',
  boolean: 'z.boolean()',
  date: 'z.coerce.date()',
  link: 'z.string().url()',
  image: 'z.string().url()',
  list: 'z.array(z.union([z.string(), z.number(), z.boolean()]))',
  json: 'z.string()',
} as const satisfies Record<RestFieldType, string>;

/** A field's schema text: every field but the page address is optional, since an API may leave any of them out. */
export function restFieldSchema(type: RestFieldType, role: 'address' | 'field'): string {
  const code = REST_FIELD_SCHEMA[type];
  return role === 'address' ? code : `${code}.optional()`;
}
