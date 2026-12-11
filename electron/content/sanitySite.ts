// What a site that already uses Sanity says about it in its own files, so the CMS
// panel can show its collections the moment it opens, with no login and no key
// (shared/properties/sanitySite.ts). Read without running any of the site's
// code, as the connected panel reads its schema (sanitySchema.ts):
//
// - that it uses Sanity: `sanity`, `@sanity/astro` or `@sanity/client` in
//   package.json, or a `sanity.config.*` at the root or one folder down;
// - its Studio's folder: where that config is;
// - its document types and their fields: every `defineType({ type: 'document' })`
//   under the Studio's folder (the whole site when it has no Studio);
// - its project id and dataset: from .env (`PUBLIC_SANITY_PROJECT_ID`,
//   `SANITY_STUDIO_DATASET`, …), else a string literal in its config.
//
// Collections are listed as the connected panel lists them: by name, then in
// the order the Studio's own desk structure gives, when it has one.
//
// Nothing here goes to the network. What the static read could not settle is
// reported (a type named by code, fields built by code, a v2 plain-object
// schema), never dropped, and no fixed count caps the schema (AGENTS.md rule 11).

import { PLATFORM_LIMITS } from '../../shared/core/limits';
import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { toRecord } from '../../shared/core/record';
import type { RemoteType } from '../../shared/properties/cmsRemoteSchema';
import type { SanityFieldsInCode, SanitySite, SanitySiteField, SanitySiteType, SanitySiteUnread } from '../../shared/properties/sanitySite';
import { readProjectEnv } from './projectEnv';
import { siteConfigDataset, siteConfigProjectIds } from './sanityProjectSource';
import { definedTypes, iconSymbol, sanityConstantLists, sanityTypeOutline, type SanitySchemaField } from './sanitySchema';
import { ownString } from './sanitySource';
import { inStructureOrder, projectSourceFiles, sanityStructureOrder } from './sanityStructure';

/** The packages that say a site uses Sanity. */
const SANITY_PACKAGES = ['sanity', '@sanity/astro', '@sanity/client'] as const;
const STUDIO_CONFIGS = ['sanity.config.ts', 'sanity.config.js', 'sanity.config.mjs', 'sanity.config.tsx', 'sanity.config.jsx', 'sanity.config.mts'] as const;
// Folders a Studio never lives in; a dot folder is skipped too.
const NOT_STUDIO = new Set(['node_modules', 'dist', 'public', 'src']);
// A package.json larger than this is not a site's own (the platform's: a manifest is kilobytes).
// A plain-object document type, as Sanity v2 wrote them: `type: 'document'` with no `defineType`.
const DOCUMENT_TYPE = /(?<![\w$])type\s*:\s*["']document["']/;
const DEFINE_TYPE = 'defineType(';

/** What the site at `projectRoot` says about its Sanity setup; `none` when it shows no sign of Sanity. */
export function readSanitySite(projectRoot: string): SanitySite {
  assert(path.isAbsolute(projectRoot), 'The project root is an absolute path');
  const studioFolder = findStudioFolder(projectRoot);
  if (studioFolder === undefined && !dependsOnSanity(projectRoot)) {
    return { kind: 'none' };
  }
  const schemaRoot = studioFolder === undefined ? projectRoot : path.join(projectRoot, studioFolder);
  const schema = readSchema(projectRoot, schemaRoot);
  const env = sanityEnv(projectRoot, studioFolder);
  return {
    kind: 'detected',
    projectId: env.projectId ?? siteConfigProjectIds(projectRoot)[0],
    dataset: env.dataset ?? siteConfigDataset(projectRoot),
    studioFolder,
    types: schema.types,
    unread: schema.unread,
  };
}

// The folder holding a Studio config: the site's root, else one of its own folders one level down.
function findStudioFolder(projectRoot: string): string | undefined {
  if (hasStudioConfig(projectRoot)) {
    return '';
  }
  let children: fs.Dirent[];
  try {
    children = fs.readdirSync(projectRoot, { withFileTypes: true });
  } catch {
    return undefined;
  }
  const folders = children.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !NOT_STUDIO.has(entry.name));
  return folders.map((entry) => entry.name).find((name) => hasStudioConfig(path.join(projectRoot, name)));
}

function hasStudioConfig(folder: string): boolean {
  return STUDIO_CONFIGS.some((name) => fs.existsSync(path.join(folder, name)));
}

function dependsOnSanity(projectRoot: string): boolean {
  let manifest: unknown;
  try {
    const file = path.join(projectRoot, 'package.json');
    if (fs.statSync(file).size > PLATFORM_LIMITS.stringUnitsMax) {
      return false;
    }
    manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
  const record = toRecord(manifest);
  const dependencies = toRecord(record?.['dependencies']);
  const development = toRecord(record?.['devDependencies']);
  return SANITY_PACKAGES.some((name) => typeof dependencies?.[name] === 'string' || typeof development?.[name] === 'string');
}

// The project id and dataset the site's env files set: the site's own, then its Studio's (which wins, being nearer the schema).
function sanityEnv(projectRoot: string, studioFolder: string | undefined): { readonly projectId: string | undefined; readonly dataset: string | undefined } {
  const values = new Map(readProjectEnv(projectRoot));
  if (studioFolder !== undefined && studioFolder !== '') {
    for (const [key, value] of readProjectEnv(path.join(projectRoot, studioFolder))) {
      values.set(key, value);
    }
  }
  const pick = (suffix: string, valid: RegExp) =>
    [...values].find(([key, value]) => /^(PUBLIC_|SANITY_STUDIO_|NEXT_PUBLIC_)?SANITY_/.test(key) && key.endsWith(suffix) && valid.test(value))?.[1];
  return { projectId: pick('PROJECT_ID', /^[a-z0-9]{1,64}$/), dataset: pick('DATASET', /^[a-z0-9][a-z0-9_-]{0,63}$/) };
}

interface SchemaRead {
  readonly types: readonly SanitySiteType[];
  readonly unread: readonly SanitySiteUnread[];
}

// Every named type under `schemaRoot` (an object type resolves a field's kind), the
// document types among them, and the files that hold types the read could not name.
function readSchema(projectRoot: string, schemaRoot: string): SchemaRead {
  const named = new Map<string, string>();
  const icons = new Map<string, string>();
  const documents: string[] = [];
  const unread: SanitySiteUnread[] = [];
  const files = projectSourceFiles(schemaRoot, (text) => text.includes(DEFINE_TYPE) || DOCUMENT_TYPE.test(text));
  for (const file of files) {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const relative = path.relative(projectRoot, file).split(path.sep).join('/');
    const defined = definedTypes(text);
    const calls = callCount(text);
    if (calls === 0) {
      unread.push({ problem: 'no-define-type', file: relative });
    } else if (defined.length < calls) {
      unread.push({ problem: 'type-without-name', file: relative, count: calls - defined.length });
    }
    for (const [name, body] of defined) {
      if (named.has(name)) {
        continue;
      }
      named.set(name, body);
      const icon = iconSymbol(text, body);
      if (icon !== undefined) {
        icons.set(name, icon);
      }
      if (ownString(body, 'type') === 'document') {
        documents.push(name);
      }
    }
  }
  const lists = sanityConstantLists(schemaRoot);
  // In the order the connected panel lists them: by name, then as the Studio's own structure orders them.
  const sorted = [...documents].sort((left, right) => left.localeCompare(right));
  const ordered = inStructureOrder(sorted, sanityStructureOrder(schemaRoot, sorted));
  const types = ordered.map((name) => siteType(named, lists, { name, icon: icons.get(name) }));
  assert(types.length === documents.length, 'Every document type is listed');
  return { types, unread };
}

// How many `defineType(` calls the text makes, comments and strings included:
// a mention the read could not name is still a type the person may expect.
function callCount(text: string): number {
  let count = 0;
  for (let at = text.indexOf(DEFINE_TYPE); at !== -1; at = text.indexOf(DEFINE_TYPE, at + DEFINE_TYPE.length)) {
    count += 1;
  }
  return count;
}

function siteType(
  named: ReadonlyMap<string, string>,
  lists: ReadonlyMap<string, readonly string[]>,
  type: { readonly name: string; readonly icon: string | undefined },
): SanitySiteType {
  const body = named.get(type.name);
  const outline = sanityTypeOutline(named, type.name, lists);
  assert(body !== undefined, 'A listed document type has a body');
  assert(outline !== undefined, 'A listed document type has an outline');
  return {
    name: type.name,
    title: ownString(body, 'title') ?? '',
    icon: type.icon,
    fields: outline.fields.map(siteField),
    fieldsInCode: fieldsInCode(outline),
  };
}

function fieldsInCode(outline: { readonly unnamed: number; readonly fieldsInCode: boolean }): SanityFieldsInCode {
  if (outline.fieldsInCode) {
    return { kind: 'all' };
  }
  return outline.unnamed > 0 ? { kind: 'some', count: outline.unnamed } : { kind: 'none' };
}

function siteField(field: SanitySchemaField): SanitySiteField {
  return { name: field.name, title: field.title, required: field.required, type: field.type === undefined ? undefined : shapeOf(field.type) };
}

/**
 * A field's kind without what is inside it: an object's or image's own fields
 * are left out, and a list's members are kept one level deep. The panel shows
 * only a field's kind before content is opened, and the parser on the other
 * side (parseSanitySite) then never recurses.
 */
export function shapeOf(type: RemoteType): RemoteType {
  if (type.kind === 'array') {
    return { kind: 'array', of: type.of.map(memberShape) };
  }
  return memberShape(type);
}

function memberShape(type: RemoteType): RemoteType {
  switch (type.kind) {
    case 'object':
      return { kind: 'object', name: type.name, fields: [] };
    case 'image':
      return { kind: 'image', fields: [] };
    case 'array':
      return { kind: 'array', of: [] };
    case 'string':
    case 'text':
    case 'url':
    case 'email':
    case 'number':
    case 'boolean':
    case 'date':
    case 'datetime':
    case 'slug':
      return { kind: type.kind, options: type.options.map((option) => ({ title: option.title, value: option.value })) };
    case 'geopoint':
    case 'file':
    case 'richText':
    case 'reference':
      return type;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}
