// One entry of a content collection, read in a file's frontmatter for a prop
// typed `CollectionEntry<"clinics">`:
//
//   import { getEntry } from 'astro:content';
//   const clinicsEastAustin = await getEntry('clinics', 'east-austin'); // stacki:query
//
// and the prop then names it: `<SectionHours clinic={clinicsEastAustin} />`.
// The line carries the query mark the collection queries carry
// (frontmatterAdditions.ts), so it is Stacki's own: choosing another entry
// writes another line, and the one no tag names any more is taken back by the
// same clean-up that takes back an unused collection query (appShortcuts.ts).
//
// Pure: the hosts write the model this returns through their own frontmatter
// edit paths, held for the field's edit so the two are one undo step.

import { assert } from '../../shared/core/assert';
import { COLLECTION_NAME_RE } from '../../shared/properties/propModel';
import { namesInScope, QUERY_MARK } from './dataScope';
import { parseDeclarations } from './dataSource';
import type { FrontmatterAddition, FrontmatterPart } from './frontmatterAdditions';

/** One entry a file reads: the collection and the entry's id. */
export interface EntryRead {
  readonly collection: string;
  readonly id: string;
}

// `await getEntry('clinics', 'east-austin')`, either quote, nothing else in the value.
const ENTRY_CALL = /^(?:await\s+)?getEntry\s*\(\s*(['"])([A-Za-z0-9_$-]+)\1\s*,\s*(['"])((?:(?!\3)[^\\\n])+)\3\s*\)\s*;?$/;
// An entry's id as a written string holds no quote and no line break; past this it is not an id anyone types.
const ENTRY_ID_CHARS_MAX = 512;
// Numbered names tried for an entry whose name the file already uses (`clinicsEastAustin2`, and on).
const NAME_SUFFIX_MAX = 100;

/** The entry a frontmatter value reads, when it is exactly one `getEntry('collection', 'id')` call. */
export function entryReadOf(value: string): EntryRead | undefined {
  const match = ENTRY_CALL.exec(value.trim());
  if (match === null) {
    return undefined;
  }
  const collection = match[2];
  const id = match[4];
  if (collection === undefined || id === undefined) {
    return undefined;
  }
  assert(COLLECTION_NAME_RE.test(collection), 'entryReadOf: the collection is a name');
  return { collection, id };
}

/** Every entry the frontmatter reads by name: the identifier → the entry it holds. */
export function entriesInScope(frontmatter: string | undefined): ReadonlyMap<string, EntryRead> {
  const out = new Map<string, EntryRead>();
  for (const [name, value] of parseDeclarations(frontmatter ?? '')) {
    const read = entryReadOf(value);
    if (read !== undefined) {
      out.set(name, read);
    }
  }
  return out;
}

/** The entry a prop's expression names, when it names one the frontmatter reads (`clinic={clinicsEastAustin}`). */
export function entryOfExpression(expression: string, frontmatter: string | undefined): EntryRead | undefined {
  const name = expression.trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(name)) {
    return entryReadOf(name);
  }
  return entriesInScope(frontmatter).get(name);
}

/**
 * The model reading one entry through a marked `getEntry` query, and the name
 * the query is under. A line already reading that entry is reused, marked or
 * hand-written: one page asking for the same entry twice is the same work twice.
 */
export function withEntryQuery<M extends FrontmatterPart>(model: M, entry: EntryRead): FrontmatterAddition<M> {
  assert(COLLECTION_NAME_RE.test(entry.collection), 'withEntryQuery: a collection name');
  assert(validEntryId(entry.id), 'withEntryQuery: an entry id that can be written as a string');
  const fm = model.extraFrontmatter || '';
  for (const [name, read] of entriesInScope(fm)) {
    if (read.collection === entry.collection && read.id === entry.id) {
      return { model, name };
    }
  }
  const name = entryQueryName(entry, namesInScope(fm, model.imports));
  const reads = model.imports.some((existing) => existing.name === 'getEntry' && existing.path === 'astro:content');
  const imported = { name: 'getEntry', imported: 'getEntry', path: 'astro:content', quote: "'", named: true };
  const gap = fm && !fm.endsWith('\n') ? '\n' : '';
  // No trailing newline: the printer ends the line (as withCollectionQuery writes its query).
  const query = `const ${name} = await getEntry('${entry.collection}', '${entry.id}'); // ${QUERY_MARK}`;
  const imports = reads ? model.imports : [...model.imports, imported];
  const next = { ...model, imports, extraFrontmatter: `${fm}${gap}${query}` };
  const written = entriesInScope(next.extraFrontmatter).get(name);
  assert(written?.collection === entry.collection, 'withEntryQuery: the query reads the collection');
  assert(written.id === entry.id, 'withEntryQuery: the query reads the entry');
  return { model: next, name };
}

/** Whether an id can be written inside a single-quoted string as it is: no quotes, backslashes or line breaks. */
export function validEntryId(id: string): boolean {
  return id.length > 0 && id.length <= ENTRY_ID_CHARS_MAX && !/['"\\\n\r`]/.test(id);
}

/**
 * What to call an entry's query: `clinics` and `east-austin` → `clinicsEastAustin`,
 * named for the collection and the entry so two entries of it read apart.
 */
export function entryQueryName(entry: EntryRead, taken: ReadonlySet<string>): string {
  const camel = `${entry.collection}-${entry.id}`
    .replace(/[^A-Za-z0-9]+(.)?/g, (_whole: string, letter?: string) => (letter ? letter.toUpperCase() : ''))
    .replace(/^[0-9]+/, '');
  const base = camel === '' ? 'entry' : camel;
  if (!taken.has(base)) {
    return base;
  }
  for (let suffix = 2; suffix <= NAME_SUFFIX_MAX; suffix++) {
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }
  throw new Error(`No free name for ${base}: ${base}2 to ${base}${NAME_SUFFIX_MAX} are all taken`);
}
