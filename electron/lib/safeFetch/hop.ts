// One GET (or, for a JSON body, one POST) over a socket safeFetch already connected to a checked address. Node's HTTP client only writes the request
// and parses the reply here: it never resolves a name, never opens a socket of its own, never pools one, and never
// follows a redirect. The headers are fixed except for the caller's checked secrets (docs/safe-fetch.md).
import * as http from 'node:http';
import type * as net from 'node:net';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { acceptHeaderOf, type ContentKind } from '../../../shared/properties/safeFetch/contentKinds';
import type { SecretHeader } from '../../../shared/properties/safeFetch/fetchHeaders';
import type { FetchProblem } from '../../../shared/properties/safeFetch/fetchProblem';
import type { FetchTarget } from '../../../shared/properties/safeFetch/fetchTarget';
import { problemOfNetworkError } from './networkErrors';
import { SAFE_FETCH_LIMITS } from './safeFetchLimits';

/** Says it is Stacki and nothing about the person, the project or the machine. */
export const SAFE_FETCH_USER_AGENT = 'Stacki (+https://stacki.build)';
const ACCEPT_ENCODING = 'gzip, deflate, br';

/** The headers of one hop: fixed ones first, then the caller's secrets (already checked for names and values). */
export function hopHeaders(
  target: FetchTarget,
  expect: ContentKind,
  secrets: readonly SecretHeader[],
  post: Uint8Array | undefined,
): Readonly<Record<string, string>> {
  const defaultPort = target.scheme === 'https' ? 443 : 80;
  const hostName = target.hostKind === 'ipv6' ? `[${target.host}]` : target.host;
  const headers: Record<string, string> = {
    Host: target.port === defaultPort ? hostName : `${hostName}:${target.port}`,
    Accept: acceptHeaderOf(expect),
    'Accept-Encoding': ACCEPT_ENCODING,
    'User-Agent': SAFE_FETCH_USER_AGENT,
    Connection: 'close',
    // A POST says what it sends and how much: JSON only, its length known before the first byte.
    ...(post === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': String(post.byteLength) }),
  };
  for (const secret of secrets) {
    assert(!(secret.name in headers), 'hopHeaders: a secret never replaces a fixed header');
    headers[secret.name] = secret.value;
  }
  return headers;
}

/** The reply's status line and headers, its body still unread, or the problem. */
export function sendHop(
  socket: net.Socket,
  target: FetchTarget,
  headers: Readonly<Record<string, string>>,
  post: Uint8Array | undefined,
  signal: AbortSignal,
): Promise<Result<http.IncomingMessage, FetchProblem>> {
  const url = new URL(target.url);
  assert(url.host.length > 0, 'sendHop: a validated link has a host');
  return new Promise((resolve) => {
    const request = http.request({
      method: post === undefined ? 'GET' : 'POST',
      path: `${url.pathname}${url.search}`,
      headers: { ...headers },
      setHost: false,
      // The connection safeFetch opened, and no agent: nothing is pooled, nothing is resolved here.
      createConnection: () => socket,
      maxHeaderSize: SAFE_FETCH_LIMITS.responseHeaderBytesMax,
      insecureHTTPParser: false,
      joinDuplicateHeaders: false,
    });
    const settle = (outcome: Result<http.IncomingMessage, FetchProblem>): void => {
      signal.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const onAbort = (): void => {
      request.destroy();
      settle(err({ code: 'timeout', timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs }));
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    request.once('response', (response) => settle(ok(response)));
    request.once('error', (error: unknown) => settle(err(problemOfNetworkError(error, 'response'))));
    if (post === undefined) {
      request.end();
    } else {
      request.end(Buffer.from(post));
    }
  });
}
