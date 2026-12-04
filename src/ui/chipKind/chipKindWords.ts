// What a chip's kind is called, in the words a designer uses: "Image from
// inline-1.webp", "List of 5 items", "True/false". The short name is what a
// screen reader hears before the chip's own text; the tooltip adds what is known.

import { assert } from '../../../shared/core/assert';
import type { MessageKey, Translator } from '../../../shared/properties/i18n/messageRef';
import type { ChipKind, ChipValue } from './chipKindTypes';

const KIND_KEYS: Readonly<Record<ChipKind, MessageKey>> = {
  image: 'props.chipKind.image',
  component: 'props.chipKind.component',
  text: 'props.chipKind.text',
  markup: 'props.chipKind.markup',
  link: 'props.chipKind.link',
  number: 'props.chipKind.number',
  boolean: 'props.chipKind.boolean',
  list: 'props.chipKind.list',
  object: 'props.chipKind.object',
  entry: 'props.chipKind.entry',
  date: 'props.chipKind.date',
  function: 'props.chipKind.function',
  expression: 'props.chipKind.expression',
  empty: 'props.chipKind.empty',
  unknown: 'props.chipKind.unknown',
};

// A detail longer than this is cut: a file name or a component name, never a paragraph.
const DETAIL_CHARS_MAX = 80;

/** The kind's own name: "Image", "List". */
export function chipKindName(kind: ChipKind, translate: Translator): string {
  return translate(KIND_KEYS[kind]);
}

/** The tooltip for a chip's value: its kind, with the count or source when known. */
export function chipKindWords(value: ChipValue, translate: Translator): string {
  const detail = value.detail === undefined ? undefined : value.detail.slice(0, DETAIL_CHARS_MAX);
  const count = value.count;
  switch (value.kind) {
    case 'image':
      return detail === undefined || detail === '' ? translate('props.chipKind.image') : translate('props.chipKind.imageFrom', { file: detail });
    case 'component':
      return detail === undefined || detail === '' ? translate('props.chipKind.component') : translate('props.chipKind.componentNamed', { name: detail });
    case 'list':
      return countWords(count, 'props.chipKind.list', 'props.chipKind.listOf', translate);
    case 'object':
      return countWords(count, 'props.chipKind.object', 'props.chipKind.objectWith', translate);
    case 'text':
    case 'markup':
    case 'link':
    case 'number':
    case 'boolean':
    case 'entry':
    case 'date':
    case 'function':
    case 'expression':
    case 'empty':
    case 'unknown':
      return chipKindName(value.kind, translate);
    default: {
      const exhaustive: never = value.kind;
      return exhaustive;
    }
  }
}

function countWords(count: number | undefined, bare: MessageKey, counted: MessageKey, translate: Translator): string {
  if (count === undefined) {
    return translate(bare);
  }
  assert(Number.isSafeInteger(count), 'chipKindWords: a count is a whole number');
  assert(count >= 0, 'chipKindWords: a count is not negative');
  return translate(counted, { count });
}
