// What a page search shows: a path split into its quiet parent and its last part, and each part cut where the
// search matches so the matches can be marked. Pure, so the marks are testable without a screen.
import { assert } from '../../../shared/core/assert';

/** At most this many matches are marked in one path; a longer path is still shown whole. */
const MATCHES_MAX = 16;

export interface TextPart {
  readonly text: string;
  readonly match: boolean;
}

/** `/locations/north-end` → parent `/locations/`, last `north-end`; the homepage is all last part. */
export function splitPath(path: string): { readonly parent: string; readonly last: string } {
  assert(path.length > 0, 'A path is never empty');
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  const cut = trimmed.lastIndexOf('/');
  if (trimmed === '/' || cut < 0) {
    return { parent: '', last: path };
  }
  return { parent: path.slice(0, cut + 1), last: path.slice(cut + 1) };
}

/** The text cut into runs that match the search and runs that do not, in order; one run when nothing matches. */
export function markedParts(text: string, query: string): readonly TextPart[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') {
    return [{ text, match: false }];
  }
  const lower = text.toLowerCase();
  const parts: TextPart[] = [];
  let from = 0;
  for (let count = 0; count < MATCHES_MAX; count += 1) {
    const found = lower.indexOf(wanted, from);
    if (found < 0) {
      break;
    }
    if (found > from) {
      parts.push({ text: text.slice(from, found), match: false });
    }
    parts.push({ text: text.slice(found, found + wanted.length), match: true });
    from = found + wanted.length;
  }
  if (from < text.length) {
    parts.push({ text: text.slice(from), match: false });
  }
  assert(parts.map((part) => part.text).join('') === text, 'The parts spell the text');
  return parts;
}
