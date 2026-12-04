// Goal: online search and previews reach only Fontsource's two hosts, through safeFetch, with every reply bounded
// and checked: a good catalog is parsed and kept (and reused offline with its date), what the person types is
// never sent, and an oversize, redirected, wrongly typed, slow, damaged or non-font reply is refused with the
// right plain error. Method: a local HTTPS server stands in for api.fontsource.org and cdn.jsdelivr.net (a
// throwaway test CA in test/fixtures/fonts/certificates.json, names resolved by safeFetch's test seams), serving
// the stored Fontsource reply in test/fixtures/fonts/fontsourceCatalog.json. Nothing here reaches the network.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as https from 'node:https';
import type * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { createTestSafeFetch, TEST_SEAMS_VARIABLE } from '#dist/electron/lib/safeFetch/safeFetchTesting.js';
import { createOnlineFonts } from '#dist/electron/project/fonts/fontOnline.js';
import { inProcessFontReader } from '#dist/electron/project/fonts/fontReader.js';
import { searchCatalog } from '#dist/shared/properties/fonts/fontCatalog.js';
import { woff, woff2 } from '../../../helpers/fontFiles.ts';

process.env[TEST_SEAMS_VARIABLE] = '1';

function readCertificates(): { readonly testCa: string; readonly leafCertificate: string; readonly leafKey: string } {
  const parsed: unknown = JSON.parse(fs.readFileSync(path.resolve('test/fixtures/fonts/certificates.json'), 'utf8'));
  const field = (name: string): string => {
    const value: unknown = typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, name) : undefined;
    assert.ok(typeof value === 'string', `certificates.json: ${name}`);
    return value;
  };
  return { testCa: field('testCa'), leafCertificate: field('leafCertificate'), leafKey: field('leafKey') };
}

const CERTIFICATES = readCertificates();
const CATALOG = fs.readFileSync(path.resolve('test/fixtures/fonts/fontsourceCatalog.json'));
const PUBLIC = '93.184.216.34';

type Handler = (request: http.IncomingMessage, response: http.ServerResponse) => void;

async function fontsource(context: { after: (run: () => Promise<void>) => void }, handler: Handler) {
  const requests: { readonly host: string; readonly url: string; readonly cookie: string | undefined }[] = [];
  const server = https.createServer({ cert: CERTIFICATES.leafCertificate, key: CERTIFICATES.leafKey }, (request, response) => {
    requests.push({ host: request.headers.host ?? '', url: request.url ?? '', cookie: request.headers.cookie });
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
  assert.ok(address !== null && typeof address === 'object');
  const port = (address satisfies AddressInfo).port;
  const fetch = createTestSafeFetch({
    resolve: (name) => Promise.resolve(['api.fontsource.org', 'cdn.jsdelivr.net', 'evil.example.org'].includes(name) ? [{ address: PUBLIC, family: 4 }] : []),
    dial: () => ({ host: '127.0.0.1', port }),
    ca: CERTIFICATES.testCa,
  });
  return { fetch, requests };
}

function online(
  fetch: ReturnType<typeof createTestSafeFetch>,
  options: { readonly cacheFile?: string; readonly now?: () => number; readonly timeoutMs?: number } = {},
) {
  return createOnlineFonts({
    fetch,
    reader: inProcessFontReader,
    cacheFile: options.cacheFile,
    now: options.now ?? (() => 1_000_000),
    timeoutMs: options.timeoutMs ?? 5_000,
  });
}

function cacheFile(): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-catalog-')), 'font-catalog.json');
}

test('the catalog is downloaded once from the fixed endpoint, searched locally, and kept on disk', async (context) => {
  const { fetch, requests } = await fontsource(context, (request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(CATALOG);
  });
  const file = cacheFile();
  const fonts = online(fetch, { cacheFile: file });
  const first = await fonts.catalog();
  assert.ok(first.ok);
  assert.equal(first.value.families.length, 6);
  assert.deepEqual(
    searchCatalog(first.value.families, 'inter', 'all').map((family) => family.family),
    ['Inter', 'Inter Tight'],
  );
  assert.deepEqual(
    searchCatalog(first.value.families, 'sans', 'google').map((family) => family.family),
    ['Instrument Sans'],
  );
  const again = await fonts.catalog();
  assert.ok(again.ok);
  assert.equal(requests.length, 1, 'a fresh list is not downloaded twice');
  assert.deepEqual(requests[0], { host: 'api.fontsource.org', url: '/v1/fonts', cookie: undefined });
  // A new run reads the kept list without the network.
  const offline = online(createTestSafeFetch({ resolve: () => Promise.resolve([]), dial: () => ({ host: '127.0.0.1', port: 1 }), ca: undefined }), {
    cacheFile: file,
  });
  const kept = await offline.catalog();
  assert.ok(kept.ok);
  assert.equal(kept.value.fetchedMs, 1_000_000);
});

test('an old list is still offered when a new one cannot be downloaded, and none is an error', async (context) => {
  let up = true;
  const { fetch } = await fontsource(context, (request, response) => {
    if (up) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(CATALOG);
    } else {
      response.writeHead(503);
      response.end();
    }
  });
  let now = 1_000;
  const fonts = online(fetch, { now: () => now });
  assert.ok((await fonts.catalog()).ok);
  up = false;
  now += 25 * 60 * 60 * 1000;
  const stale = await fonts.catalog();
  assert.ok(stale.ok);
  assert.equal(stale.value.fetchedMs, 1_000);
  const none = await online(fetch).catalog();
  assert.deepEqual(none, { ok: false, error: { code: 'online-unexpected' } });
});

test('oversize, redirected, wrongly typed, malformed and slow catalogs are refused', async (context) => {
  const cases: readonly { readonly name: string; readonly handler: Handler; readonly code: string; readonly timeoutMs?: number }[] = [
    {
      name: 'oversize',
      handler: (request, response) => {
        response.writeHead(200, { 'content-type': 'application/json', 'content-length': String(7 * 1024 * 1024) });
        response.end();
      },
      code: 'online-unexpected',
    },
    {
      name: 'redirect',
      handler: (request, response) => {
        response.writeHead(302, { location: 'https://evil.example.org/v1/fonts' });
        response.end();
      },
      code: 'online-unexpected',
    },
    {
      name: 'web page',
      handler: (request, response) => {
        response.writeHead(200, { 'content-type': 'text/html' });
        response.end('<!doctype html><title>Sign in</title>');
      },
      code: 'online-unexpected',
    },
    {
      name: 'not a list',
      handler: (request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{"fonts": []}');
      },
      code: 'online-unexpected',
    },
    {
      name: 'mostly odd entries',
      handler: (request, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        const catalog: unknown = JSON.parse(CATALOG.toString());
        response.end(JSON.stringify([{ id: 'a' }, { id: 'b' }, Array.isArray(catalog) ? catalog.at(0) : undefined]));
      },
      code: 'online-unexpected',
    },
    {
      name: 'slow',
      handler: () => undefined,
      code: 'online-unreachable',
      timeoutMs: 1_000,
    },
  ];
  for (const each of cases) {
    const { fetch, requests } = await fontsource(context, each.handler);
    const result = await online(fetch, each.timeoutMs === undefined ? {} : { timeoutMs: each.timeoutMs }).catalog();
    assert.deepEqual(result, { ok: false, error: { code: each.code } }, each.name);
    assert.ok(
      requests.every((request) => request.host !== 'evil.example.org'),
      `${each.name}: a redirect is never followed`,
    );
  }
});

test('a preview downloads one WOFF2 face from the fixed CDN path, checked to be a font', async (context) => {
  const good = woff2({ family: 'Inter', weight: 700 });
  const { fetch, requests } = await fontsource(context, (request, response) => {
    if (request.url === '/fontsource/fonts/inter@latest/latin-700-normal.woff2') {
      response.writeHead(200, { 'content-type': 'font/woff2' });
      response.end(good);
      return;
    }
    if (request.url?.includes('fake')) {
      response.writeHead(200, { 'content-type': 'font/woff2' });
      // Starts like WOFF2, then is nothing a reader accepts.
      response.end(Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(200, 7)]));
      return;
    }
    if (request.url?.includes('woff-only')) {
      response.writeHead(200, { 'content-type': 'font/woff' });
      response.end(woff({ family: 'Old' }));
      return;
    }
    if (request.url?.includes('huge')) {
      response.writeHead(200, { 'content-type': 'font/woff2' });
      response.end(Buffer.concat([good, Buffer.alloc(1024 * 1024 + 1)]));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const fonts = online(fetch);
  const preview = await fonts.preview({ kind: 'fontsource', id: 'inter', subset: 'latin', weight: 700, style: 'normal' });
  assert.ok(preview.ok);
  assert.deepEqual(Buffer.from(preview.value.bytes), good);
  assert.deepEqual(requests.at(-1), { host: 'cdn.jsdelivr.net', url: '/fontsource/fonts/inter@latest/latin-700-normal.woff2', cookie: undefined });
  const kept = await fonts.preview({ kind: 'fontsource', id: 'inter', subset: 'latin', weight: 700, style: 'normal' });
  assert.ok(kept.ok);
  assert.equal(requests.length, 1, 'a preview is downloaded once');
  assert.deepEqual(await fonts.preview({ kind: 'fontsource', id: 'fake', subset: 'latin', weight: 400, style: 'normal' }), {
    ok: false,
    error: { code: 'online-unexpected' },
  });
  assert.deepEqual(await fonts.preview({ kind: 'fontsource', id: 'woff-only', subset: 'latin', weight: 400, style: 'normal' }), {
    ok: false,
    error: { code: 'online-unexpected' },
  });
  assert.deepEqual(await fonts.preview({ kind: 'fontsource', id: 'huge', subset: 'latin', weight: 400, style: 'normal' }), {
    ok: false,
    error: { code: 'online-unexpected' },
  });
  assert.deepEqual(await fonts.preview({ kind: 'fontsource', id: 'missing', subset: 'latin', weight: 400, style: 'normal' }), {
    ok: false,
    error: { code: 'not-found' },
  });
  assert.ok(requests.every((request) => request.host === 'cdn.jsdelivr.net' && request.cookie === undefined));
});
