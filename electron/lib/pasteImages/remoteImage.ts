// One hosted image of a paste, fetched. The address comes from pasted content, so it is treated as hostile: https only,
// on the default port, with no credentials, cookies or referrer; every address its name resolves to must be on the
// public internet, checked by the very lookup the connection uses (so a name cannot answer one way to a check and
// another to the connection), again on every redirect; and the redirects, the bytes and the time are all bounded.
import * as dns from 'node:dns';
import * as https from 'node:https';
import * as net from 'node:net';
import type { LookupFunction } from 'node:net';
import { assert } from '../../../shared/core/assert';

export const REMOTE_IMAGE_LIMITS = {
  redirectsMax: 3,
  timeoutMs: 15_000,
} as const satisfies Record<string, number>;

const BLOCKED_IPV4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];
// Within the global unicast range, the parts that carry another address inside them or are not routed.
const BLOCKED_IPV6: readonly (readonly [string, number])[] = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];

const blocked = new net.BlockList();
BLOCKED_IPV4.forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv4'));
BLOCKED_IPV6.forEach(([address, prefix]) => blocked.addSubnet(address, prefix, 'ipv6'));
const globalUnicast = new net.BlockList();
globalUnicast.addSubnet('2000::', 3, 'ipv6');

/** Whether an address is on the public internet: not this computer, its network, a link-local or a reserved one. */
export function isPublicAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) {
    return !blocked.check(address, 'ipv4');
  }
  // Everything outside global unicast (loopback, link-local, unique local, mapped IPv4) is refused.
  return family === 6 && !address.includes('%') && globalUnicast.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

/** The address a fetch may start at or be redirected to, or undefined when it may not. */
export function remoteImageURL(address: string, base?: URL): URL | undefined {
  let url: URL;
  try {
    url = new URL(address, base);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.port !== '') {
    return undefined;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (net.isIP(host) !== 0) {
    return isPublicAddress(host) ? url : undefined;
  }
  // A name with no dot, or one reserved for this computer and its network, is nothing on the public internet.
  return !host.includes('.') || /\.(?:localhost|local|internal|home\.arpa|lan|intranet)$/i.test(host) ? undefined : url;
}

export type Resolve = (hostname: string) => Promise<readonly dns.LookupAddress[]>;

const systemResolve: Resolve = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

/** The lookup a connection uses: it answers only when every address of the name is public. */
export function publicLookup(resolve: Resolve = systemResolve): LookupFunction {
  return (hostname, options, callback) => {
    void resolve(hostname).then(
      (addresses) => {
        const [first] = addresses;
        if (first === undefined || !addresses.every((entry) => isPublicAddress(entry.address))) {
          callback(new Error('The address is not on the public internet'), '', 4);
        } else if (options.all === true) {
          callback(null, [...addresses]); // eslint-disable-line stacki/no-null -- Node's lookup callback says "no error" with null
        } else {
          callback(null, first.address, first.family); // eslint-disable-line stacki/no-null -- as above
        }
      },
      (error: unknown) => callback(error instanceof Error ? error : new Error(String(error)), '', 4),
    );
  };
}

export interface RemoteResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: AsyncIterable<unknown>;
  readonly close: () => void;
}

/** One GET of a checked address, with no redirect followed. */
export type Transport = (url: URL, signal: AbortSignal) => Promise<RemoteResponse>;

export const httpsTransport = (resolve?: Resolve): Transport => {
  const lookup = publicLookup(resolve);
  return (url, signal) =>
    new Promise((done, failed) => {
      const request = https.request(
        url,
        {
          method: 'GET',
          // A connection of its own, so no earlier one is reused without its lookup.
          agent: false,
          lookup,
          signal,
          headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif', 'Accept-Encoding': 'identity', 'User-Agent': 'Stacki' },
        },
        (response) => {
          done({ status: response.statusCode ?? 0, headers: response.headers, body: response, close: () => response.destroy() });
        },
      );
      request.on('error', failed);
      request.end();
    });
};

export interface RemoteFetch {
  readonly transport: Transport;
  /** The most bytes this image may hold. */
  readonly bytesMax: number;
  /** Ends every fetch of the paste together. */
  readonly signal: AbortSignal;
}

/** The bytes at `address`, or undefined: any rule broken, any failure and any bound passed are all one answer. */
export async function fetchRemoteImage(address: string, fetch: RemoteFetch): Promise<Buffer | undefined> {
  const signal = AbortSignal.any([fetch.signal, AbortSignal.timeout(REMOTE_IMAGE_LIMITS.timeoutMs)]);
  let url = remoteImageURL(address);
  try {
    for (let hop = 0; hop <= REMOTE_IMAGE_LIMITS.redirectsMax && url !== undefined; hop += 1) {
      const response = await fetch.transport(url, signal);
      try {
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          const location = response.headers['location'];
          url = typeof location === 'string' ? remoteImageURL(location, url) : undefined;
          continue;
        }
        return response.status === 200 ? await readBody(response, fetch.bytesMax, signal) : undefined;
      } finally {
        response.close();
      }
    }
  } catch {
    // A refused lookup, a closed connection or the time running out: this image is not brought in.
    return undefined;
  }
  return undefined;
}

async function readBody(response: RemoteResponse, bytesMax: number, signal: AbortSignal): Promise<Buffer | undefined> {
  const encoding = response.headers['content-encoding'];
  const length = Number(response.headers['content-length'] ?? Number.NaN);
  // Nothing was asked to be compressed, so nothing is unpacked: a small answer cannot grow past the bound.
  if ((encoding !== undefined && encoding !== 'identity') || length > bytesMax) {
    return undefined;
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response.body) {
    assert(Buffer.isBuffer(chunk), 'A response body is bytes');
    total += chunk.length;
    if (total > bytesMax || signal.aborted) {
      return undefined;
    }
    chunks.push(chunk);
  }
  return Number.isFinite(length) && total !== length ? undefined : Buffer.concat(chunks, total);
}
