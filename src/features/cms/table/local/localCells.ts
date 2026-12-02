// A project data collection's cells (JSON, YAML, a source file's constants),
// as the table needs them: how each value is edited, its text for copying,
// and pasted text read back as a value. A cell's type is the item editor's own
// choice for that value (bestType), so a cell edits exactly as the item
// editor's field would. Text becomes a value only where it does so without
// guessing; anything else (a picture, a list, a group, code) is edited in the
// field's own editor and never pasted over.
import { BOUNDARY_LIMITS } from '../../../../../shared/core/boundary';
import { err, ok } from '../../../../../shared/core/result';
import { toRecord } from '../../../../../shared/core/record';
import type { Translator } from '../../../../../shared/properties/i18n/messageRef';
import { containsHTML } from '../../../../ui/htmlFieldModel';
import { calendarValue } from '../../../../ui/dateFieldModel';
import { CSS_COLOR, isExpr, type FieldType } from '../../cmsSchema';
import { bestType } from '../../cmsTypes';
import type { CellEdit, CellState, ParsedCell } from '../tableTypes';

/** The column of a collection whose items are plain values (["Halcyon", "Verdant"]): the value itself. */
export const VALUE_COLUMN = '\u0000value';

/** An item's value for a column; a plain-value collection's item is its own value. */
export function localValue(item: unknown, key: string): unknown {
  if (key === VALUE_COLUMN) {
    return item;
  }
  return toRecord(item)?.[key];
}

/** The editor the item editor would draw for this value in a field of this type. */
export function localCellType(fieldType: FieldType, value: unknown): FieldType {
  return value === undefined ? fieldType : bestType(fieldType, value);
}

export function localCell(fieldType: FieldType, value: unknown): CellState {
  const type = localCellType(fieldType, value);
  const html = typeof value === 'string' && containsHTML(value);
  return { edit: editOf(type, { html }), text: textOf(value), pasteable: pasteable(type, { html }), loading: false };
}

function editOf(type: FieldType, look: { readonly html: boolean }): CellEdit {
  switch (type) {
    case 'text':
    case 'empty':
    case 'email':
    case 'link':
    case 'phone':
      return look.html ? 'sheet' : 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'toggle';
    case 'longtext':
      // Rich text keeps its toolbar in the field's own editor; plain long text grows a box over the cell.
      return look.html ? 'sheet' : 'longtext';
    case 'code':
    case 'image':
    case 'date':
    case 'color':
    case 'list':
    case 'object':
    case 'objects':
      return 'sheet';
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

function pasteable(type: FieldType, look: { readonly html: boolean }): boolean {
  switch (type) {
    case 'text':
    case 'empty':
    case 'email':
    case 'link':
    case 'phone':
    case 'longtext':
      // Rich text's markup is not a line of text: pasting over it would drop its formatting.
      return !look.html;
    case 'number':
    case 'boolean':
    case 'date':
    case 'color':
      return true;
    case 'code':
    case 'image':
    case 'list':
    case 'object':
    case 'objects':
      return false;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/** A value as text another spreadsheet reads back the same; undefined where no text says it whole. */
export function textOf(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return '';
  }
  if (isExpr(value)) {
    return undefined;
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'string') {
    return value;
  }
  // A list or a group has no one line of text that reads back as the same value.
  return undefined;
}

const EMAIL = /^(mailto:)?[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMBER = /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
const LINK = /^(https?:\/\/\S+|\/\S*|#\S*|mailto:\S+|tel:\S+)$/;
const TRUE_WORDS = ['true', 'yes', 'y', '1', 'on'];
const FALSE_WORDS = ['false', 'no', 'n', '0', 'off'];

/**
 * Pasted or typed text read as a value of this cell's type, or why it cannot
 * be. Empty text empties a text cell and a number cell, as clearing the item
 * editor's field does; a switch must say yes or no.
 */
export function parseLocal(type: FieldType, text: string, translate: Translator): ParsedCell {
  if (text.length > BOUNDARY_LIMITS.textLengthMax) {
    return err(translate('cms.table.reasonTooLong'));
  }
  const trimmed = text.trim();
  switch (type) {
    case 'text':
    case 'empty':
    case 'phone':
    case 'longtext':
      return ok(text);
    case 'email':
      return trimmed === '' || EMAIL.test(trimmed) ? ok(trimmed) : err(translate('cms.table.reasonEmail'));
    case 'link':
      return trimmed === '' || LINK.test(trimmed) ? ok(trimmed) : err(translate('cms.table.reasonLink'));
    case 'number':
      return parseNumber(trimmed, translate);
    case 'boolean':
      return parseBoolean(trimmed, translate);
    case 'date':
      return trimmed === '' || calendarValue(trimmed) !== undefined ? ok(trimmed) : err(translate('cms.table.reasonDate'));
    case 'color':
      return trimmed === '' || CSS_COLOR.test(trimmed) ? ok(trimmed) : err(translate('cms.table.reasonColor'));
    case 'code':
    case 'image':
    case 'list':
    case 'object':
    case 'objects':
      return err(translate('cms.table.notPasteable'));
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

function parseNumber(trimmed: string, translate: Translator): ParsedCell {
  if (trimmed === '') {
    // The item editor's number field writes an empty string when cleared.
    return ok('');
  }
  if (!NUMBER.test(trimmed)) {
    return err(translate('cms.table.reasonNumber'));
  }
  const value = Number(trimmed);
  return Number.isFinite(value) ? ok(value) : err(translate('cms.table.reasonNumber'));
}

export function parseBoolean(trimmed: string, translate: Translator): ParsedCell {
  const word = trimmed.toLowerCase();
  if (TRUE_WORDS.includes(word) || word === translate('cmsRemote.common.yes').toLowerCase()) {
    return ok(true);
  }
  if (FALSE_WORDS.includes(word) || word === translate('cmsRemote.common.no').toLowerCase()) {
    return ok(false);
  }
  return err(translate('cms.table.reasonYesNo'));
}
