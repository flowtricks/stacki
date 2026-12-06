// A JS literal written as clean source: a structured prop's starter templates (shapeTemplates.ts) are built as these
// and printed into the prop.
//
//   schema={{
//     "@context": "https://schema.org",
//     "@type": "LocalBusiness",
//     name: "",
//   }}
//
// The printer writes what Prettier writes for these (two-space indent, double quotes, keys quoted only when needed,
// trailing commas), so the project's formatter leaves it alone. Editing the value is the props panel's own fields and
// list (ShapeValueField.tsx), which read and write the source themselves. Pure, so every spelling is pinned by a table.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';

export type LiteralValue =
  | { readonly kind: 'text'; readonly value: string }
  // As written (`1.50`, `-2`).
  | { readonly kind: 'number'; readonly text: string }
  | { readonly kind: 'switch'; readonly value: boolean }
  | { readonly kind: 'null' }
  | { readonly kind: 'list'; readonly items: readonly LiteralValue[] }
  // Fields in their written order.
  | { readonly kind: 'record'; readonly fields: readonly LiteralField[] };

export interface LiteralField {
  readonly key: string;
  readonly value: LiteralValue;
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
// One line holds a list of words this long at most, as Prettier's 80-column default leaves it.
const INLINE_LIST_CHARS_MAX = 60;

/** The literal as source: Prettier's layout for it, starting at `indent` spaces. */
export function printLiteral(value: LiteralValue, indent = 0): string {
  assert(indent >= 0, 'printLiteral: indent is a count');
  const depth = Math.floor(indent / 2);
  assert(depth <= LIMITS.treeDepthMax, 'printLiteral: a literal nests no deeper than the page tree');
  const pad = ' '.repeat(indent + 2);
  const close = ' '.repeat(indent);
  switch (value.kind) {
    case 'text':
      return JSON.stringify(value.value);
    case 'number':
      return value.text;
    case 'switch':
      return value.value ? 'true' : 'false';
    case 'null':
      return 'null';
    case 'list': {
      if (value.items.length === 0) {
        return '[]';
      }
      const scalars = value.items.every((item) => item.kind !== 'list' && item.kind !== 'record');
      const inline = `[${value.items.map((item) => printLiteral(item, indent)).join(', ')}]`;
      if (scalars && inline.length <= INLINE_LIST_CHARS_MAX) {
        return inline;
      }
      return `[\n${value.items.map((item) => `${pad}${printLiteral(item, indent + 2)},`).join('\n')}\n${close}]`;
    }
    case 'record': {
      if (value.fields.length === 0) {
        return '{}';
      }
      return `{\n${value.fields.map((field) => `${pad}${printKey(field.key)}: ${printLiteral(field.value, indent + 2)},`).join('\n')}\n${close}}`;
    }
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

function printKey(key: string): string {
  return IDENTIFIER.test(key) ? key : JSON.stringify(key);
}
