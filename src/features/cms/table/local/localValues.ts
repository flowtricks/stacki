// A project data collection's values as the view compares them (view/viewValues.ts): text as text, rich text as
// its words, numbers as numbers (a cleared number field holds '' and is empty), switches, dates as calendar text,
// a list of words or of named groups as its items. Code and groups of fields have no order and only answer "empty".
import { assert } from '../../../../../shared/core/assert';
import { toRecord } from '../../../../../shared/core/record';
import { isExpr, type FieldType } from '../../cmsSchema';
import { plainText } from '../CellParts';
import { EMPTY_VALUE, type CellValue, type ValueKind } from '../view/viewValues';

/** Items of a list a cell's value reads, at most: a longer list compares by its first ones. */
const LIST_ITEMS_MAX = 200;

export function localKind(type: FieldType): ValueKind {
  switch (type) {
    case 'text':
    case 'empty':
    case 'email':
    case 'link':
    case 'phone':
    case 'longtext':
    case 'color':
    case 'image':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'date':
      return 'date';
    case 'list':
      return 'list';
    case 'code':
    case 'object':
    case 'objects':
      return 'other';
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

export function localCellValue(value: unknown): CellValue {
  if (value === undefined || value === null || value === '') {
    return EMPTY_VALUE;
  }
  if (isExpr(value)) {
    // A value the file computes is code: it has no value to compare until the site runs.
    return EMPTY_VALUE;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? { kind: 'number', number: value } : EMPTY_VALUE;
  }
  if (typeof value === 'boolean') {
    return { kind: 'boolean', value };
  }
  if (typeof value === 'string') {
    return { kind: 'text', text: /<[a-z][^>]*>/i.test(value) ? plainText(value).replace(/\s+/g, ' ').trim() : value };
  }
  if (Array.isArray(value)) {
    const items = value
      .slice(0, LIST_ITEMS_MAX)
      .map(itemText)
      .filter((item) => item !== '');
    assert(items.length <= LIST_ITEMS_MAX, 'localCellValue: list items are bounded');
    return { kind: 'list', items };
  }
  // A group of fields: present, but with nothing to sort or match by.
  return { kind: 'list', items: [itemText(value)].filter((item) => item !== '') };
}

// One list entry as words: a plain value as itself, a group by its name-like field.
function itemText(entry: unknown): string {
  if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') {
    return String(entry);
  }
  const record = toRecord(entry);
  if (record === undefined) {
    return '';
  }
  for (const key of ['name', 'title', 'label', 'heading', 'question', 'id']) {
    const named = record[key];
    if (typeof named === 'string' && named !== '') {
      return named;
    }
  }
  return '';
}
