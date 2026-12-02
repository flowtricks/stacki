// Stacki's own fetch of a REST source: through safeFetch (public https hosts only, every address checked and pinned,
// bounded time and size, docs/safe-fetch.md), with the key added per request and never logged, redirects followed
// by hand to the same host only (the generated loader's rule), and the reply's JSON parsed with a depth bound before
// anything reads it. The fetcher is a parameter so tests reach a local HTTPS server through safeFetch's test seams.
import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import type { KeySend } from '../../../../shared/properties/cmsSources/rest/restSourceContract';
import { REST_SOURCE_LIMITS } from '../../../../shared/properties/cmsSources/rest/restLimits';
import { parseReply, type ReplyProblem } from '../../../../shared/properties/cmsSources/rest/restPick';
import type { FetchProblem } from '../../../../shared/properties/safeFetch/fetchProblem';
import type { SafeFetch } from '../../../lib/safeFetch/safeFetch';

/** The key to send with one fetch: how, and its value as read from `.env` or typed for a sample. */
export interface FetchKey {
  readonly send: KeySend;
  readonly value: string;
}

/** Why a fetch gave no reply to read. A key's value is in none of them. */
export type RestFetchProblem =
  | { readonly kind: 'fetch'; readonly problem: FetchProblem }
  | { readonly kind: 'key-refused'; readonly status: number }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'other-host' }
  | { readonly kind: 'too-many-redirects' }
  | { readonly kind: 'reply'; readonly problem: ReplyProblem };

export interface RestReply {
  readonly reply: unknown;
  /** The host the reply came from, in ASCII: always the one the address names. */
  readonly host: string;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export async function fetchRestReply(
  fetcher: SafeFetch,
  input: { readonly url: string; readonly key: FetchKey | undefined },
): Promise<Result<RestReply, RestFetchProblem>> {
  const start = new URL(input.url);
  assert(start.protocol === 'https:', 'fetchRestReply: a source address was checked to be https');
  const first = withQueryKey(start, input.key);
  const header = headerOf(input.key);
  const deadline = Date.now() + REST_SOURCE_LIMITS.requestTimeoutMs;
  let current = first;
  for (let hop = 0; hop <= REST_SOURCE_LIMITS.redirectsMax; hop += 1) {
    const reply = await fetcher({
      url: current.href,
      expect: 'json',
      // Redirects come back to be checked here: same host only, the rule the generated loader keeps too.
      redirects: 'report',
      statuses: 'any',
      body: { mode: 'whole', bytesMax: REST_SOURCE_LIMITS.bodyBytesMax },
      secretHeaders: header === undefined ? [] : [header],
      reach: 'public',
      timeoutMs: Math.max(1_000, deadline - Date.now()),
    });
    if (!reply.ok) {
      return err({ kind: 'fetch', problem: reply.error });
    }
    const response = reply.value;
    if (REDIRECT_STATUSES.has(response.status)) {
      const next = response.location === undefined || !URL.canParse(response.location, current) ? undefined : new URL(response.location, current);
      if (next === undefined || next.protocol !== 'https:' || next.host !== start.host) {
        return err({ kind: 'other-host' });
      }
      current = next;
      continue;
    }
    if (response.status === 401 || response.status === 403) {
      return err({ kind: 'key-refused', status: response.status });
    }
    if (response.status === 404) {
      return err({ kind: 'not-found' });
    }
    if (response.status < 200 || response.status > 299) {
      return err({ kind: 'fetch', problem: { code: 'http-status', status: response.status } });
    }
    const parsed = parseReply(new TextDecoder().decode(response.body));
    if (!parsed.ok) {
      return err({ kind: 'reply', problem: parsed.error });
    }
    return ok({ reply: parsed.value, host: start.host });
  }
  return err({ kind: 'too-many-redirects' });
}

function withQueryKey(start: URL, key: FetchKey | undefined): URL {
  const url = new URL(start.href);
  if (key?.send.kind === 'query') {
    url.searchParams.set(key.send.name, key.value);
  }
  return url;
}

function headerOf(key: FetchKey | undefined): { readonly name: string; readonly value: string } | undefined {
  if (key === undefined) {
    return undefined;
  }
  switch (key.send.kind) {
    case 'query':
      return undefined;
    case 'bearer':
      return { name: 'Authorization', value: `Bearer ${key.value}` };
    case 'header':
      return { name: key.send.name, value: key.value };
    default: {
      const exhaustive: never = key.send;
      return exhaustive;
    }
  }
}
