// A frontmatter line Stacki wrote and keeps for itself: `const clinicsEastAustin = await getEntry('clinics',
// 'east-austin'); // stacki:query`, written when a prop typed `CollectionEntry<"clinics">` was given an entry
// (entryQuery.ts), or a `getCollection` query a list reads (frontmatterAdditions.ts). The Variables section shows it
// as what it is, "East Austin clinic", read-only: Stacki writes it and takes it back when nothing uses it, so renaming
// or deleting it by hand would only fight that. Shown at all so the person sees why `getEntry` is imported.
import { assert } from '../../../../shared/core/assert';
import { QUERY_MARK } from '../../../editor/dataScope';
import { entryReadOf } from '../../../editor/entryQuery';
import type { Translator } from '../../../lib/i18n/localeContext';

export type MarkedQuery =
  { readonly kind: 'entry'; readonly collection: string; readonly id: string } | { readonly kind: 'collection'; readonly collection: string };

// `await getCollection('clinics')`, either quote, nothing else in the value.
const COLLECTION_CALL = /^(?:await\s+)?getCollection\s*\(\s*(['"])([A-Za-z0-9_$-]+)\1\s*\)\s*;?$/;
const MARK = new RegExp(`//\\s*${QUERY_MARK}\\s*$`, 'm');

/** The query `statement` holds when it carries Stacki's mark and reads one entry or one collection; else undefined. */
export function markedQueryOf(statement: string, expression: string | undefined): MarkedQuery | undefined {
  if (expression === undefined || !MARK.test(statement)) {
    return undefined;
  }
  const entry = entryReadOf(expression);
  if (entry !== undefined) {
    return { kind: 'entry', collection: entry.collection, id: entry.id };
  }
  const collection = COLLECTION_CALL.exec(expression.trim())?.[2];
  return collection === undefined ? undefined : { kind: 'collection', collection };
}

/** What the row says the line is: "East Austin clinic" for an entry, "All clinics" for a collection. */
export function markedQueryLabel(query: MarkedQuery, translate: Translator): string {
  switch (query.kind) {
    case 'entry': {
      const label = translate('frontmatter.query.entry', { entry: wordsOf(query.id), collection: singularOf(wordsOf(query.collection).toLowerCase()) });
      assert(label.length > 0, 'An entry query has a label');
      return label;
    }
    case 'collection':
      return translate('frontmatter.query.collection', { collection: wordsOf(query.collection).toLowerCase() });
    default: {
      const exhaustive: never = query;
      return exhaustive;
    }
  }
}

/** `east-austin` and `eastAustin` read as "East Austin". */
export function wordsOf(id: string): string {
  const words = id
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[-_\s.]+/)
    .filter((word) => word.length > 0);
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

/** The one-item name of a collection, for English-style plurals (`clinics` → `clinic`, `stories` → `story`). */
export function singularOf(name: string): string {
  if (/ies$/.test(name)) {
    return `${name.slice(0, -3)}y`;
  }
  if (/(ss|us)$/.test(name)) {
    return name;
  }
  if (/s$/.test(name)) {
    return name.slice(0, -1);
  }
  return name;
}
