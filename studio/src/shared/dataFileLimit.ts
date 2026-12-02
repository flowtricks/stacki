// The save limit for a project data file: one source of truth for every check on the way from the editor to the disk. The editor's
// check before sending, the server's request bound for the CMS route, the collaboration room and the hosted draft store all read the
// numbers here, so the editor never sends what the server refuses and the server never stores what the editor cannot open.
//
// Why data files get more room than MAX_SOURCE: a data file is a table of records, and sites keep catalogues of a few megabytes in one
// JSON or CSV file. Pages, components and styles keep MAX_SOURCE, because the editor parses and renders them on every edit.
//
// This module imports nothing but the primitive limit, so the Cloudflare worker, the container server and the browser can all load it.
import { MAX_SOURCE } from './primitiveValidation';

const MEBIBYTE_BYTES = 1024 * 1024;

/** The largest data file Studio saves: 8 MiB (8 × 1024 × 1024 bytes) of UTF-8 text, shown to people as "8 MB". */
export const DATA_FILE_SAVE_BYTES_MAX = 8 * MEBIBYTE_BYTES;

/** The limit in the unit the toast names. The division is exact; the truncation states that it feeds a whole number. */
export const DATA_FILE_SAVE_MEGABYTES = Math.trunc(DATA_FILE_SAVE_BYTES_MAX / MEBIBYTE_BYTES);

/**
 * The body of one `/studio/api/cms` request. A table save carries the new records and, for undo, the records it replaces
 * (`expectedData`), plus the file versions and the envelope: twice the file limit and one mebibyte. The body is only a bound
 * against abuse; whether the file itself fits is decided on the text the save produces (`sourceFits`).
 */
export const DATA_FILE_REQUEST_BYTES_MAX = 2 * DATA_FILE_SAVE_BYTES_MAX + MEBIBYTE_BYTES;

/** The collaboration state of one data file: its text plus the CRDT's own bookkeeping, which stays small after garbage collection. */
export const DATA_FILE_DRAFT_BYTES_MAX = DATA_FILE_SAVE_BYTES_MAX + MEBIBYTE_BYTES;

/** The collaboration state of every other file. Unchanged: the bound rooms.ts and the hosted draft store held before. */
export const SOURCE_DRAFT_BYTES_MAX = 8_000_000;

/** One collaboration message the editor reads for a data file: the whole draft in base64, plus room for the message around it. */
export const DATA_FILE_MESSAGE_CHARS_MAX = Math.ceil(DATA_FILE_DRAFT_BYTES_MAX / 3) * 4 + 64 * 1024;

/** One collaboration message the editor reads for every other file. Unchanged. */
export const SOURCE_MESSAGE_CHARS_MAX = 12_000_000;

/** The request body bound of every route but the CMS one. Unchanged. */
export const SOURCE_REQUEST_BYTES_MAX = MAX_SOURCE + 1000;

const DATA_FILE = /\.(json|csv|ya?ml|toml)$/i;

/** Whether a project path is a data file (JSON, CSV, YAML, TOML): the files the larger limit applies to. */
export function isDataFile(file: string): boolean {
  return DATA_FILE.test(file);
}

/** The largest size on disk, in bytes, Studio opens and saves for this file. */
export function sourceBytesMax(file: string): number {
  return isDataFile(file) ? DATA_FILE_SAVE_BYTES_MAX : MAX_SOURCE;
}

/** The largest collaboration state, in bytes, a room keeps for this file. */
export function draftBytesMax(file: string): number {
  return isDataFile(file) ? DATA_FILE_DRAFT_BYTES_MAX : SOURCE_DRAFT_BYTES_MAX;
}

/** The longest collaboration message, in characters, the editor reads for this file. */
export function messageCharsMax(file: string): number {
  return isDataFile(file) ? DATA_FILE_MESSAGE_CHARS_MAX : SOURCE_MESSAGE_CHARS_MAX;
}

/**
 * Whether `source` is within the limit for `file`. A data file is measured in UTF-8 bytes, what it takes on disk. Every other file
 * keeps its earlier measure, UTF-16 code units against MAX_SOURCE, so no other save changes behaviour.
 */
export function sourceFits(file: string, source: string): boolean {
  if (isDataFile(file)) {
    return utf8ByteLength(source, DATA_FILE_SAVE_BYTES_MAX) <= DATA_FILE_SAVE_BYTES_MAX;
  }
  return source.length <= MAX_SOURCE;
}

/**
 * The UTF-8 size of `text`, counted without encoding it, so an 8 MB check allocates nothing. The count stops once it passes
 * `bytesMax`: the caller only asks whether the text fits. A lone surrogate counts as the three bytes of the replacement character
 * that encoding writes in its place.
 */
export function utf8ByteLength(text: string, bytesMax: number): number {
  // Every code unit takes at least one byte, so a text with more units than the bound is over it without counting.
  if (text.length > bytesMax) {
    return text.length;
  }
  let bytes = 0;
  // Bounded by the text's length, which the check above holds to `bytesMax`.
  for (let index = 0; index < text.length; index++) {
    const unit = text.charCodeAt(index);
    if (unit < 0x80) {
      bytes += 1;
    } else if (unit < 0x800) {
      bytes += 2;
    } else if (surrogatePairAt(text, index)) {
      bytes += 4;
      index++;
    } else {
      bytes += 3;
    }
    if (bytes > bytesMax) {
      return bytes;
    }
  }
  return bytes;
}

function surrogatePairAt(text: string, index: number): boolean {
  const high = text.charCodeAt(index);
  if (high < 0xd800 || high > 0xdbff) {
    return false;
  }
  const low = text.charCodeAt(index + 1);
  return low >= 0xdc00 && low <= 0xdfff;
}
