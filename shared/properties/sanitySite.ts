// What a site's own files say about its Sanity setup, read without a login,
// without a key and without running any of its code (electron/content/sanitySite.ts).
//
// A site that already uses Sanity names its document types in its Studio's
// schema files (`defineType({ name, type: 'document', fields })`), and often its
// project id and dataset in .env or its config. Those are enough to show the
// CMS panel's collections and their fields the moment the project opens. The
// documents themselves live in Sanity's dataset and need a connection
// (Settings → CMS connections), which always wins: with one saved, the panel
// shows the connection and this detection is not shown.
//
// Nothing here caps the person's schema (AGENTS.md rule 11): any number of
// types, fields and unread files crosses the boundary. What the static reader
// could not settle is reported, never dropped in silence.

import { record, text, pathText } from '../core/boundary';
import type { RemoteOption, RemoteScalarKind, RemoteType } from './cmsRemoteSchema';

export type SanitySite =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'detected';
      /** The project id the site's .env or config names, if one does. */
      readonly projectId: string | undefined;
      /** The dataset the site's .env or config names, if one does. */
      readonly dataset: string | undefined;
      /** The folder holding `sanity.config.*`, relative to the site (`''` at its root); undefined when it has none. */
      readonly studioFolder: string | undefined;
      /** The document types (the panel's collections), by name, then in the Studio's structure order. */
      readonly types: readonly SanitySiteType[];
      /** Schema files the static reader could not read fully. */
      readonly unread: readonly SanitySiteUnread[];
    };

export interface SanitySiteType {
  readonly name: string;
  /** The schema's own `title`, or `''` when it gives none. */
  readonly title: string;
  /** The `@sanity/icons` symbol its schema names (`user`), when it names one. */
  readonly icon: string | undefined;
  readonly fields: readonly SanitySiteField[];
  readonly fieldsInCode: SanityFieldsInCode;
}

/**
 * Fields the schema builds in code, which a static read cannot name: `fields:
 * sharedFields` (all of them), or entries such as `...seoFields` beside literal ones (some).
 */
export type SanityFieldsInCode = { readonly kind: 'none' } | { readonly kind: 'some'; readonly count: number } | { readonly kind: 'all' };

export interface SanitySiteField {
  readonly name: string;
  readonly title: string;
  readonly required: boolean;
  /**
   * Its kind, for the icon and name beside it; undefined when only running the code would say (a type made by a
   * function). Only the shape crosses: an object's or image's own fields are read once content is opened.
   */
  readonly type: RemoteType | undefined;
}

export type SanitySiteUnread =
  /** `defineType(…)` calls whose name is not a plain string (`name: prefix + 'Page'`). */
  | { readonly problem: 'type-without-name'; readonly file: string; readonly count: number }
  /** A file that declares a document type without `defineType` (Sanity v2's plain objects). */
  | { readonly problem: 'no-define-type'; readonly file: string };

// A Sanity type or field name: letters, digits, `_`, `-` and `.`; Sanity's own
// are short, and the bound is the boundary's string limit, not a count.
const NAME = /^[A-Za-z_][\w.-]*$/;
const PROJECT_ID = /^[a-z0-9]{1,64}$/;
const DATASET = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const ICON = /^[a-z][a-z0-9-]*$/;
const SCALARS: readonly RemoteScalarKind[] = ['string', 'text', 'url', 'email', 'number', 'boolean', 'date', 'datetime', 'slug'];

export function parseSanitySite(input: unknown): SanitySite {
  const value = record(input);
  const kind = value['kind'];
  if (kind === 'none') {
    return { kind: 'none' };
  }
  if (kind !== 'detected') {
    throw new Error('Sanity site: unknown kind.');
  }
  return {
    kind: 'detected',
    projectId: optionalMatch(value['projectId'], PROJECT_ID, 'project id'),
    dataset: optionalMatch(value['dataset'], DATASET, 'dataset'),
    studioFolder: value['studioFolder'] === undefined ? undefined : pathText(value['studioFolder']),
    types: anyLength(value['types']).map(parseSanitySiteType),
    unread: anyLength(value['unread']).map(parseSanitySiteUnread),
  };
}

export function parseSanitySiteType(input: unknown): SanitySiteType {
  const value = record(input);
  const icon = value['icon'];
  return {
    name: parseName(value['name']),
    title: text(value['title']),
    icon: icon === undefined ? undefined : optionalMatch(icon, ICON, 'icon'),
    fields: anyLength(value['fields']).map(parseSanitySiteField),
    fieldsInCode: parseFieldsInCode(value['fieldsInCode']),
  };
}

function parseSanitySiteField(input: unknown): SanitySiteField {
  const value = record(input);
  const required = value['required'];
  if (typeof required !== 'boolean') {
    throw new Error('Sanity site: expected whether the field is required.');
  }
  const type = value['type'];
  return {
    name: parseName(value['name']),
    title: text(value['title']),
    required,
    type: type === undefined ? undefined : parseShapeType(type),
  };
}

function parseFieldsInCode(input: unknown): SanityFieldsInCode {
  const value = record(input);
  switch (value['kind']) {
    case 'none':
      return { kind: 'none' };
    case 'all':
      return { kind: 'all' };
    case 'some': {
      const count = value['count'];
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
        throw new Error('Sanity site: expected a count of fields in code.');
      }
      return { kind: 'some', count };
    }
    default:
      throw new Error('Sanity site: unknown fields-in-code kind.');
  }
}

function parseSanitySiteUnread(input: unknown): SanitySiteUnread {
  const value = record(input);
  const file = pathText(value['file']);
  switch (value['problem']) {
    case 'type-without-name': {
      const count = value['count'];
      if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
        throw new Error('Sanity site: expected a count of unnamed types.');
      }
      return { problem: 'type-without-name', file, count };
    }
    case 'no-define-type':
      return { problem: 'no-define-type', file };
    default:
      throw new Error('Sanity site: unknown unread problem.');
  }
}

// A field's kind, as the main process reduced it to its shape (sanitySite.ts):
// nested fields are empty and a list's members are one level deep (a list of
// lists has empty members), so the parse never recurses.
function parseShapeType(input: unknown): RemoteType {
  const value = record(input);
  if (value['kind'] === 'array') {
    return { kind: 'array', of: anyLength(value['of']).map(parseMemberType) };
  }
  return parseMemberType(input);
}

function parseMemberType(input: unknown): RemoteType {
  const value = record(input);
  const kind = value['kind'];
  const scalar = SCALARS.find((candidate) => candidate === kind);
  if (scalar !== undefined) {
    return { kind: scalar, options: anyLength(value['options']).map(parseOption) };
  }
  switch (kind) {
    case 'geopoint':
    case 'file':
    case 'richText':
      return { kind };
    case 'object':
      return { kind, name: parseName(value['name']), fields: [] };
    case 'image':
      return { kind, fields: [] };
    case 'reference':
      return { kind, to: anyLength(value['to']).map(parseName) };
    case 'array':
      // A member list's own members are not shown: only that it is a list.
      return { kind, of: [] };
    default:
      throw new Error('Sanity site: unknown field type.');
  }
}

function parseOption(input: unknown): RemoteOption {
  const value = record(input);
  return { title: text(value['title']), value: text(value['value']) };
}

function parseName(input: unknown): string {
  const name = text(input);
  if (!NAME.test(name)) {
    throw new Error('Sanity site: invalid type or field name.');
  }
  return name;
}

function optionalMatch(input: unknown, pattern: RegExp, what: string): string | undefined {
  if (input === undefined) {
    return undefined;
  }
  const value = text(input);
  if (!pattern.test(value)) {
    throw new Error(`Sanity site: invalid ${what}.`);
  }
  return value;
}

// A list of the person's own schema: any length crosses (AGENTS.md rule 11); each item is still parsed.
function anyLength(input: unknown): readonly unknown[] {
  if (!Array.isArray(input)) {
    throw new Error('Sanity site: expected a list.');
  }
  return input;
}
