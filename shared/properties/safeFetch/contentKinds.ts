// What a caller expects back, and how safeFetch checks that it got it: the Accept header it sends, the media types it
// accepts, and a look at the first bytes so a reply that only claims to be the right kind (an HTML sign-in page
// labelled text/plain, a binary labelled JSON) is refused instead of handed to a parser. Pure: bytes in, verdict out.
import { assert } from '../../core/assert';
import type { ReceivedContent } from './fetchProblem';

export const CONTENT_KINDS = ['csv', 'feed', 'font', 'html', 'image', 'json', 'text'] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

/** How many leading bytes the sniff reads. */
export const SNIFF_BYTES_MAX = 1024;

interface ContentRule {
  readonly accept: string;
  /** Exact media types, lowercase. */
  readonly types: readonly string[];
  /** Structured-syntax suffixes (RFC 6839) also accepted, such as "+json". */
  readonly suffixes: readonly string[];
  /** Whether a reply without a Content-Type may still pass on its bytes alone. */
  readonly untypedAllowed: boolean;
}

// Media types per kind. Plain text is accepted for CSV and JSON because static hosts (GitHub raw, S3) commonly serve
// data that way; the sniff still has to agree.
const RULES = {
  csv: {
    accept: 'text/csv, text/tab-separated-values;q=0.9, text/plain;q=0.5',
    types: ['text/csv', 'application/csv', 'text/tab-separated-values', 'text/plain', 'application/vnd.ms-excel'],
    suffixes: [],
    untypedAllowed: true,
  },
  feed: {
    accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9',
    // Some static hosts serve .rss and .xml files as plain text; the sniff still has to see markup.
    types: ['application/rss+xml', 'application/atom+xml', 'application/rdf+xml', 'application/xml', 'text/xml', 'text/plain'],
    suffixes: ['+xml'],
    untypedAllowed: true,
  },
  // Web fonts: CDNs label WOFF2 `font/woff2`, older ones the `application/` forms or plain octet-stream; the bytes
  // must start with the format's own tag either way.
  font: {
    accept: 'font/woff2, font/woff;q=0.9',
    types: ['font/woff2', 'font/woff', 'application/font-woff2', 'application/font-woff', 'application/octet-stream'],
    suffixes: [],
    untypedAllowed: false,
  },
  html: { accept: 'text/html', types: ['text/html', 'application/xhtml+xml'], suffixes: [], untypedAllowed: false },
  image: {
    accept: 'image/png, image/jpeg, image/webp, image/gif',
    types: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
    suffixes: [],
    untypedAllowed: false,
  },
  json: { accept: 'application/json', types: ['application/json', 'text/json', 'text/plain'], suffixes: ['+json'], untypedAllowed: true },
  text: { accept: 'text/plain', types: ['text/plain', 'text/markdown'], suffixes: [], untypedAllowed: false },
} as const satisfies Record<ContentKind, ContentRule>;

export function acceptHeaderOf(kind: ContentKind): string {
  return RULES[kind].accept;
}

/** "text/csv" from "Text/CSV; charset=utf-8", or undefined for a missing or malformed header. */
export function mediaTypeOf(header: string | undefined): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  const type = (header.split(';')[0] ?? '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/.test(type) ? type : undefined;
}

export type ContentVerdict = { readonly kind: 'ok' } | { readonly kind: 'refused'; readonly received: ReceivedContent };

/** Whether a successful reply's type and first bytes are the kind the caller asked for. */
export function judgeContent(kind: ContentKind, mediaType: string | undefined, head: Uint8Array): ContentVerdict {
  assert(head.length <= SNIFF_BYTES_MAX, 'judgeContent: only the head is sniffed');
  const rule: ContentRule = RULES[kind];
  const looksLikePage = kind !== 'html' && startsLikeWebPage(head);
  if (mediaType === undefined) {
    if (!rule.untypedAllowed) {
      return { kind: 'refused', received: 'other' };
    }
  } else if (!typeAllowed(rule, mediaType)) {
    return { kind: 'refused', received: mediaType === 'text/html' || mediaType === 'application/xhtml+xml' ? 'web-page' : 'other' };
  }
  if (looksLikePage) {
    return { kind: 'refused', received: 'web-page' };
  }
  return sniffAgrees(kind, mediaType, head) ? { kind: 'ok' } : { kind: 'refused', received: 'other' };
}

function typeAllowed(rule: ContentRule, mediaType: string): boolean {
  if (rule.types.includes(mediaType)) {
    return true;
  }
  return rule.suffixes.some((suffix) => mediaType.endsWith(suffix));
}

function sniffAgrees(kind: ContentKind, mediaType: string | undefined, head: Uint8Array): boolean {
  switch (kind) {
    case 'csv':
    case 'text':
    case 'html':
      return !head.includes(0);
    case 'feed':
      return firstVisible(head) === '<';
    case 'json': {
      const first = firstVisible(head);
      return first === '{' || first === '[';
    }
    case 'image':
      return mediaType !== undefined && imageMagicMatches(mediaType, head);
    case 'font': {
      const tag = String.fromCharCode(...head.subarray(0, 4));
      return tag === 'wOF2' || tag === 'wOFF';
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

// The first character that is not whitespace or a byte order mark, or '' for an empty head.
function firstVisible(head: Uint8Array): string {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head).replace(/^﻿/, '');
  return text.trimStart().charAt(0);
}

function startsLikeWebPage(head: Uint8Array): boolean {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(head).replace(/^﻿/, '').trimStart().slice(0, 64).toLowerCase();
  return text.startsWith('<!doctype html') || text.startsWith('<html') || text.startsWith('<head') || text.startsWith('<body');
}

const IMAGE_MAGIC: Readonly<Record<string, readonly (readonly number[])[]>> = {
  'image/png': [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  'image/jpeg': [[0xff, 0xd8, 0xff]],
  'image/gif': [
    [0x47, 0x49, 0x46, 0x38, 0x37, 0x61],
    [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
  ],
  'image/webp': [[0x52, 0x49, 0x46, 0x46]], // "RIFF"; "WEBP" follows at offset 8, checked below.
};

function imageMagicMatches(mediaType: string, head: Uint8Array): boolean {
  const signatures = IMAGE_MAGIC[mediaType] ?? [];
  const matched = signatures.some((signature) => signature.every((byte, index) => head[index] === byte));
  if (!matched) {
    return false;
  }
  if (mediaType === 'image/webp') {
    return String.fromCharCode(...head.subarray(8, 12)) === 'WEBP';
  }
  return true;
}
