// References a content config does not declare, found in the data. A site
// moved from another CMS (a Webflow export, say) often keeps a link to a
// campus as the campus record's id in a plain string field — `campus:
// z.string()`, `campuses: z.array(z.string())` — rather than through Astro's
// `reference()`. Such a field reads as a wall of ids. When every value a
// collection holds in a field is the id of a record in one other collection,
// the field is that collection's reference in all but name, so it is offered
// as a choice of that collection's entries by title, and still writes the id.
//
// A record is named by its entry id, or by an `_id` key it carries (the id the
// old CMS gave it); whichever the values use is the one written back.

import fs from 'node:fs';
import path from 'node:path';

import { assert } from '../../shared/core/assert';
import { toArray, toRecord } from '../../shared/core/record';
import { REMOTE_SCHEMA_LIMITS, type RemoteOption, type RemoteSchemaField, type RemoteType } from '../../shared/properties/cmsRemoteSchema';
import type { Entry } from './contentEntries';

/** One collection's entries, as the inference reads them. */
export interface RecordCollection {
  readonly name: string;
  readonly entries: readonly Entry[];
  /** The project file of a record's picture, which a choice of its records shows. */
  readonly imageOf?: ((entry: Entry) => string | undefined) | undefined;
}

/**
 * The fields of collection `own`, with each undeclared reference given its
 * target's entries as options. A field that already offers options, names an
 * image, or holds values matching no single collection is returned as it was.
 */
export function withInferredReferences(
  fields: readonly RemoteSchemaField[],
  own: RecordCollection,
  collections: readonly RecordCollection[],
): readonly RemoteSchemaField[] {
  const inferred = fields.map((field) => {
    const scalar = plainString(field.type);
    if (scalar === undefined) {
      return field;
    }
    // A field whose value is each entry's own id (a CSV source's page address, a JSON `slug`) names the entry
    // itself: it is its address, not a reference to another entry, and stays text.
    if (namesItself(own.entries, field.name)) {
      return field;
    }
    const values = fieldValues(own.entries, field.name);
    const options = values.length === 0 ? undefined : targetOptions(values, collections);
    if (options === undefined) {
      return field;
    }
    const choice = { kind: 'string' as const, options };
    const type: RemoteType = scalar === 'list' ? { kind: 'array', of: [choice] } : choice;
    return { ...field, type };
  });
  assert(inferred.length === fields.length, 'Inference changes fields, never their number');
  return inferred;
}

// Whether every entry holds its own id in the field (and there is at least one entry to say so).
function namesItself(entries: readonly Entry[], name: string): boolean {
  if (entries.length === 0) {
    return false;
  }
  return entries.every((entry) => toRecord(entry.data)?.[name] === entry.id);
}

// A free-text string, or a list of them: the shapes an undeclared reference takes.
function plainString(type: RemoteType): 'one' | 'list' | undefined {
  const free = (member: RemoteType | undefined) => member?.kind === 'string' && member.options.length === 0 && member.asset === undefined;
  if (free(type)) {
    return 'one';
  }
  if (type.kind === 'array' && type.of.length === 1 && free(type.of[0])) {
    return 'list';
  }
  return undefined;
}

// Every string the collection holds in the field, each once.
function fieldValues(entries: readonly Entry[], name: string): readonly string[] {
  const values = new Set<string>();
  for (const entry of entries) {
    const value = toRecord(entry.data)?.[name];
    const items = toArray(value) ?? [value];
    for (const item of items) {
      if (typeof item === 'string' && item.length > 0) {
        values.add(item);
      }
    }
  }
  return [...values];
}

// The one collection whose records every value names, by entry id or by `_id`, as options.
function targetOptions(values: readonly string[], collections: readonly RecordCollection[]): readonly RemoteOption[] | undefined {
  for (const collection of collections) {
    if (collection.entries.length > REMOTE_SCHEMA_LIMITS.optionsMax) {
      continue;
    }
    for (const key of KEYS) {
      const named = new Set(collection.entries.map(key).filter(isString));
      if (values.every((value) => named.has(value))) {
        return collection.entries.flatMap((entry) => {
          const value = key(entry);
          const imageFile = collection.imageOf?.(entry);
          return value === undefined ? [] : [{ title: entry.title, value, ...(imageFile === undefined ? {} : { imageFile }) }];
        });
      }
    }
  }
  return undefined;
}

const KEYS: readonly ((entry: Entry) => string | undefined)[] = [
  (entry) => entry.id,
  (entry) => {
    const id = toRecord(entry.data)?.['_id'];
    return typeof id === 'string' && id.length > 0 ? id : undefined;
  },
];

/**
 * An image path as Astro resolves it, relative to the project: beside the
 * entry's file (`./`, `../`, or a bare name), or from the root (`/`). Astro
 * imports the path through Vite, which looks for a root path in public/ first
 * and then from the project root, so `/src/assets/a.png` names a file too.
 * A link elsewhere, or a path that climbs out of the project, has no file here.
 */
export function projectImage(projectPath: string, entryFile: string, value: string): string | undefined {
  const target = value.trim().split(/[?#]/)[0] ?? '';
  if (target.length === 0 || /^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('@')) {
    return undefined;
  }
  if (target.startsWith('/')) {
    const published = inProject(path.posix.join('public', target));
    const rooted = inProject(target.slice(1));
    // A file in neither place keeps the public/ reading, as Vite tries it first.
    if (published !== undefined && isFile(projectPath, published)) {
      return published;
    }
    return rooted !== undefined && isFile(projectPath, rooted) ? rooted : published;
  }
  return inProject(path.posix.join(path.posix.dirname(entryFile), target));
}

/** An entry's picture: the project file its image field names, if it names one. */
export function entryImage(projectPath: string, entry: Entry, imageField: string | undefined): string | undefined {
  const picture = imageField === undefined ? undefined : toRecord(entry.data)?.[imageField];
  return typeof picture === 'string' ? projectImage(projectPath, entry.file, picture) : undefined;
}

// The path, normalized, while it stays inside the project.
function inProject(joined: string): string | undefined {
  const file = path.posix.normalize(joined);
  if (file.startsWith('..') || path.posix.isAbsolute(file)) {
    return undefined;
  }
  assert(!file.split('/').includes('..'), 'A project image stays inside the project');
  assert(file.length > 0, 'A project image names a file');
  return file;
}

function isFile(projectPath: string, file: string): boolean {
  assert(path.isAbsolute(projectPath), 'A project path is absolute');
  return fs.statSync(path.join(projectPath, file), { throwIfNoEntry: false })?.isFile() === true;
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}
