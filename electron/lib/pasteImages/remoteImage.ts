// One hosted image of a paste, fetched. The address comes from pasted content (rich text from Google Docs, Word or a web
// page), so it is hostile: it goes through safeFetch, the one guarded fetch, with nothing loosened. That means https only,
// a public host and every address it resolves to public, no credentials in the link, no cookies or secret headers,
// redirects followed by hand and checked again at every hop, the body bounded while it streams, and an image media type
// whose first bytes match it (docs/safe-fetch.md). Images carried in the paste itself (data: URIs, clipboard files) never
// come here: the editor decodes them locally into bytes, within PASTE_IMPORT_LIMITS (shared/ipc/pasteImagePrepare.ts).
import { assert } from '../../../shared/core/assert';
import { SAFE_FETCH_LIMITS, type SafeFetch } from '../safeFetch/safeFetch';

export interface RemoteFetch {
  /** The guarded fetch: the app's production one, or a test one with seams. */
  readonly fetch: SafeFetch;
  /** The most bytes this image may hold; never more than safeFetch's own body bound. */
  readonly bytesMax: number;
  /** How long this image may take, queue included; at least safeFetch's minimum. */
  readonly timeoutMs: number;
}

/** The bytes at `address`, or undefined: any rule broken, any failure and any bound passed are all one answer. */
export async function fetchRemoteImage(address: string, request: RemoteFetch): Promise<Buffer | undefined> {
  assert(request.bytesMax > 0, 'fetchRemoteImage: an image may hold some bytes');
  assert(request.bytesMax <= SAFE_FETCH_LIMITS.bodyBytesMax, 'fetchRemoteImage: the bound is within safeFetch’s');
  assert(request.timeoutMs >= SAFE_FETCH_LIMITS.totalTimeoutMsMin, 'fetchRemoteImage: the deadline is at least safeFetch’s minimum');
  const reply = await request.fetch({
    url: address,
    expect: 'image',
    redirects: 'follow',
    statuses: 'success',
    body: { mode: 'whole', bytesMax: request.bytesMax },
    secretHeaders: [],
    // Pasted content never reaches this computer, not even on Desktop.
    reach: 'public',
    timeoutMs: Math.min(request.timeoutMs, SAFE_FETCH_LIMITS.totalTimeoutMs),
  });
  if (!reply.ok) {
    // safeFetch has logged the problem's code and host; the paste reports the image as not brought in.
    return undefined;
  }
  assert(!reply.value.truncated, 'fetchRemoteImage: a whole body is never cut short');
  assert(reply.value.body.length <= request.bytesMax, 'fetchRemoteImage: the body is within its bound');
  return Buffer.from(reply.value.body.buffer, reply.value.body.byteOffset, reply.value.body.byteLength);
}
