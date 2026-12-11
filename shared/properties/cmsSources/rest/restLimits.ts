// The bounds of a REST API source: only what a reply from somebody else's server may be (its size and how deep it
// nests, checked before it is parsed), the request itself, and what a preview shows. The items, fields and values of a
// reply that passed are all kept, however many and however long (AGENTS.md rule 11). The generated loader states the
// same numbers in its own LIMITS object, and restLoaderParity.test.ts holds the two together. Why each number is what
// it is: docs/cms-sources-rest.md.
export const REST_SOURCE_LIMITS = {
  /** Decoded bytes of one reply: safeFetch's own bound on what a server may send. */
  bodyBytesMax: 8 * 1024 * 1024,
  /** Nesting a reply may have before it is parsed at all: deeper replies are refused, never walked. */
  jsonDepthMax: 64,
  /** Rows the Add source preview shows, and characters of each shown cell. */
  previewRowsMax: 20,
  previewCellCharsMax: 200,
  /** Segments of a field's path: a top-level key, or a key one level inside an object; deeper data is JSON text. */
  fieldPathSegmentsMax: 2,
  /** The key's header or query parameter name, and its value: what a request header may carry. */
  keyNameCharsMax: 64,
  keyValueCharsMax: 4096,
  /** One fetch, all hops and the body; the generated loader uses the same. */
  requestTimeoutMs: 15_000,
  /** Redirects followed, each one to the same host only. */
  redirectsMax: 3,
} as const satisfies Record<string, number>;

/** Keys never read from or written to an item: assigning them could change an object's prototype. */
export const UNSAFE_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.includes(key);
}
