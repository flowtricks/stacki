// The changes the visual sitemap editor can make, as data (see robots/robotsEdits.ts for why). Which file a change
// writes depends on how the site builds its sitemap; the host decides that from the project, never from the
// request.
import { list, record, text } from '../../../core/boundary';
import { SEO_LIMITS } from '../seoLimits';
import { lineValue, webAddress } from '../seoValues';
import { leaveOutRule } from './sitemapRules';
import { ENTRY_FIELDS, type EntryField } from './sitemapXml';

export const CHANGE_FREQUENCIES = ['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never'] as const;
export type ChangeFrequency = (typeof CHANGE_FREQUENCIES)[number];

export type SitemapEdit =
  /** Leave pages or folders out, or put them back: the managed settings' rules. */
  | { readonly op: 'rules'; readonly add: readonly string[]; readonly remove: readonly string[] }
  /** Addresses listed by hand: a static file's entries, or the extra addresses of a generated sitemap. */
  | { readonly op: 'addresses'; readonly add: readonly string[]; readonly remove: readonly string[] }
  /** One detail of a static file's entry; no value removes it. */
  | { readonly op: 'entry'; readonly url: string; readonly field: EntryField; readonly value: string | undefined }
  /** A plain option of `sitemap({...})` in astro.config; no value removes it. */
  | { readonly op: 'option'; readonly name: 'changefreq'; readonly value: ChangeFrequency | undefined }
  | { readonly op: 'option'; readonly name: 'priority'; readonly value: number | undefined };

function bounded<T>(values: readonly T[]): readonly T[] {
  if (values.length > SEO_LIMITS.rulesMax) {
    throw new Error('A change names too many entries');
  }
  return values;
}

export function changeFrequency(input: unknown): ChangeFrequency {
  const found = CHANGE_FREQUENCIES.find((each) => each === input);
  if (found === undefined) {
    throw new Error('Unknown change frequency');
  }
  return found;
}

export function priorityValue(input: unknown): number {
  if (typeof input !== 'number' || !Number.isFinite(input) || input < 0 || input > 1) {
    throw new Error('A priority is a number from 0 to 1');
  }
  return input;
}

/** A static entry's detail, in the form the sitemap protocol gives it. */
export function entryValue(field: EntryField, input: unknown): string {
  const value = lineValue(input, 100);
  if (field === 'lastmod') {
    if (!/^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/.test(value)) {
      throw new Error('A date is written as YYYY-MM-DD');
    }
    return value;
  }
  if (field === 'changefreq') {
    return changeFrequency(value);
  }
  priorityValue(Number(value));
  return value;
}

export function parseSitemapEdit(input: unknown): SitemapEdit {
  const value = record(input);
  const op = text(value['op']);
  switch (op) {
    case 'rules':
      return { op, add: bounded(list(leaveOutRule)(value['add'])), remove: bounded(list(leaveOutRule)(value['remove'])) };
    case 'addresses':
      // A removed address may be one already in the file that this editor would not add.
      return { op, add: bounded(list(webAddress)(value['add'])), remove: bounded(list(text)(value['remove'])) };
    case 'entry': {
      const field = ENTRY_FIELDS.find((each) => each === value['field']);
      if (field === undefined) {
        throw new Error('Unknown sitemap field');
      }
      return { op, url: text(value['url']), field, value: value['value'] === undefined ? undefined : entryValue(field, value['value']) };
    }
    case 'option': {
      const name = value['name'];
      const given = value['value'];
      if (name === 'changefreq') {
        return { op, name, value: given === undefined ? undefined : changeFrequency(given) };
      }
      if (name === 'priority') {
        return { op, name, value: given === undefined ? undefined : priorityValue(given) };
      }
      throw new Error('Unknown sitemap option');
    }
    default:
      throw new Error('Unknown sitemap change');
  }
}
