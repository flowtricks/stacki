// A list or group field of a CMS entry as code (owner request, 2026-12-04): the field's value alone, in the entry's
// own format (YAML for a Markdown, MDX or YAML entry's frontmatter, JSON for a JSON entry), so a person can copy,
// paste and edit arrays and objects as text. Text is read back only when it parses, fits the field's schema (every
// key one the schema names, every value of the kind it declares, every choice one it lists) and breaks no rule that
// blocks publishing; anything else is refused with why, and nothing is written. Pure: the view (StructuredCodeView.tsx)
// keeps the draft and says what is refused.
import * as YAML from 'yaml';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import {
  parseRemoteValue,
  remoteList,
  remoteObject,
  REMOTE_SCHEMA_LIMITS,
  type RemoteSchemaField,
  type RemoteType,
  type RemoteValue,
} from '../../../shared/properties/cmsRemoteSchema';
import type { Translator } from '../../lib/i18n/localeContext';
import { problemsOf } from './remoteValidation';

export type StructuredFormat = 'yaml' | 'json';

/** Why code is not written: it does not parse, it does not fit the schema (at `path`), or a rule refuses it. */
export type StructuredRefusal =
  { readonly kind: 'syntax' } | { readonly kind: 'shape'; readonly path: string } | { readonly kind: 'rule'; readonly message: string };

/** The most text the view reads back; a field's value is far smaller than this. */
const CODE_CHARS_MAX = REMOTE_SCHEMA_LIMITS.valueCharsMax * 2;
const YAML_OPTIONS = { uniqueKeys: true, version: '1.2', prettyErrors: false } as const;

/** The entry's format, from its file: JSON for a `.json` entry, YAML for every other (frontmatter, `.yaml`). */
export function structuredFormatOf(file: string | undefined): StructuredFormat {
  return file !== undefined && file.toLowerCase().endsWith('.json') ? 'json' : 'yaml';
}

/** A value as the code the view opens on; an empty field opens on an empty list or group. */
export function structuredCodeOf(value: RemoteValue | undefined, type: RemoteType, format: StructuredFormat): string {
  const shown = value ?? (type.kind === 'array' ? [] : {});
  const text = format === 'json' ? `${JSON.stringify(shown, undefined, 2)}\n` : YAML.stringify(shown, { version: '1.2', lineWidth: 0 });
  assert(text.length > 0, 'structuredCodeOf: a value has code');
  return text;
}

/** The code read back as the field's value, or why it is refused. An empty text clears the field. */
export function parseStructuredCode(
  text: string,
  field: RemoteSchemaField,
  format: StructuredFormat,
  translate: Translator,
): Result<RemoteValue | undefined, StructuredRefusal> {
  if (text.trim() === '') {
    return ok(undefined);
  }
  if (text.length > CODE_CHARS_MAX) {
    return err({ kind: 'syntax' });
  }
  let value: RemoteValue | undefined;
  try {
    // Read as unknown and checked at once (parseRemoteValue), never trusted as a value.
    const read: unknown = format === 'json' ? JSON.parse(text) : YAML.parse(text, YAML_OPTIONS);
    value = parseRemoteValue(read);
  } catch {
    return err({ kind: 'syntax' });
  }
  const mismatch = mismatchOf(value, field.type, field.name, 0);
  if (mismatch !== undefined) {
    return err({ kind: 'shape', path: mismatch });
  }
  const blocking = problemsOf(field, value, translate).find((problem) => problem.level === 'error' && problem.rule !== 'required');
  if (blocking !== undefined) {
    return err({ kind: 'rule', message: blocking.message });
  }
  return ok(value);
}

/** Where a value first fails to fit its type, as a path (`hours[1].day`); undefined when it fits. */
export function mismatchOf(value: RemoteValue | undefined, type: RemoteType, path: string, depth: number): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  // A value that exists is no deeper than parseRemoteValue allows, so neither is the walk over it.
  assert(depth <= REMOTE_SCHEMA_LIMITS.valueDepthMax, 'mismatchOf: the walk stays within the value depth bound');
  switch (type.kind) {
    case 'string':
    case 'text':
    case 'url':
    case 'email':
    case 'date':
    case 'datetime':
      if (typeof value !== 'string') {
        return path;
      }
      return type.options.length === 0 || type.options.some((option) => option.value === value) ? undefined : path;
    case 'number':
      return typeof value === 'number' ? undefined : path;
    case 'boolean':
      return typeof value === 'boolean' ? undefined : path;
    case 'slug':
      return typeof value === 'string' || typeof remoteObject(value)?.['current'] === 'string' ? undefined : path;
    case 'reference':
    case 'image':
    case 'file':
      // An Astro entry names a picture by its path and another entry by its id; a CMS stores either as an object.
      return typeof value === 'string' || remoteObject(value) !== undefined ? undefined : path;
    case 'geopoint':
      return remoteObject(value) === undefined ? path : undefined;
    case 'richText':
      return remoteList(value) === undefined ? path : undefined;
    case 'object': {
      const record = remoteObject(value);
      if (record === undefined) {
        return path;
      }
      for (const [key, inner] of Object.entries(record)) {
        const field = type.fields.find((each) => each.name === key);
        if (field === undefined) {
          return `${path}.${key}`;
        }
        const deeper = mismatchOf(inner, field.type, `${path}.${key}`, depth + 1);
        if (deeper !== undefined) {
          return deeper;
        }
      }
      return undefined;
    }
    case 'array': {
      const items = remoteList(value);
      if (items === undefined) {
        return path;
      }
      for (const [index, item] of items.entries()) {
        const at = `${path}[${index}]`;
        if (type.of.length > 0 && type.of.every((kind) => mismatchOf(item, kind, at, depth + 1) !== undefined)) {
          // The closest reason: the first kind's own.
          const first = type.of[0];
          return first === undefined ? at : (mismatchOf(item, first, at, depth + 1) ?? at);
        }
      }
      return undefined;
    }
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}
