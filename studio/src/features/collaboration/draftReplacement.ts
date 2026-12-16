// What a browser does when the server's copy of a page has a new identity (epoch) and this browser still holds a draft of the old one.
// Why this module exists: the draft lives in IndexedDB, so before this, a replaced server draft (a restart that lost its draft store, a
// reset workspace, a file replaced on GitHub) paused saving on every reload, forever, and the only way out was deleting IndexedDB by hand.
// The two identities cannot be merged (a CRDT merge of unrelated histories duplicates the text), so the old draft must be dropped. That
// is safe without asking exactly when it holds nothing the server lacks: its text equals the server's, or equals the text this browser
// last saw confirmed. Otherwise the person chooses, and both choices end the conflict for good.
// Pure values in, values out, except the two small storage helpers at the bottom, which take the storage they use.

/** What the browser does with a draft whose identity the server no longer has. */
export type ReplacedDraftDecision =
  // The draft holds no unsaved edit: drop it and open the server's copy.
  | { readonly kind: 'adopt' }
  // The draft may hold unsaved edits: the person keeps them (on top of the server's copy) or loads the server's copy.
  | { readonly kind: 'ask' };

/** The person's answer to a replaced draft. */
export type ReplacedDraftChoice = 'keep' | 'latest';

/** The two versions behind a replaced draft, held while the person chooses. */
export interface ReplacedDraft {
  readonly localSource: string;
  readonly serverSource: string;
}

export function decideReplacedDraft(input: {
  readonly localSource: string;
  readonly serverSource: string;
  readonly confirmedDigest: string | undefined;
}): ReplacedDraftDecision {
  if (input.localSource === input.serverSource) {
    return { kind: 'adopt' };
  }
  if (input.confirmedDigest === undefined) {
    return { kind: 'ask' };
  }
  if (input.confirmedDigest === sourceDigest(input.localSource)) {
    return { kind: 'adopt' };
  }
  return { kind: 'ask' };
}

/**
 * A 64-bit fingerprint of a source and its length: two independent 32-bit FNV-1a hashes over its UTF-16 units. It is not a security
 * check: it only tells whether the draft still reads exactly as it did when the server last confirmed it. One pass over the source,
 * so it costs what the source costs (no cap on its size).
 */
export function sourceDigest(source: string): string {
  let first = 0x811c9dc5;
  let second = 0x01000193 ^ source.length;
  for (let index = 0; index < source.length; index++) {
    const unit = source.charCodeAt(index);
    first = Math.imul(first ^ unit, 0x01000193) >>> 0;
    second = Math.imul(second ^ unit ^ 0x5bd1e995, 0x01000193) >>> 0;
  }
  return `${source.length.toString(36)}-${first.toString(36)}-${second.toString(36)}`;
}

const DIGEST_PATTERN = /^[0-9a-z]{1,11}-[0-9a-z]{1,7}-[0-9a-z]{1,7}$/;

/** A stored digest, read from browser storage: anything that is not a digest this module wrote counts as absent. */
export function parseConfirmedDigest(input: unknown): string | undefined {
  if (typeof input !== 'string') {
    return undefined;
  }
  return DIGEST_PATTERN.test(input) ? input : undefined;
}

export function confirmedDigestKey(storageName: string): string {
  return `${storageName}:confirmed`;
}

/** The digest of the text the server last confirmed for this draft, or undefined when none is stored or storage is unavailable. */
export function readConfirmedDigest(storage: Pick<Storage, 'getItem'>, storageName: string): string | undefined {
  try {
    const stored: unknown = storage.getItem(confirmedDigestKey(storageName));
    return parseConfirmedDigest(stored);
  } catch {
    // Storage that cannot be read (blocked, private mode) leaves no record; a replaced draft is then asked about, never dropped.
    return undefined;
  }
}

/** Records the text the server just confirmed. A write that fails leaves the old record, which only makes a later conflict ask. */
export function writeConfirmedDigest(storage: Pick<Storage, 'setItem'>, storageName: string, source: string): void {
  const digest = sourceDigest(source);
  if (parseConfirmedDigest(digest) === undefined) {
    throw new Error('Assertion failed: a written digest reads back as a digest');
  }
  try {
    storage.setItem(confirmedDigestKey(storageName), digest);
  } catch {
    // A full or blocked storage: the safe direction (see above), so nothing else to do.
  }
}
