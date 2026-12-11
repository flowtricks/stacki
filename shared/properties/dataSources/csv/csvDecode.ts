// The byte boundary of the codec: a file's bytes become text only if they are UTF-8.
//
// Why refuse instead of decoding loosely: a lenient decoder turns every invalid byte into U+FFFD,
// and the next save writes those replacement characters back — silently destroying whatever the
// bytes were (usually Windows-1252 accents from an old Excel export). Refusing keeps the file
// untouched and lets the interface say "Save this file as UTF-8".
//
// The UTF-8 check is hand-rolled rather than `TextDecoder({ fatal: true })` alone because the
// decoder only says that a file is invalid, not where; the position lets the problem point at a
// line. The decoder still does the decoding.

import { assert } from '../../../core/assert';
import { PLATFORM_LIMITS } from '../../../core/limits';
import { err, ok, type Result } from '../../../core/result';
import { csvProblem } from './csvProblems';
import type { CsvProblem } from './csvTypes';

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

/** UTF-8 bytes as text. The BOM is kept as U+FEFF at the start; the parser strips and records it. */
export function decodeCsvBytes(bytes: Uint8Array): Result<string, CsvProblem> {
  // The platform's ceiling: more bytes than this cannot be one string.
  if (bytes.length > PLATFORM_LIMITS.stringUnitsMax) {
    return err(csvProblem('bytes-over-limit', undefined));
  }
  if (startsWithUtf16Mark(bytes)) {
    return err(csvProblem('encoding-utf16', undefined));
  }
  const invalidAt = firstInvalidUtf8Byte(bytes);
  if (invalidAt !== undefined) {
    return err(csvProblem('encoding-invalid', { line: lineOfByte(bytes, invalidAt), field: 1 }));
  }
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  assert(text.length <= bytes.length, 'decodeCsvBytes: UTF-8 never decodes to more UTF-16 units than bytes');
  return ok(text);
}

/** Whether the bytes start with the UTF-8 byte order mark. */
export function hasUtf8Bom(bytes: Uint8Array): boolean {
  return bytes[0] === UTF8_BOM[0] && bytes[1] === UTF8_BOM[1] && bytes[2] === UTF8_BOM[2];
}

function startsWithUtf16Mark(bytes: Uint8Array): boolean {
  const first = bytes[0];
  const second = bytes[1];
  if (first === 0xff) {
    return second === 0xfe;
  }
  if (first === 0xfe) {
    return second === 0xff;
  }
  return false;
}

// The offset of the first byte that does not belong to a well-formed UTF-8 sequence (RFC 3629:
// no overlongs, no surrogates, nothing above U+10FFFF), or undefined when every byte does.
export function firstInvalidUtf8Byte(bytes: Uint8Array): number | undefined {
  let index = 0;
  // Every pass consumes at least one byte, so the loop runs at most `bytes.length` times.
  for (let passes = 0; index < bytes.length; passes += 1) {
    assert(passes <= bytes.length, 'firstInvalidUtf8Byte: every pass consumes a byte');
    const length = sequenceLength(bytes, index);
    if (length === 0) {
      return index;
    }
    index += length;
  }
  assert(index === bytes.length, 'firstInvalidUtf8Byte: the scan ends exactly at the end');
  return undefined;
}

// How many bytes the well-formed sequence at `index` has, or 0 when it is not well formed.
function sequenceLength(bytes: Uint8Array, index: number): number {
  const lead = bytes[index] ?? 0;
  if (lead < 0x80) {
    return 1;
  }
  if (lead >= 0xc2 && lead <= 0xdf) {
    return continuations(bytes, index, 1, [0x80, 0xbf]);
  }
  if (lead >= 0xe0 && lead <= 0xef) {
    // E0 needs A0..BF (no overlongs); ED needs 80..9F (no surrogates).
    const second = lead === 0xe0 ? ([0xa0, 0xbf] as const) : lead === 0xed ? ([0x80, 0x9f] as const) : ([0x80, 0xbf] as const);
    return continuations(bytes, index, 2, second);
  }
  if (lead >= 0xf0 && lead <= 0xf4) {
    // F0 needs 90..BF (no overlongs); F4 needs 80..8F (nothing past U+10FFFF).
    const second = lead === 0xf0 ? ([0x90, 0xbf] as const) : lead === 0xf4 ? ([0x80, 0x8f] as const) : ([0x80, 0xbf] as const);
    return continuations(bytes, index, 3, second);
  }
  return 0;
}

// The sequence length when `count` continuation bytes follow, the first within `secondRange`.
function continuations(bytes: Uint8Array, index: number, count: number, secondRange: readonly [number, number]): number {
  for (let offset = 1; offset <= count; offset += 1) {
    const byte = bytes[index + offset];
    if (byte === undefined) {
      return 0;
    }
    const [low, high] = offset === 1 ? secondRange : [0x80, 0xbf];
    if (byte < low || byte > high) {
      return 0;
    }
  }
  return count + 1;
}

// The 1-based line a byte offset is on, counting LF and lone CR as line breaks.
function lineOfByte(bytes: Uint8Array, offset: number): number {
  let line = 1;
  for (let index = 0; index < offset; index += 1) {
    const byte = bytes[index];
    if (byte === 0x0a) {
      line += 1;
    } else if (byte === 0x0d && bytes[index + 1] !== 0x0a) {
      line += 1;
    }
  }
  return line;
}
