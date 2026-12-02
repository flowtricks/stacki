// Goal: only well-formed UTF-8 becomes text; anything else is refused with the "save as UTF-8"
// problem and the line of the first bad byte, and nothing is decoded loosely into U+FFFD.
// Method: hand-built byte arrays for each class of malformed UTF-8 (RFC 3629: stray continuation,
// overlong, surrogate, past U+10FFFF, truncated, invalid lead), UTF-16 marks and the size limit,
// next to well-formed 1–4 byte sequences that must pass; a seeded sweep checks the hand-rolled
// validator agrees with TextDecoder's fatal mode on random bytes.
import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeCsvBytes, firstInvalidUtf8Byte, hasUtf8Bom } from '#dist/shared/properties/dataSources/csv/csvDecode.js';
import { seededRandom } from '../../../../helpers/csvCorpus.ts';

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);

test('well-formed UTF-8 decodes, BOM kept for the parser to record', () => {
  const text = 'a,é,日,🙂\n';
  const decoded = decodeCsvBytes(new TextEncoder().encode(text));
  assert.deepEqual(decoded, { ok: true, value: text });
  const withBom = decodeCsvBytes(bytes(0xef, 0xbb, 0xbf, 0x61));
  assert.deepEqual(withBom, { ok: true, value: '﻿a' });
  assert.equal(hasUtf8Bom(bytes(0xef, 0xbb, 0xbf)), true);
  assert.equal(hasUtf8Bom(bytes(0xef, 0xbb)), false);
  assert.deepEqual(decodeCsvBytes(bytes()), { ok: true, value: '' });
});

const MALFORMED: readonly (readonly [string, Uint8Array, number])[] = [
  ['Windows-1252 é', bytes(0x61, 0x0a, 0xe9, 0x0a), 2],
  ['stray continuation', bytes(0x80), 0],
  ['invalid lead FF', bytes(0x61, 0xff), 1],
  ['invalid lead C0 (overlong)', bytes(0xc0, 0x80), 0],
  ['overlong three-byte', bytes(0xe0, 0x80, 0x80), 0],
  ['overlong four-byte', bytes(0xf0, 0x80, 0x80, 0x80), 0],
  ['surrogate D800', bytes(0xed, 0xa0, 0x80), 0],
  ['past U+10FFFF', bytes(0xf4, 0x90, 0x80, 0x80), 0],
  ['lead F5', bytes(0xf5, 0x80, 0x80, 0x80), 0],
  ['truncated three-byte', bytes(0x61, 0xe2, 0x82), 1],
  ['truncated by ASCII', bytes(0xe2, 0x41, 0x41), 0],
];

for (const [name, input, offset] of MALFORMED) {
  test(`malformed: ${name}`, () => {
    assert.equal(firstInvalidUtf8Byte(input), offset);
    const decoded = decodeCsvBytes(input);
    assert.equal(decoded.ok, false);
    if (!decoded.ok) {
      assert.equal(decoded.error.code, 'encoding-invalid');
      assert.equal(decoded.error.message, 'Save this file as UTF-8 to edit it here.');
    }
  });
}

test('the problem names the line of the first bad byte (LF, CRLF and CR count once)', () => {
  const decoded = decodeCsvBytes(bytes(0x61, 0x0d, 0x0a, 0x62, 0x0d, 0x63, 0x0a, 0xff));
  assert.equal(decoded.ok, false);
  if (!decoded.ok) {
    assert.deepEqual(decoded.error.at, { line: 4, field: 1 });
  }
});

test('UTF-16 files are refused by their mark, both byte orders', () => {
  for (const input of [bytes(0xff, 0xfe, 0x61, 0x00), bytes(0xfe, 0xff, 0x00, 0x61)]) {
    const decoded = decodeCsvBytes(input);
    assert.equal(decoded.ok, false);
    if (!decoded.ok) {
      assert.equal(decoded.error.code, 'encoding-utf16');
    }
  }
});

test('a file over 8 MB is refused before it is decoded', () => {
  const decoded = decodeCsvBytes(new Uint8Array(8 * 1024 * 1024 + 1).fill(0x61));
  assert.equal(decoded.ok, false);
  if (!decoded.ok) {
    assert.equal(decoded.error.code, 'bytes-over-limit');
    assert.equal(decoded.error.message, 'This file is larger than 8 MB.');
  }
  assert.equal(decodeCsvBytes(new Uint8Array(8 * 1024 * 1024).fill(0x61)).ok, true, 'exactly at the limit is allowed');
});

test('the validator agrees with TextDecoder fatal mode on random bytes (seeded)', () => {
  const random = seededRandom(7);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (let index = 0; index < 5_000; index += 1) {
    const length = Math.floor(random() * 8);
    const input = Uint8Array.from({ length }, () => (random() < 0.5 ? 0x80 + Math.floor(random() * 0x80) : Math.floor(random() * 256)));
    let valid = true;
    try {
      decoder.decode(input);
    } catch {
      valid = false;
    }
    assert.equal(firstInvalidUtf8Byte(input) === undefined, valid, `bytes ${[...input].map((byte) => byte.toString(16)).join(' ')}`);
  }
});
