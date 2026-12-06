// Starter values for structured data whose documentation names a known format: a prop documented as
// JSON-LD or schema.org structured data offers an Organization, a LocalBusiness and an FAQ page in its
// ⋯ menu while it is empty (Start from …), each with the keys search engines read, ready to fill in. A designer who has never
// written JSON-LD gets the right `@context`, `@type` and field names without looking them up.

import { assert } from '../../../shared/core/assert';
import type { LiteralField, LiteralValue } from './literalValue';

export const SHAPE_TEMPLATE_IDS = ['organization', 'localBusiness', 'faqPage'] as const;
export type ShapeTemplateId = (typeof SHAPE_TEMPLATE_IDS)[number];

// The documentation words that say a prop holds schema.org structured data.
const STRUCTURED_DATA = /json[-\s]?ld|schema\.org|structured data|rich results?/i;

/** The starter templates a prop's documentation asks for; none when it names no known format. */
export function templatesFor(documentation: string | undefined): readonly ShapeTemplateId[] {
  return documentation !== undefined && STRUCTURED_DATA.test(documentation) ? SHAPE_TEMPLATE_IDS : [];
}

const text = (value: string): LiteralValue => ({ kind: 'text', value });
const record = (fields: readonly (readonly [string, LiteralValue])[]): LiteralValue => ({
  kind: 'record',
  fields: fields.map(([key, value]): LiteralField => ({ key, value })),
});

/** A template's value: the schema.org type with its usual fields, the words left empty to fill in. */
export function templateValue(id: ShapeTemplateId): LiteralValue {
  const context = ['@context', text('https://schema.org')] as const;
  switch (id) {
    case 'organization':
      return record([context, ['@type', text('Organization')], ['name', text('')], ['url', text('')], ['logo', text('')]]);
    case 'localBusiness':
      return record([
        context,
        ['@type', text('LocalBusiness')],
        ['name', text('')],
        ['url', text('')],
        ['telephone', text('')],
        [
          'address',
          record([
            ['@type', text('PostalAddress')],
            ['streetAddress', text('')],
            ['addressLocality', text('')],
            ['postalCode', text('')],
          ]),
        ],
        ['openingHours', text('')],
      ]);
    case 'faqPage': {
      const question = record([
        ['@type', text('Question')],
        ['name', text('')],
        [
          'acceptedAnswer',
          record([
            ['@type', text('Answer')],
            ['text', text('')],
          ]),
        ],
      ]);
      const value = record([context, ['@type', text('FAQPage')], ['mainEntity', { kind: 'list', items: [question] }]]);
      assert(value.kind === 'record', 'templateValue: a template is a record');
      return value;
    }
    default: {
      const exhaustive: never = id;
      return exhaustive;
    }
  }
}
