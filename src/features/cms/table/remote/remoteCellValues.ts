// A connected CMS's values (Sanity, Payload) and an Astro entry's as the view compares them (view/viewValues.ts): a
// choice by its value, a reference by its document's title, a list of words or references as its items, rich text as
// its words, a date as calendar text. A row not read yet answers from the list's summary where the summary carries
// the field (`cells`), and is "not read" otherwise.
import { assert } from '../../../../../shared/core/assert';
import type { RemoteCell, RemoteReferenceOption } from '../../../../../shared/properties/cmsRemote';
import { remoteList, remoteObject, type RemoteType, type RemoteValue } from '../../../../../shared/properties/cmsRemoteSchema';
import { plainText } from '../CellParts';
import type { ChoiceOption } from '../tableTypes';
import { EMPTY_VALUE, type CellValue, type ValueKind } from '../view/viewValues';
import { remoteText } from './remoteCells';

/** List items a cell's value reads, and rich text nodes walked for its words. */
const ITEMS_MAX = 200;
const RICH_NODES_MAX = 2_000;
const RICH_CHARS_MAX = 2_000;

export function remoteKind(type: RemoteType): ValueKind {
  switch (type.kind) {
    case 'string':
      return type.options.length > 0 ? 'choice' : 'text';
    case 'text':
    case 'url':
    case 'email':
    case 'slug':
    case 'richText':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'date':
    case 'datetime':
      return 'date';
    case 'reference':
    case 'array':
      return 'list';
    case 'geopoint':
    case 'object':
    case 'image':
    case 'file':
      return 'other';
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/** The values a filter offers for a column: a choice field's choices, a reference's documents by title. */
export function remoteFilterOptions(type: RemoteType, references: (to: readonly string[]) => readonly RemoteReferenceOption[]): readonly ChoiceOption[] {
  if (type.kind === 'string') {
    return type.options.map((option) => ({ value: option.value, label: option.title }));
  }
  const to = referenceTypes(type);
  if (to.length > 0) {
    // Compared by title, since that is what a reference shows and what a person types.
    return references(to).map((option) => ({ value: option.title, label: option.title }));
  }
  if (type.kind === 'array') {
    const strings = type.of.find((member) => member.kind === 'string');
    return strings?.kind === 'string' ? strings.options.map((option) => ({ value: option.value, label: option.title })) : [];
  }
  return [];
}

export function remoteCellValue(
  type: RemoteType,
  value: RemoteValue | undefined,
  references: (to: readonly string[]) => readonly RemoteReferenceOption[],
): CellValue {
  if (value === undefined) {
    return EMPTY_VALUE;
  }
  switch (type.kind) {
    case 'number':
      return typeof value === 'number' ? { kind: 'number', number: value } : EMPTY_VALUE;
    case 'boolean':
      return { kind: 'boolean', value: value === true };
    case 'reference': {
      const title = referenceTitle(value, type.to, references);
      return { kind: 'list', items: title === '' ? [] : [title] };
    }
    case 'array': {
      const to = referenceTypes(type);
      const list = (remoteList(value) ?? []).slice(0, ITEMS_MAX);
      const items = list.map((entry) => (to.length > 0 ? referenceTitle(entry, to, references) : typeof entry === 'object' ? '' : String(entry)));
      return { kind: 'list', items: items.filter((item) => item !== '') };
    }
    case 'richText':
      return { kind: 'text', text: richWords(value) };
    case 'geopoint':
    case 'object':
    case 'image':
    case 'file':
      return { kind: 'list', items: ['•'] };
    case 'string':
    case 'text':
    case 'url':
    case 'email':
    case 'slug':
    case 'date':
    case 'datetime': {
      const text = remoteText(type, value) ?? '';
      return { kind: 'text', text: /<[a-z][^>]*>/i.test(text) ? plainText(text).replace(/\s+/g, ' ').trim() : text };
    }
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/** A list summary's short value for a column, for a row not read yet. */
export function summaryCellValue(type: RemoteType, cell: RemoteCell | undefined): CellValue | undefined {
  if (cell === undefined) {
    return undefined;
  }
  if (typeof cell === 'number') {
    return { kind: 'number', number: cell };
  }
  if (typeof cell === 'boolean') {
    return { kind: 'boolean', value: cell };
  }
  // A summary's text of a list or a reference is a display line, not its items: it is not enough to compare by.
  return remoteKind(type) === 'list' ? undefined : { kind: 'text', text: cell };
}

function referenceTypes(type: RemoteType): readonly string[] {
  if (type.kind === 'reference') {
    return type.to;
  }
  return type.kind === 'array' ? type.of.flatMap((member) => (member.kind === 'reference' ? member.to : [])) : [];
}

function referenceTitle(value: RemoteValue, to: readonly string[], references: (to: readonly string[]) => readonly RemoteReferenceOption[]): string {
  const id = remoteObject(value)?.['_ref'];
  if (typeof id !== 'string') {
    return '';
  }
  return references(to).find((option) => option.id === id)?.title ?? id;
}

// Every `text` in a rich text tree, in order, bounded in nodes and characters.
function richWords(value: RemoteValue): string {
  const words: string[] = [];
  let length = 0;
  const stack: RemoteValue[] = [value];
  for (let visited = 0; visited < RICH_NODES_MAX && stack.length > 0 && length < RICH_CHARS_MAX; visited++) {
    const node = stack.pop();
    const list = remoteList(node);
    const object = remoteObject(node);
    if (list !== undefined) {
      stack.push(...[...list].reverse());
    } else if (object !== undefined) {
      const text = object['text'];
      if (typeof text === 'string') {
        words.push(text);
        length += text.length;
      }
      const children = object['children'] ?? object['root'];
      if (children !== undefined) {
        stack.push(children);
      }
    }
  }
  assert(length >= 0, 'richWords: a length is never negative');
  return words.join(' ');
}
