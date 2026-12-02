// Every bound the REST API source enforces, beside the code that enforces it (AGENTS.md §10) and not in
// shared/core/limits.ts (a gate file). The generated loader states the same numbers in its own LIMITS object, and
// restLoaderParity.test.ts holds the two together. Why each number is what it is: docs/cms-sources-rest.md.
export const REST_SOURCE_LIMITS = {
  /** Decoded bytes of one reply: safeFetch's own bound and the CSV codec's, so every source reads the same size. */
  bodyBytesMax: 8 * 1024 * 1024,
  /** Items one source keeps; more are left out (the first ones kept) and the count says how many. */
  itemsMax: 5_000,
  /** Nesting a reply may have before it is parsed at all: deeper replies are refused, never walked. */
  jsonDepthMax: 64,
  /** Levels below the top the list picker looks for arrays of items. */
  listDepthMax: 4,
  /** Lists of items the picker offers. */
  listsMax: 20,
  /** Objects visited while looking for lists, however wide the reply is. */
  listNodesMax: 20_000,
  /** Items read to guess the fields and their types. */
  sampleItemsMax: 200,
  /** Fields one source maps; the rest are left out of the schema. */
  fieldsMax: 64,
  /** Rows the Add source preview shows, and characters of each shown cell. */
  previewRowsMax: 20,
  previewCellCharsMax: 200,
  /** Characters of any one text value, nested JSON written as text included; longer values are left out. */
  textCharsMax: 10_000,
  /** Values of a list field (an array of plain values); longer lists are left out. */
  listItemsMax: 200,
  /** Characters of one key in an item, and of the dotted path to the list. */
  keyCharsMax: 128,
  pathCharsMax: 256,
  /** Segments of a field's path: a top-level key, or a key one level inside an object. */
  fieldPathSegmentsMax: 2,
  /** Characters of an item's page address. */
  idCharsMax: 128,
  /** The key's header or query parameter name, and its value. */
  keyNameCharsMax: 64,
  keyValueCharsMax: 4096,
  /** One fetch, all hops and the body; the generated loader uses the same. */
  requestTimeoutMs: 15_000,
  /** Redirects followed, each one to the same host only. */
  redirectsMax: 3,
  /** The shortest time between two Refreshes of one source in Stacki. */
  refreshIntervalMsMin: 30_000,
  /** Sources refreshed through Stacki whose last refresh time is remembered (a small, bounded map). */
  refreshTimesMax: 256,
  /** Characters of the snapshot and cache files Stacki reads back. */
  snapshotBytesMax: 16 * 1024 * 1024,
} as const satisfies Record<string, number>;

/** Keys never read from or written to an item: assigning them could change an object's prototype. */
export const UNSAFE_KEYS: readonly string[] = ['__proto__', 'constructor', 'prototype'];

export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.includes(key);
}
