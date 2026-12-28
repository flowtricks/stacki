// `dev:contentChange`: the project's dev server put new content in place: an entry, or a whole collection after its
// schema changed. Only the server knows when, because it syncs some time after the file is written, and until then it
// answers questions about a collection with the entries it had before. So whoever shows an entry's fields asks again
// on this, not on the write.
//
// The server says it on its own output, the one channel it has to main, as one line: CONTENT_CHANGE_LINE and its
// clock (electron/preview/markerConfig.ts writes it, electron/preview/contentChangeLines.ts reads it).
import { count, record } from '../core/boundary';
import { assert } from '../core/assert';

export const CONTENT_CHANGE_LINE = '[stacki] content changed at';

export interface DevContentChange {
  /** When the content was in place, on this computer's clock: a page rendered since then shows it. */
  readonly atMs: number;
}

export function parseDevContentChange(input: unknown): DevContentChange {
  const atMs = count(record(input)['atMs']);
  if (atMs === 0) {
    throw new Error('DevContentChange.atMs: expected a time');
  }
  assert(atMs > 0, 'A content change has a time');
  return { atMs };
}
