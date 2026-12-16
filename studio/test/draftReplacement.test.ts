// Goal: a draft the server's copy replaced is dropped without asking exactly when it holds nothing the server lacks, and asked about
// otherwise, so a browser can never be trapped by a stale draft and never loses an unsaved edit silently.
// Method: drive the pure decision with every combination (same text, confirmed text, unconfirmed edits, no record, a stale record),
// then the storage helpers against an in-memory Storage, including the negative space: malformed stored values and storage that throws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  confirmedDigestKey,
  decideReplacedDraft,
  parseConfirmedDigest,
  readConfirmedDigest,
  sourceDigest,
  writeConfirmedDigest,
} from '../src/features/collaboration/draftReplacement';

const NAME = 'astro-studio:http://localhost:4321:src/pages/index.astro';

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
  };
}

test('a draft that reads like the server copy, or like the text last confirmed, is dropped without asking', () => {
  assert.deepEqual(decideReplacedDraft({ localSource: '<h1>A</h1>', serverSource: '<h1>A</h1>', confirmedDigest: undefined }), { kind: 'adopt' });
  assert.deepEqual(decideReplacedDraft({ localSource: '<h1>Old</h1>', serverSource: '<h1>New</h1>', confirmedDigest: sourceDigest('<h1>Old</h1>') }), {
    kind: 'adopt',
  });
});

test('a draft with edits the server never confirmed is asked about, never dropped', () => {
  assert.deepEqual(decideReplacedDraft({ localSource: '<h1>Mine</h1>', serverSource: '<h1>New</h1>', confirmedDigest: undefined }), { kind: 'ask' });
  // Confirmed once, edited since: the record is of the earlier text.
  assert.deepEqual(decideReplacedDraft({ localSource: '<h1>Mine!</h1>', serverSource: '<h1>New</h1>', confirmedDigest: sourceDigest('<h1>Mine</h1>') }), {
    kind: 'ask',
  });
});

test('the digest tells apart texts that differ by one character, by length, or by order', () => {
  const sources = ['', 'a', 'b', 'ab', 'ba', 'a'.repeat(1000), 'a'.repeat(1001), '<p>Ça</p>', '<p>Ca</p>'];
  assert.equal(new Set(sources.map(sourceDigest)).size, sources.length);
  assert.equal(sourceDigest('same'), sourceDigest('same'));
  // No cap on the source: a large page is fingerprinted whole.
  const large = 'x'.repeat(3_000_000);
  assert.notEqual(sourceDigest(large), sourceDigest(large + 'y'));
});

test('a digest written is read back; anything else in storage counts as no record', () => {
  const storage = memoryStorage();
  assert.equal(readConfirmedDigest(storage, NAME), undefined);
  writeConfirmedDigest(storage, NAME, '<h1>Saved</h1>');
  assert.equal(readConfirmedDigest(storage, NAME), sourceDigest('<h1>Saved</h1>'));
  for (const bad of ['', 'not a digest', '1-2', 'ABC-1-2', `${'a'.repeat(12)}-1-2`]) {
    storage.entries.set(confirmedDigestKey(NAME), bad);
    assert.equal(readConfirmedDigest(storage, NAME), undefined, bad);
  }
  for (const bad of [undefined, null, 42, {}, []]) {
    assert.equal(parseConfirmedDigest(bad), undefined);
  }
});

test('storage that throws leaves no record and never breaks a save', () => {
  const broken = {
    getItem: (): string | null => {
      throw new Error('SecurityError');
    },
    setItem: (): void => {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(readConfirmedDigest(broken, NAME), undefined);
  assert.doesNotThrow(() => writeConfirmedDigest(broken, NAME, 'text'));
});
