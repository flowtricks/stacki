// Where the chip a data picker was opened on is kept, asked of the host once
// per name and frontmatter and remembered, so the picker's second opening
// draws its Edit row with the destination in its first frame. Until the first
// answer comes back the row says the neutral "Edit services" and opens the
// code, as it always did; it never shows a spinner.

import { useEffect, useState } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { DataHome } from '../../../editor/dataHome/dataHomeTypes';
import type { DataHomeHost, DataHomeRequest } from './dataHomeHost';

export type DataHomeState = { readonly kind: 'none' } | { readonly kind: 'pending' } | { readonly kind: 'resolved'; readonly home: DataHome };

// Answers remembered across openings: a page binds a few dozen names, and an
// edited frontmatter is a new key, so old ones only need to age out.
const REMEMBERED_MAX = 128;
const remembered = new Map<string, DataHome>();

/** The destination of `request.name` (undefined: the picker was opened on no chip). */
export function useDataHome(host: DataHomeHost | undefined, request: DataHomeRequest | undefined): DataHomeState {
  const key = host === undefined || request === undefined || request.name === '' ? undefined : requestKey(host.file, request);
  const [answer, setAnswer] = useState<{ readonly key: string; readonly home: DataHome } | undefined>(undefined);
  useEffect(() => {
    if (key === undefined || host === undefined || request === undefined || remembered.has(key)) {
      return undefined;
    }
    let live = true;
    void host
      .resolve(request)
      .then((home) => {
        remember(key, home);
        if (live) {
          setAnswer({ key, home });
        }
      })
      // A host that fails to answer leaves the row on the code, as a code-only answer would.
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the request is; the request object is new on every render
  }, [key, host]);
  if (key === undefined) {
    return { kind: 'none' };
  }
  const known = remembered.get(key) ?? (answer?.key === key ? answer.home : undefined);
  return known === undefined ? { kind: 'pending' } : { kind: 'resolved', home: known };
}

function remember(key: string, home: DataHome): void {
  remembered.delete(key);
  remembered.set(key, home);
  while (remembered.size > REMEMBERED_MAX) {
    const oldest = remembered.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    remembered.delete(oldest);
  }
  assert(remembered.size <= REMEMBERED_MAX, 'useDataHome: the remembered answers are bounded');
}

/** What an answer is remembered by: the file, the name, the loops around it, and the frontmatter's fingerprint. */
export function requestKey(file: string, request: DataHomeRequest): string {
  const loops = request.loops.map((loop) => `${loop.item}=${loop.list}`).join(';');
  return `${file}\n${request.name}\n${loops}\n${request.frontmatter.length}:${fingerprint(request.frontmatter)}`;
}

// FNV-1a over the text: a short, stable key for a frontmatter of any length. A collision only reuses an answer for
// another frontmatter of the same length, which the next edit replaces.
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}
