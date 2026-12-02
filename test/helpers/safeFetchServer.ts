// A local stand-in for "the internet" for safeFetch's suites: an HTTPS server on 127.0.0.1 with a certificate from a
// throwaway test CA (test/fixtures/safeFetch/certificates.json), and a safeFetch whose test seams resolve names from
// a table and dial every checked address to that server. No suite using it touches the network or a real service.
import * as fs from 'node:fs';
import type * as http from 'node:http';
import * as https from 'node:https';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { createTestSafeFetch, TEST_SEAMS_VARIABLE, type SafeFetchEvent, type TestSeamsInput } from '#dist/electron/lib/safeFetch/safeFetchTesting.js';

process.env[TEST_SEAMS_VARIABLE] = '1';

interface Certificates {
  readonly testCa: string;
  readonly leafCertificate: string;
  readonly leafKey: string;
  readonly selfSignedCertificate: string;
  readonly selfSignedKey: string;
}

function readCertificates(): Certificates {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.resolve('test/fixtures/safeFetch/certificates.json'), 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('certificates.json: expected an object');
  }
  const text = (name: string): string => {
    const value: unknown = Reflect.get(parsed, name);
    if (typeof value !== 'string') {
      throw new Error(`certificates.json: ${name} is missing`);
    }
    return value;
  };
  return {
    testCa: text('testCa'),
    leafCertificate: text('leafCertificate'),
    leafKey: text('leafKey'),
    selfSignedCertificate: text('selfSignedCertificate'),
    selfSignedKey: text('selfSignedKey'),
  };
}

export const CERTIFICATES = readCertificates();

/** Public addresses (outside every blocked range) that the dial seam sends to the local server. */
export const PUBLIC_IPV4 = '93.184.216.34';
export const PUBLIC_IPV6 = '2606:2800:220:1:248:1893:25c8:1946';

export interface SeenRequest {
  readonly url: string;
  readonly headers: http.IncomingHttpHeaders;
}

export interface TestServer {
  readonly port: number;
  readonly requests: SeenRequest[];
}

type Handler = (request: http.IncomingMessage, response: http.ServerResponse) => void;

/** An HTTPS server on 127.0.0.1, closed when the test ends. `selfSigned` serves a certificate the test CA never signed. */
export async function startTestServer(
  context: { after: (run: () => void | Promise<void>) => void },
  handler: Handler,
  options: { readonly certificate?: 'test-ca' | 'self-signed' } = {},
): Promise<TestServer> {
  const selfSigned = options.certificate === 'self-signed';
  const requests: SeenRequest[] = [];
  const server = https.createServer(
    {
      cert: selfSigned ? CERTIFICATES.selfSignedCertificate : CERTIFICATES.leafCertificate,
      key: selfSigned ? CERTIFICATES.selfSignedKey : CERTIFICATES.leafKey,
      maxHeaderSize: 256 * 1024,
    },
    (request, response) => {
      requests.push({ url: request.url ?? '', headers: request.headers });
      handler(request, response);
    },
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(
    () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  );
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('startTestServer: expected a TCP address');
  }
  return { port: (address satisfies AddressInfo).port, requests };
}

export interface TestFetchOptions {
  /** Name → addresses, or a function for answers that change between lookups. */
  readonly names?: Readonly<Record<string, readonly string[]>> | ((name: string, lookup: number) => readonly string[]);
  readonly loopbackAllowed?: boolean;
  readonly admission?: TestSeamsInput['admission'];
  readonly now?: () => number;
}

/** A safeFetch whose every dial lands on `port` on 127.0.0.1, with what it resolved, dialled and logged. */
export function testFetch(port: number, options: TestFetchOptions = {}) {
  const lookups: string[] = [];
  const dialled: string[] = [];
  const events: SafeFetchEvent[] = [];
  const answer = (name: string): readonly string[] => {
    const names = options.names ?? { 'data.example.com': [PUBLIC_IPV4] };
    if (typeof names === 'function') {
      return names(name, lookups.filter((seen) => seen === name).length);
    }
    return names[name] ?? [];
  };
  const fetcher = createTestSafeFetch({
    resolve: async (name) => {
      const addresses = answer(name);
      lookups.push(name);
      if (addresses.length === 0) {
        throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' });
      }
      return addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
    },
    dial: (address, dialledPort) => {
      dialled.push(address);
      // Loopback stays loopback (a developer's local server); everything else is "the internet", served locally.
      return address === '127.0.0.1' || address === '::1' ? { host: address, port: dialledPort } : { host: '127.0.0.1', port };
    },
    ca: CERTIFICATES.testCa,
    log: (event) => events.push(event),
    ...(options.loopbackAllowed === undefined ? {} : { loopbackAllowed: options.loopbackAllowed }),
    ...(options.admission === undefined ? {} : { admission: options.admission }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  return { fetcher, lookups, dialled, events };
}
