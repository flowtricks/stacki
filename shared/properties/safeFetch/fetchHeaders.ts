// The only request headers a caller may add to a safeFetch: credentials it read from the project's secrets
// (`Authorization`, or an API key header a service names). Everything else on the wire is fixed by safeFetch itself
// (docs/safe-fetch.md), so a caller cannot set cookies, Host, encodings or hop-by-hop headers, and a value cannot
// smuggle a second header in with a line break.
import { assert } from '../../core/assert';
import type { Brand } from '../../core/brand';
import { err, ok, type Result } from '../../core/result';
import type { FetchProblem } from './fetchProblem';

export const FETCH_HEADER_LIMITS = {
  headersMax: 4,
  nameCharsMax: 64,
  valueCharsMax: 8192,
} as const satisfies Record<string, number>;

export interface SecretHeaderInput {
  readonly name: string;
  readonly value: string;
}

/** A header that passed every rule below; its value is a secret and is never logged or put in a problem. */
export type SecretHeader = Brand<SecretHeaderInput, 'SecretHeader'>;

const HEADER_NAME = /^[A-Za-z][A-Za-z0-9-]*$/;
// Visible ASCII, space and tab: never CR, LF or NUL (header injection), never non-ASCII (encoded differently by
// different servers).
const HEADER_VALUE = /^[ -~\t]+$/;
// Headers safeFetch owns, or that change how the connection, the body or caching behave: never the caller's.
const RESERVED_NAMES = new Set([
  'accept',
  'accept-charset',
  'accept-encoding',
  'connection',
  'content-length',
  'content-type',
  'cookie',
  'cookie2',
  'expect',
  'forwarded',
  'host',
  'keep-alive',
  'origin',
  'range',
  'referer',
  'set-cookie',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'user-agent',
  'via',
  'x-real-ip',
]);
const RESERVED_PREFIXES = ['proxy-', 'sec-', 'x-forwarded-', 'if-', 'access-control-'] as const;

/** The caller's credential headers, each checked, or `bad-header`. */
export function parseSecretHeaders(input: readonly SecretHeaderInput[]): Result<readonly SecretHeader[], FetchProblem> {
  if (input.length > FETCH_HEADER_LIMITS.headersMax) {
    return err({ code: 'bad-header' });
  }
  const seen = new Set<string>();
  const headers: SecretHeader[] = [];
  for (const header of input) {
    const lower = header.name.toLowerCase();
    if (!isAllowedName(header.name)) {
      return err({ code: 'bad-header' });
    }
    if (seen.has(lower)) {
      return err({ code: 'bad-header' });
    }
    if (header.value.length > FETCH_HEADER_LIMITS.valueCharsMax || !HEADER_VALUE.test(header.value)) {
      return err({ code: 'bad-header' });
    }
    seen.add(lower);
    headers.push(secretHeaderOf(header));
  }
  assert(headers.length === input.length, 'parseSecretHeaders: every header is kept or the whole list refused');
  return ok(headers);
}

function isAllowedName(name: string): boolean {
  if (name.length > FETCH_HEADER_LIMITS.nameCharsMax || !HEADER_NAME.test(name)) {
    return false;
  }
  const lower = name.toLowerCase();
  if (RESERVED_NAMES.has(lower)) {
    return false;
  }
  return !RESERVED_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

// The validated constructor (AGENTS.md §2).
function secretHeaderOf(header: SecretHeaderInput): SecretHeader {
  assert(HEADER_VALUE.test(header.value), 'secretHeaderOf: the value has no control characters');
  return { name: header.name, value: header.value } as SecretHeader;
}
