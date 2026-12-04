// The id Astro gives a heading, so the editor can show it and copy a link to it before the site is built.
//
// Astro 7 (both its Sätteri and its unified processor) slugs each h1–h6 with `github-slugger`: the heading's text in
// lower case, every character that is not a letter, a mark, a number, a connector (`_`), a space or a hyphen
// removed, and each space made a hyphen. One slugger runs over the whole document, so a repeated slug takes `-1`,
// `-2` … in document order. A heading that already has an id (a plugin's `{#custom}`) keeps it and is never counted.
//
// github-slugger's character class is generated from Unicode's categories (letters, marks, decimal and letter numbers,
// connectors); the property escapes below name the same categories. Checked against github-slugger 2.0.0 over every
// code point below U+30000: they agree on each character Unicode had assigned when that release was generated. They
// differ only on characters assigned since (the package removes them as unassigned; the browser's newer tables keep
// the letters among them), which a heading is unlikely to hold and which would cost an 8 KB copied table to match.
import { assert } from '../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../shared/core/limits';

export const HEADING_SLUG_LIMITS = {
  /** Headings a document's ids are worked out for: every one (AGENTS.md rule 11). */
  headingsMax: PLATFORM_LIMITS.arrayLengthMax,
  /** A custom id read from `{#id}`: any length. */
  customIdCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const;

const REMOVED = /[^\p{L}\p{M}\p{Nd}\p{Nl}\p{Pc} -]/gu;

/** github-slugger's `slug`: the heading text as an id, without the document's counting. */
export function slugOf(text: string): string {
  const slug = text.toLowerCase().replace(REMOVED, '').replace(/ /g, '-');
  assert(!slug.includes(' '), 'A slug holds no space');
  assert(slug.length <= text.length * 3, 'A slug is never much longer than its text'); // Lower-casing can grow a character.
  return slug;
}

/** A heading as the slugger sees it: its text, and the id a plugin gives it, if any. */
export interface HeadingSource {
  readonly text: string;
  readonly custom: string | undefined;
}

/** A heading's id and where it comes from: worked out from its text, or written by the author (read-only). */
export interface HeadingId {
  readonly id: string;
  readonly custom: boolean;
}

/** Every heading's id, in document order, as Astro's one slugger per document gives them. */
export function headingIds(headings: readonly HeadingSource[]): readonly HeadingId[] {
  assert(headings.length <= HEADING_SLUG_LIMITS.headingsMax, 'headingIds: a bounded number of headings');
  const occurrences = new Map<string, number>();
  const ids = headings.map((heading): HeadingId => {
    if (heading.custom !== undefined) {
      return { id: heading.custom, custom: true };
    }
    const original = slugOf(heading.text);
    let slug = original;
    // Bounded: each pass raises the original's count, and there are at most as many taken slugs as headings.
    for (let pass = 0; occurrences.has(slug) && pass <= headings.length; pass++) {
      const count = (occurrences.get(original) ?? 0) + 1;
      occurrences.set(original, count);
      slug = `${original}-${String(count)}`;
    }
    assert(!occurrences.has(slug), 'headingIds: a slug is unique in its document');
    occurrences.set(slug, 0);
    return { id: slug, custom: false };
  });
  assert(ids.length === headings.length, 'headingIds: one id per heading');
  return ids;
}

const CUSTOM_ID = /\s*\{#([^\s{}]+)\}\s*$/;

/**
 * A heading as a heading id plugin reads it: `Title {#intro}` is the text `Title` with the id `intro`. Without such a
 * plugin the braces are text, and the caller passes `custom: undefined`.
 */
export function customHeading(text: string): HeadingSource {
  const match = CUSTOM_ID.exec(text);
  const id = match?.[1];
  if (match === null || id === undefined || id.length > HEADING_SLUG_LIMITS.customIdCharsMax) {
    return { text, custom: undefined };
  }
  return { text: text.slice(0, match.index), custom: id };
}
