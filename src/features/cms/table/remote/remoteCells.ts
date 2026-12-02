// A connected CMS's cells (Sanity, Payload) and the project's Astro content
// entries: how each field type is edited in the table, its text for copying,
// and pasted text read as a value. Text becomes a value only where it does so
// without guessing: a reference by its title, a list split at commas or a
// picture by its name could each mean more than one thing, so those are only
// edited in the field's own editor. Every value read from text passes the
// field's own rules (remoteValidation.ts) before it may be written, and an
// Astro entry's required field may not be emptied, as in the item editor.
import { assert } from '../../../../../shared/core/assert';
import { BOUNDARY_LIMITS } from '../../../../../shared/core/boundary';
import { err, ok } from '../../../../../shared/core/result';
import {
  isLocked,
  REMOTE_SCHEMA_LIMITS,
  remoteObject,
  type RemoteSchemaField,
  type RemoteType,
  type RemoteValue,
} from '../../../../../shared/properties/cmsRemoteSchema';
import type { Translator } from '../../../../../shared/properties/i18n/messageRef';
import { containsHTML } from '../../../../ui/htmlFieldModel';
import { problemsOf, requiredMessage, saveRefused } from '../../remoteValidation';
import { parseBoolean } from '../local/localCells';
import type { CellEdit, CellState, ParsedCell } from '../tableTypes';

export function remoteCell(field: RemoteSchemaField, value: RemoteValue | undefined): CellState {
  const html = typeof value === 'string' && containsHTML(value);
  if (isLocked(field, value)) {
    return { edit: 'locked', text: remoteText(field.type, value), pasteable: false, loading: false };
  }
  return { edit: remoteEdit(field.type, { html }), text: remoteText(field.type, value), pasteable: remotePasteable(field.type, { html }), loading: false };
}

function remoteEdit(type: RemoteType, look: { readonly html: boolean }): CellEdit {
  switch (type.kind) {
    case 'string':
      // A choice drops its list from the cell; a picture is picked from the project and rich text keeps its toolbar.
      if (type.asset !== undefined || look.html) {
        return 'sheet';
      }
      return type.options.length > 0 ? 'choice' : 'text';
    case 'text':
      // Long text grows a box over the cell; Markdown and rich text keep their own editor with its toolbar.
      return type.format === 'markdown' || look.html ? 'sheet' : 'longtext';
    case 'url':
    case 'email':
    case 'slug':
      return 'text';
    case 'number':
      return 'number';
    case 'boolean':
      return 'toggle';
    case 'date':
    case 'datetime':
    case 'geopoint':
    case 'object':
    case 'image':
    case 'file':
    case 'reference':
    case 'array':
    case 'richText':
      return 'sheet';
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

function remotePasteable(type: RemoteType, look: { readonly html: boolean }): boolean {
  switch (type.kind) {
    case 'string':
      return type.asset === undefined && !look.html;
    case 'text':
      return !look.html;
    case 'url':
    case 'email':
    case 'slug':
    case 'number':
    case 'boolean':
    case 'date':
    case 'datetime':
      return true;
    case 'geopoint':
    case 'object':
    case 'image':
    case 'file':
    case 'reference':
    case 'array':
    case 'richText':
      return false;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/** A value as text a spreadsheet reads back the same; undefined where no one line says it whole. */
export function remoteText(type: RemoteType, value: RemoteValue | undefined): string | undefined {
  if (value === undefined) {
    return '';
  }
  if (type.kind === 'slug') {
    const current = remoteObject(value)?.['current'];
    return typeof current === 'string' ? current : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  if (typeof value === 'number') {
    return String(value);
  }
  return typeof value === 'string' ? value : undefined;
}

/** What the cell shows: a choice by its title, anything else as its text. */
export function remoteShownText(type: RemoteType, value: RemoteValue | undefined): string | undefined {
  const text = remoteText(type, value);
  if (type.kind === 'string' && text !== undefined) {
    return type.options.find((option) => option.value === text)?.title ?? text;
  }
  return text;
}

export interface RemoteParseRules {
  /** An Astro entry: a required field may not be emptied. */
  readonly enforced: boolean;
  readonly translate: Translator;
}

/** Text read as this field's value, then held to the field's own rules. */
export function parseRemote(field: RemoteSchemaField, text: string, rules: RemoteParseRules): ParsedCell {
  if (text.length > BOUNDARY_LIMITS.textLengthMax) {
    return err(rules.translate('cms.table.reasonTooLong'));
  }
  const read = readRemote(field.type, text, rules.translate);
  if (!read.ok) {
    return read;
  }
  return checkRemote(field, read.value, rules);
}

/** A value made anywhere (a paste, a bulk set's editor) held to the field's rules before it is written. */
export function checkRemote(field: RemoteSchemaField, value: unknown, rules: RemoteParseRules): ParsedCell {
  const typed = remoteValueOf(value);
  if (rules.enforced && saveRefused(field, typed)) {
    return err(requiredMessage(field, rules.translate));
  }
  const blocking = problemsOf(field, typed, rules.translate).find((problem) => problem.level === 'error' && problem.rule !== 'required');
  if (blocking !== undefined) {
    return err(blocking.message);
  }
  return ok(typed);
}

function readRemote(type: RemoteType, text: string, translate: Translator): ParsedCell {
  const trimmed = text.trim();
  if (trimmed === '' && type.kind !== 'boolean') {
    // Emptying a field unsets it, as clearing its editor does.
    return ok(undefined);
  }
  switch (type.kind) {
    case 'string': {
      if (type.options.length === 0) {
        return ok(text);
      }
      const lower = trimmed.toLocaleLowerCase();
      const option = type.options.find((entry) => entry.value === trimmed) ?? type.options.find((entry) => entry.title.toLocaleLowerCase() === lower);
      return option === undefined ? err(translate('cms.table.reasonChoice')) : ok(option.value);
    }
    case 'text':
      return ok(text);
    case 'url':
    case 'email':
      return ok(trimmed);
    case 'slug':
      return ok({ _type: 'slug', current: trimmed });
    case 'number': {
      const value = Number(trimmed);
      return /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(trimmed) && Number.isFinite(value) ? ok(value) : err(translate('cms.table.reasonNumber'));
    }
    case 'boolean':
      return parseBoolean(trimmed, translate);
    case 'date':
      return validDay(trimmed) ? ok(trimmed) : err(translate('cms.table.reasonDate'));
    case 'datetime': {
      const time = Date.parse(trimmed);
      return validDay(trimmed.slice(0, 10)) && Number.isFinite(time) ? ok(new Date(time).toISOString()) : err(translate('cms.table.reasonDateTime'));
    }
    case 'geopoint':
    case 'object':
    case 'image':
    case 'file':
    case 'reference':
    case 'array':
    case 'richText':
      return err(translate('cms.table.notPasteable'));
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

// A calendar day that exists: 2026-02-30 is refused, as the date picker would never write it.
function validDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return false;
  }
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

// A value from a parser or a field's editor, which already speak the CMS's value shape.
export function remoteValueOf(value: unknown): RemoteValue | undefined {
  if (value === undefined) {
    return undefined;
  }
  assert(isRemoteValue(value, 0), 'remoteValueOf: editors and parsers make CMS values');
  return value;
}

function isRemoteValue(value: unknown, depth: number): value is RemoteValue {
  assert(depth <= REMOTE_SCHEMA_LIMITS.valueDepthMax, 'isRemoteValue: values are bounded in depth');
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every((entry: unknown) => isRemoteValue(entry, depth + 1));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).every((entry: unknown) => isRemoteValue(entry, depth + 1));
  }
  return false;
}

/** Two items may not share it: a slug, or a field whose schema says unique. */
export function remoteUnique(field: RemoteSchemaField): boolean {
  return field.type.kind === 'slug' || field.rules.some((rule) => rule.kind === 'unique' && rule.level === 'error');
}

const WIDTHS: Readonly<Record<RemoteType['kind'], number>> = {
  string: 200,
  text: 260,
  url: 220,
  email: 200,
  number: 110,
  boolean: 96,
  date: 140,
  datetime: 180,
  slug: 180,
  geopoint: 170,
  object: 200,
  image: 160,
  file: 180,
  reference: 200,
  array: 220,
  richText: 280,
};

export function remoteWidth(type: RemoteType): number {
  return WIDTHS[type.kind];
}
