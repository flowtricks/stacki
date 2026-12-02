// One hop's connection: resolve the name once, check every address it gave, then open the socket to one of those
// checked addresses ourselves. The name is never resolved again by anyone, so a DNS answer that changes between the
// check and the connection (rebinding) cannot move the request to a private address. TLS still uses the name for
// SNI and certificate checks, so the pinned address must prove it is that site (docs/safe-fetch.md).
import * as net from 'node:net';
import * as tls from 'node:tls';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { FetchProblem } from '../../../shared/properties/safeFetch/fetchProblem';
import type { FetchTarget } from '../../../shared/properties/safeFetch/fetchTarget';
import { addressReach } from '../../../shared/properties/safeFetch/ipAddress';
import { problemOfNetworkError } from './networkErrors';
import { SAFE_FETCH_LIMITS } from './safeFetchLimits';

export interface ResolvedAddress {
  readonly address: string;
  readonly family: number;
}

/** Every address a name resolves to. Production: getaddrinfo through node:dns. */
export type Resolve = (hostname: string) => Promise<readonly ResolvedAddress[]>;

/** Where a checked address is actually dialled. Production: the address itself; tests send it to a local server. */
export type Dial = (address: string, port: number) => { readonly host: string; readonly port: number };

export interface ConnectionSeams {
  readonly resolve: Resolve;
  readonly dial: Dial;
  /** The certificate authorities to trust instead of Node's bundled roots; tests only. */
  readonly ca: string | undefined;
}

/** The addresses this hop may connect to: the literal itself, or every address of the name when all are allowed. */
export async function pinnedAddresses(target: FetchTarget, resolve: Resolve, signal: AbortSignal): Promise<Result<readonly string[], FetchProblem>> {
  if (target.hostKind !== 'name') {
    // A literal was checked when the link was parsed; check again here so the rule holds on both sides (§9).
    assert(addressReach(target.host) === (target.loopback ? 'loopback' : 'public'), 'pinnedAddresses: a literal host was checked');
    return ok([target.host]);
  }
  let answers: readonly ResolvedAddress[];
  try {
    answers = await abortable(resolve(target.host), signal);
  } catch (error: unknown) {
    return err(problemOfNetworkError(error, 'resolve'));
  }
  if (answers.length === 0 || answers.length > SAFE_FETCH_LIMITS.resolvedAddressesMax) {
    return err({ code: 'dns-failure' });
  }
  const wanted = target.loopback ? 'loopback' : 'public';
  // Every address must be allowed, not just the first: a name that answers with one private address is refused.
  for (const answer of answers) {
    if (addressReach(answer.address) !== wanted) {
      return err({ code: 'blocked-address' });
    }
  }
  return ok(answers.map((answer) => answer.address));
}

/** A connected socket (TLS for https) to one of the pinned addresses, or the problem with the last one tried. */
export async function openConnection(
  target: FetchTarget,
  addresses: readonly string[],
  seams: ConnectionSeams,
  signal: AbortSignal,
): Promise<Result<net.Socket, FetchProblem>> {
  assert(addresses.length > 0, 'openConnection: there is an address to try');
  let last: FetchProblem = { code: 'connect-failure' };
  for (const address of addresses.slice(0, SAFE_FETCH_LIMITS.addressesTriedMax)) {
    assert(addressReach(address) !== 'blocked', 'openConnection: only checked addresses are dialled');
    const attempt = await openConnectionTo(target, address, seams, signal);
    if (attempt.ok) {
      return attempt;
    }
    last = attempt.error;
    // A certificate that does not match, or time running out, would not change with another address.
    if (last.code !== 'connect-failure') {
      return attempt;
    }
  }
  return err(last);
}

function openConnectionTo(target: FetchTarget, address: string, seams: ConnectionSeams, signal: AbortSignal): Promise<Result<net.Socket, FetchProblem>> {
  const dialled = seams.dial(address, target.port);
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve(err({ code: 'timeout', timeoutMs: SAFE_FETCH_LIMITS.connectTimeoutMs }));
      return;
    }
    const socket = target.scheme === 'https' ? tls.connect(tlsOptions(target, dialled, seams.ca)) : net.connect({ host: dialled.host, port: dialled.port });
    const ready = target.scheme === 'https' ? 'secureConnect' : 'connect';
    const settle = (outcome: Result<net.Socket, FetchProblem>): void => {
      signal.removeEventListener('abort', onAbort);
      socket.removeListener(ready, onReady);
      socket.removeListener('error', onError);
      resolve(outcome);
    };
    const onReady = (): void => settle(ok(socket));
    const onError = (error: unknown): void => {
      socket.destroy();
      settle(err(problemOfNetworkError(error, 'connect')));
    };
    const onAbort = (): void => {
      socket.destroy();
      settle(err({ code: 'timeout', timeoutMs: SAFE_FETCH_LIMITS.connectTimeoutMs }));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    socket.once(ready, onReady);
    socket.once('error', onError);
  });
}

function tlsOptions(target: FetchTarget, dialled: { readonly host: string; readonly port: number }, ca: string | undefined): tls.ConnectionOptions {
  const options: tls.ConnectionOptions = {
    host: dialled.host,
    port: dialled.port,
    rejectUnauthorized: true,
    minVersion: 'TLSv1.2',
    ALPNProtocols: ['http/1.1'],
    // The certificate must name the host in the link, whatever address the socket reached.
    checkServerIdentity: (_dialledHost, certificate) => tls.checkServerIdentity(target.host, certificate),
  };
  // SNI carries names only; an IP literal sends none.
  const named = target.hostKind === 'name' ? { ...options, servername: target.host } : options;
  return ca === undefined ? named : { ...named, ca };
}

// A promise that settles early, rejecting, when the signal aborts. The underlying work (a getaddrinfo call) cannot
// be cancelled; its late answer is ignored.
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(new DOMException('The operation was aborted', 'AbortError'));
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new DOMException('The operation was aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    work.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
