// A local stand-in for Google Sheets and a CSV host, for the sheet source suites: an HTTPS server on 127.0.0.1 whose
// certificate (test/fixtures/cmsSources/sheetCertificates.json, from a throwaway CA) names docs.google.com,
// *.googleusercontent.com and *.example.com, so links keep their real shapes. Stacki's side reaches it through
// safeFetch's test seams (names resolve to a public address, every dial lands here); a site's generated loader reaches
// it in a child Node process through `NODE_EXTRA_CA_CERTS` and a preload that answers those names with 127.0.0.1.
// Nothing here touches the network or a real service.
import * as fs from 'node:fs';
import type * as http from 'node:http';
import * as https from 'node:https';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { stopAllServicesSettled } from '#dist/electron/content/contentConfig.js';
import { createTestSafeFetch, TEST_SEAMS_VARIABLE } from '#dist/electron/lib/safeFetch/safeFetchTesting.js';
import { longTemporaryFolder } from './longTemporaryFolder.ts';
import { removeFolder } from './removeFolder.ts';

process.env[TEST_SEAMS_VARIABLE] = '1';

interface SheetCertificates {
  readonly testCa: string;
  readonly leafCertificate: string;
  readonly leafKey: string;
}

function readCertificates(): SheetCertificates {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.resolve('test/fixtures/cmsSources/sheetCertificates.json'), 'utf8'));
  const text = (name: string): string => {
    const value: unknown = Reflect.get(Object(parsed), name);
    if (typeof value !== 'string') {
      throw new Error(`sheetCertificates.json: ${name} is missing`);
    }
    return value;
  };
  return { testCa: text('testCa'), leafCertificate: text('leafCertificate'), leafKey: text('leafKey') };
}

export const SHEET_CERTIFICATES = readCertificates();

/** A public address (outside every blocked range) that the dial seam sends to the local server. */
const PUBLIC_IPV4 = '93.184.216.34';

/** The names the server answers for. */
export const SHEET_HOSTS = /(^|\.)(docs\.google\.com|googleusercontent\.com|example\.com)$/;

export interface SheetServer {
  readonly port: number;
  readonly requests: { readonly host: string; readonly url: string; readonly headers: http.IncomingHttpHeaders }[];
}

type Handler = (request: http.IncomingMessage, response: http.ServerResponse) => void;

/** The HTTPS server, closed when the test ends. */
export async function startSheetServer(context: { after: (run: () => void | Promise<void>) => void }, handler: Handler): Promise<SheetServer> {
  const requests: SheetServer['requests'][number][] = [];
  const server = https.createServer({ cert: SHEET_CERTIFICATES.leafCertificate, key: SHEET_CERTIFICATES.leafKey }, (request, response) => {
    requests.push({ host: String(request.headers.host ?? ''), url: request.url ?? '', headers: request.headers });
    handler(request, response);
  });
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
    throw new Error('startSheetServer: expected a TCP address');
  }
  return { port: (address satisfies AddressInfo).port, requests };
}

/** A safeFetch that resolves the server's names to a public address (or a private one, by name) and dials the server. */
export function sheetFetch(port: number, options: { readonly privateNames?: readonly string[] } = {}) {
  return createTestSafeFetch({
    resolve: async (name) => {
      if (!SHEET_HOSTS.test(name)) {
        throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${name}`), { code: 'ENOTFOUND' });
      }
      // A name that answers with a private address: DNS pointing a public-looking name inward.
      return [{ address: (options.privateNames ?? []).includes(name) ? '10.0.0.7' : PUBLIC_IPV4, family: 4 }];
    },
    dial: () => ({ host: '127.0.0.1', port }),
    ca: SHEET_CERTIFICATES.testCa,
  });
}

/**
 * The environment a child Node (a real `astro build`) needs to reach the server under the real names and ports: the
 * test CA through NODE_EXTRA_CA_CERTS, and a preload that answers the server's names with 127.0.0.1, sends their TLS
 * connections to the server's port (fetch connects through `tls.connect`), and refuses every other name and TLS
 * connection, so a child never reaches the network even by mistake. Files go in `folder`.
 */
export function childNetwork(folder: string, port: number): Record<string, string> {
  const ca = path.join(folder, 'sheet-test-ca.pem');
  fs.writeFileSync(ca, SHEET_CERTIFICATES.testCa);
  const preload = path.join(folder, 'sheet-test-hosts.mjs');
  fs.writeFileSync(
    preload,
    [
      "import dns from 'node:dns';",
      "import tls from 'node:tls';",
      `const local = ${SHEET_HOSTS.toString()};`,
      `const port = ${port};`,
      'dns.lookup = function patchedLookup(host, options, callback) {',
      "  const done = typeof options === 'function' ? options : callback;",
      "  const all = typeof options === 'object' && options !== null && options.all === true;",
      "  if (local.test(host) || host === 'localhost') {",
      "    process.nextTick(() => (all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)));",
      '    return;',
      '  }',
      // Every other name fails: a test build never reaches the network, even by mistake.
      "  process.nextTick(() => done(Object.assign(new Error('getaddrinfo ENOTFOUND ' + host + ' (test network)'), { code: 'ENOTFOUND' })));",
      '};',
      'const connect = tls.connect;',
      'tls.connect = function patchedConnect(...args) {',
      "  const options = args.find((argument) => typeof argument === 'object' && argument !== null);",
      "  const name = options === undefined ? '' : String(options.servername ?? options.host ?? '');",
      '  if (!local.test(name)) {',
      "    throw new Error('The test network reaches only the local sheet server, not ' + name + '.');",
      '  }',
      '  options.port = port;',
      "  options.host = '127.0.0.1';",
      '  return connect.apply(this, args);',
      '};',
      '',
    ].join('\n'),
  );
  return { NODE_EXTRA_CA_CERTS: ca, NODE_OPTIONS: preloadImportFlag(preload) };
}

/**
 * The `--import` flag that preloads `file` in a child Node. Why a file URL: `--import` takes an ESM specifier, and on
 * Windows an absolute path such as `C:\Users\...\hosts.mjs` reads as a URL whose scheme is `c:`, which Node refuses
 * (ERR_UNSUPPORTED_ESM_URL_SCHEME) before the child runs a line. A file URL is also free of spaces, so NODE_OPTIONS
 * needs no quoting. `windows` names the path style, for a test of Windows paths on any system.
 */
export function preloadImportFlag(file: string, options: { readonly windows: boolean } = { windows: process.platform === 'win32' }): string {
  const style = options.windows ? path.win32 : path.posix;
  if (!style.isAbsolute(file)) {
    throw new Error(`preloadImportFlag: expected an absolute path, got ${file}`);
  }
  const url = pathToFileURL(file, { windows: options.windows });
  if (url.protocol !== 'file:') {
    throw new Error(`preloadImportFlag: expected a file URL, got ${url.href}`);
  }
  return `--import=${url.href}`;
}

/**
 * A temporary folder, removed when the test ends. Stacki's content config runners are stopped first, and waited for:
 * a runner works in its project folder, and Windows refuses to remove a folder a live process works in (EBUSY).
 */
export function scratchFolder(context: { after: (run: () => Promise<void>) => void }, prefix: string): string {
  const folder = longTemporaryFolder(prefix);
  context.after(async () => {
    const settled = await stopAllServicesSettled();
    if (settled !== 'exited') {
      throw new Error(`scratchFolder: the content config runners did not exit before ${folder} was removed`);
    }
    removeFolder(folder);
  });
  return folder;
}
