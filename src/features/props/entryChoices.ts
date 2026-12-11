// What a prop typed as a content collection's entry (`clinic: CollectionEntry<"clinics">`)
// offers in its dropdown: one row per entry of that collection, by its title, with the
// entry's picture when it has one. The host reads the entries (the CMS's own
// `content:entries`, so the rows are the ones the Content panel lists); this module
// is the pure half: the wire answer parsed at the boundary, then turned into rows.
//
// No cap on how many entries are offered: they are the user's content, and a
// field that hid some would make them unreachable. The dropdown draws a batch
// of rows at a time, more as it is scrolled, and search reaches any of them.

import { assert } from '../../../shared/core/assert';
import { toArray, toRecord } from '../../../shared/core/record';
import { assetRelCandidates } from '../../ui/assetPath';
import { IMAGE_EXT } from '../../ui/AssetThumb';

/** One entry a field can choose: its id (what `getEntry` names), its title, and the project file of its picture. */
export interface EntryChoice {
  readonly id: string;
  readonly title: string;
  /** Project-relative candidates for the entry's picture, best guess first; empty when it has none. */
  readonly imageFiles: readonly string[];
}

/** The entries of a collection as a field reads them, or why there are none to choose. */
export type EntryChoices =
  | { readonly kind: 'loading' }
  | { readonly kind: 'ready'; readonly entries: readonly EntryChoice[] }
  // The collection could not be read: no such collection, a loader the editor cannot list, a failure.
  | { readonly kind: 'unavailable' };

// The data keys a card's picture is usually under, tried first; any other image-valued field comes after.
const IMAGE_KEYS: readonly string[] = ['image', 'cover', 'thumbnail', 'photo', 'heroImage', 'hero', 'logo', 'avatar', 'banner'];

/**
 * The entries of a `content:entries` answer, parsed: each needs a non-empty id
 * and a title; an entry with a parse error is still listed (its id is known and
 * `getEntry` reads it once it is fixed). Anything else in the answer is ignored.
 */
export function entryChoicesOf(answer: unknown): EntryChoices {
  const value = toRecord(answer);
  const list = value === undefined ? undefined : toArray(value['entries']);
  if (list === undefined) {
    return { kind: 'unavailable' };
  }
  const seen = new Set<string>();
  const entries: EntryChoice[] = [];
  for (const item of list) {
    const entry = entryChoiceOf(item);
    if (entry !== undefined && !seen.has(entry.id)) {
      seen.add(entry.id);
      entries.push(entry);
    }
  }
  assert(entries.length <= list.length, 'entryChoicesOf: one choice per entry at most');
  assert(seen.size === entries.length, 'entryChoicesOf: ids are unique');
  return { kind: 'ready', entries };
}

function entryChoiceOf(input: unknown): EntryChoice | undefined {
  const value = toRecord(input);
  if (value === undefined) {
    return undefined;
  }
  const id = value['id'];
  if (typeof id !== 'string' || id === '') {
    return undefined;
  }
  const title = typeof value['title'] === 'string' && value['title'].trim() !== '' ? value['title'].trim() : id;
  const file = typeof value['file'] === 'string' ? value['file'] : '';
  const folder = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
  const image = entryImageOf(value['data']);
  return { id, title, imageFiles: image === undefined ? [] : assetRelCandidates(image, folder) };
}

/** The picture an entry's data names: the first image-valued field, the usual picture keys first. */
export function entryImageOf(data: unknown): string | undefined {
  const record = toRecord(data);
  if (record === undefined) {
    return undefined;
  }
  const keys = [...IMAGE_KEYS.filter((key) => key in record), ...Object.keys(record).filter((key) => !IMAGE_KEYS.includes(key))];
  for (const key of keys) {
    const path = imagePathOf(record[key]);
    if (path !== undefined) {
      return path;
    }
  }
  return undefined;
}

// A string that names a picture file, or an `{ src }` / `{ url }` object that holds one.
function imagePathOf(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const path = value.split(/[?#]/)[0] ?? '';
    return IMAGE_EXT.test(path) ? value : undefined;
  }
  const record = toRecord(value);
  if (record === undefined) {
    return undefined;
  }
  for (const key of ['src', 'url']) {
    const inner = record[key];
    if (typeof inner === 'string' && IMAGE_EXT.test(inner.split(/[?#]/)[0] ?? '')) {
      return inner;
    }
  }
  return undefined;
}

/** The empty field's prompt for a prop named `name`: `Choose a clinic`, `Choose an author`. */
export function entryPromptKey(name: string): 'props.entry.chooseA' | 'props.entry.chooseAn' {
  assert(name.length > 0, 'entryPromptKey: a prop has a name');
  return /^[aeiou]/i.test(name) ? 'props.entry.chooseAn' : 'props.entry.chooseA';
}

/** A prop name as words for the prompt: `primaryClinic` → `primary clinic`. */
export function entryPromptName(name: string): string {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .toLowerCase();
  return words === '' ? name : words;
}
