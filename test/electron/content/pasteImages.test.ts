// Goal: the images of a paste are saved into the project only when they are what they claim: real raster images, fetched
// over https from the public internet within bounds, under names that take no other file's place. Pasted content is
// hostile: no address of this computer or its network is ever connected to, at the first address or after a redirect;
// links with credentials, wrong content types, oversized or slow replies bring nothing; a paste's fetches are bounded.
// Method: hosted images go through safeFetch built with its test seams (test/helpers/safeFetchServer.ts): names resolve
// from a table, and every checked public address is dialled to one local HTTPS server whose request log is the hit
// counter, so "never requested" is asserted, not assumed. No network. Saving runs in a temporary project folder through
// Desktop's own store. The address rules themselves are safeFetch's and are tested exhaustively in its own suite.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type * as http from 'node:http';
import { test, type TestContext } from 'node:test';
import * as zlib from 'node:zlib';
import { importPasteImages, PASTE_STORE_LIMITS, pasteImageFolder } from '#dist/electron/lib/pasteImages/importImages.js';
import { rasterKind } from '#dist/electron/lib/pasteImages/rasterImage.js';
import { fetchRemoteImage } from '#dist/electron/lib/pasteImages/remoteImage.js';
import { SAFE_FETCH_LIMITS } from '#dist/electron/lib/safeFetch/safeFetchLimits.js';
import type { SafeFetch } from '#dist/electron/lib/safeFetch/safeFetcher.js';
import { projectPasteImageStore } from '#dist/electron/project/pasteImageStore.js';
import {
  PASTE_IMPORT_LIMITS,
  parsePasteImportImages,
  parsePasteImportRequest,
  parsePasteImportResults,
  pasteImageStem,
  type PasteImportImage,
} from '#dist/shared/properties/pasteImport.js';
import { parseCanvasTextEvent, parseRichImageReply } from '#dist/shared/properties/canvasText.js';
import { PUBLIC_IPV4, startTestServer, testFetch } from '../../helpers/safeFetchServer.ts';
import { ownValue } from '../../helpers/allowlist.js';

function png(shade: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, shade, shade, 0, shade, shade]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = png(40);
const OTHER = png(200);

test('an image is told by its bytes: rasters only, whole ones only, never SVG', () => {
  assert.equal(rasterKind(PNG), 'png');
  assert.equal(rasterKind(PNG.subarray(0, PNG.length - 12)), undefined, 'cut short');
  assert.equal(rasterKind(Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;\x00', 'latin1')), 'gif');
  assert.equal(rasterKind(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'.padEnd(200))), undefined);
  assert.equal(rasterKind(Buffer.from('<!doctype html><script>alert(1)</script>'.padEnd(200))), undefined);
  assert.equal(rasterKind(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)])), undefined, 'a JPEG with no frame');
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03]), Buffer.alloc(20)]);
  assert.equal(rasterKind(jpeg), 'jpg');
});

// The local stand-in for the internet: every public name below is dialled to one HTTPS server on 127.0.0.1, whose
// request log is the hit counter. Private names resolve to private addresses and must never be dialled.
const NAMES: Readonly<Record<string, readonly string[]>> = {
  'img.example.com': [PUBLIC_IPV4],
  'cdn.example.net': [PUBLIC_IPV4],
  'private.example.com': ['10.0.0.5'],
  'rebind.example.com': [PUBLIC_IPV4, '127.0.0.1'],
  'metadata.example.com': ['169.254.169.254'],
};

type Route = (response: http.ServerResponse) => void;

const serve =
  (type: string | undefined, body: Buffer): Route =>
  (response) => {
    response.writeHead(200, type === undefined ? {} : { 'content-type': type });
    response.end(body);
  };

const redirect =
  (location: string): Route =>
  (response) => {
    response.writeHead(302, { location });
    response.end();
  };

async function imageServer(context: TestContext, routes: Readonly<Record<string, Route>>) {
  const server = await startTestServer(context, (request, response) => {
    const route = ownValue(routes, request.url ?? '');
    if (route === undefined) {
      response.writeHead(404);
      response.end();
    } else {
      route(response);
    }
  });
  return { server, ...testFetch(server.port, { names: NAMES }) };
}

const fetchWith = (fetch: SafeFetch, address: string, bytesMax = 10_000, timeoutMs: number = SAFE_FETCH_LIMITS.totalTimeoutMs) =>
  fetchRemoteImage(address, { fetch, bytesMax, timeoutMs });

test('a public https image is fetched through safeFetch, with no credentials, cookies or referrer', async (context) => {
  const { server, fetcher } = await imageServer(context, { '/a.png': serve('image/png', PNG) });
  assert.deepEqual(await fetchWith(fetcher, 'https://img.example.com/a.png'), PNG);
  assert.equal(server.requests.length, 1);
  const headers = server.requests[0]?.headers ?? {};
  assert.match(String(headers['accept']), /^image\//);
  for (const name of ['cookie', 'authorization', 'referer', 'origin']) {
    assert.equal(headers[name], undefined, name);
  }
});

test('private, metadata and local image addresses in a paste are never requested', async (context) => {
  const { server, fetcher, dialled } = await imageServer(context, { '/a.png': serve('image/png', PNG) });
  for (const address of [
    'https://127.0.0.1/a.png',
    'https://2130706433/a.png',
    'https://0x7f.1/a.png',
    'https://[::1]/a.png',
    'https://[::ffff:10.0.0.1]/a.png',
    'https://localhost/a.png',
    'https://app.localhost/a.png',
    'https://printer.local/a.png',
    'https://intranet/a.png',
    'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/computeMetadata/v1',
    'https://metadata.example.com/a.png',
    'https://private.example.com/a.png',
    'https://rebind.example.com/a.png',
    'https://img.example.com:22/a.png',
    'http://img.example.com/a.png',
    'file:///etc/passwd',
    'data:image/png;base64,AA',
    '/etc/passwd',
  ]) {
    assert.equal(await fetchWith(fetcher, address), undefined, address);
  }
  assert.equal(server.requests.length, 0, 'the server was never reached');
  assert.deepEqual(dialled, [], 'no address was ever connected to');
});

test('an image address with credentials is refused before any lookup or request', async (context) => {
  const { server, fetcher, lookups } = await imageServer(context, { '/a.png': serve('image/png', PNG) });
  for (const address of [
    'https://user:secret@img.example.com/a.png',
    'https://user@img.example.com/a.png',
    'https://img.example.com@private.example.com/a.png',
  ]) {
    assert.equal(await fetchWith(fetcher, address), undefined, address);
  }
  assert.deepEqual(lookups, []);
  assert.equal(server.requests.length, 0);
});

test('every redirect is checked again: to a private address, http or a file, nothing more is requested', async (context) => {
  const { server, fetcher } = await imageServer(context, {
    '/moved': redirect('https://cdn.example.net/b.png'),
    '/b.png': serve('image/png', PNG),
    '/to-private': redirect('https://private.example.com/a.png'),
    '/to-metadata': redirect('https://169.254.169.254/latest/meta-data'),
    '/to-loopback': redirect('https://127.0.0.1/a.png'),
    '/to-http': redirect('http://cdn.example.net/b.png'),
    '/to-file': redirect('file:///etc/passwd'),
    '/loop': redirect('/loop'),
  });
  assert.deepEqual(await fetchWith(fetcher, 'https://img.example.com/moved'), PNG, 'a public redirect is followed');
  for (const name of ['to-private', 'to-metadata', 'to-loopback', 'to-http', 'to-file']) {
    server.requests.length = 0;
    assert.equal(await fetchWith(fetcher, `https://img.example.com/${name}`), undefined, name);
    assert.deepEqual(
      server.requests.map((request) => request.url),
      [`/${name}`],
      `${name} is never followed`,
    );
  }
  server.requests.length = 0;
  assert.equal(await fetchWith(fetcher, 'https://img.example.com/loop'), undefined);
  assert.equal(server.requests.length, SAFE_FETCH_LIMITS.redirectsMax + 1, 'redirects are bounded');
});

test('only an image of the type it claims is taken: wrong, missing or HTML types bring nothing', async (context) => {
  const page = Buffer.from('<!doctype html><title>Sign in</title>'.padEnd(200));
  const { fetcher } = await imageServer(context, {
    '/png': serve('image/png', PNG),
    '/html': serve('text/html', PNG),
    '/octet': serve('application/octet-stream', PNG),
    '/untyped': serve(undefined, PNG),
    '/page': serve('image/png', page),
    '/jpeg-claim': serve('image/jpeg', PNG),
  });
  assert.deepEqual(await fetchWith(fetcher, 'https://img.example.com/png'), PNG);
  for (const name of ['html', 'octet', 'untyped', 'page', 'jpeg-claim']) {
    assert.equal(await fetchWith(fetcher, `https://img.example.com/${name}`), undefined, name);
  }
});

test('an SVG with script is never saved, whatever type it is served as', async (context) => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>');
  const { fetcher } = await imageServer(context, { '/a.svg': serve('image/svg+xml', svg), '/b.png': serve('image/png', svg) });
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const results = await importPasteImages(
    [
      { token: 'a', name: 'a', source: { kind: 'url', url: 'https://img.example.com/a.svg' } },
      { token: 'b', name: 'b', source: { kind: 'url', url: 'https://img.example.com/b.png' } },
      { token: 'c', name: 'c', source: bytes(svg) },
    ],
    { store: projectPasteImageStore(root, 'optimized', () => undefined), fetch: fetcher, report: () => undefined },
  );
  assert.deepEqual(
    results.map((result) => result.path),
    [undefined, undefined, undefined],
  );
  assert.deepEqual(fs.readdirSync(path.join(root, 'src/assets')), []);
});

test('size: a declared or streamed body past the bound brings nothing, and a paste never asks past safeFetch’s', async (context) => {
  const large = Buffer.concat([PNG, Buffer.alloc(SAFE_FETCH_LIMITS.bodyBytesMax)]);
  const { fetcher } = await imageServer(context, {
    '/declared': serve('image/png', Buffer.concat([PNG, Buffer.alloc(2_000)])),
    '/streamed': (response) => {
      response.writeHead(200, { 'content-type': 'image/png' });
      response.write(PNG);
      response.end(Buffer.alloc(2_000));
    },
    '/large': serve('image/png', large),
  });
  assert.equal(await fetchWith(fetcher, 'https://img.example.com/declared', 1_000), undefined);
  assert.equal(await fetchWith(fetcher, 'https://img.example.com/streamed', 1_000), undefined);
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const results = await importPasteImages([{ token: 'a', name: 'a', source: { kind: 'url', url: 'https://img.example.com/large' } }], {
    store: projectPasteImageStore(root, 'optimized', () => undefined),
    fetch: fetcher,
    report: () => undefined,
  });
  assert.equal(results[0]?.path, undefined, 'over safeFetch’s body bound');
  await assert.rejects(fetchRemoteImage('https://img.example.com/a.png', { fetch: fetcher, bytesMax: SAFE_FETCH_LIMITS.bodyBytesMax + 1, timeoutMs: 5_000 }), {
    message: /within safeFetch/,
  });
});

test('a server that never answers ends at the image’s deadline and brings nothing', async (context) => {
  const { fetcher } = await imageServer(context, { '/silent': () => undefined });
  const started = performance.now();
  assert.equal(await fetchWith(fetcher, 'https://img.example.com/silent', 10_000, SAFE_FETCH_LIMITS.totalTimeoutMsMin), undefined);
  assert.ok(performance.now() - started < SAFE_FETCH_LIMITS.totalTimeoutMs, 'it stopped at its own deadline, not safeFetch’s');
  await assert.rejects(fetchWith(fetcher, 'https://img.example.com/silent', 10_000, SAFE_FETCH_LIMITS.totalTimeoutMsMin - 1), {
    message: /safeFetch’s minimum/,
  });
});

test('a paste holds at most imagesMax images and fetches no more than fetchesAtOnceMax at once', async (context) => {
  assert.equal(PASTE_IMPORT_LIMITS.imagesMax, 30);
  assert.equal(PASTE_STORE_LIMITS.fetchesAtOnceMax, 4);
  assert.ok(PASTE_STORE_LIMITS.fetchesAtOnceMax <= SAFE_FETCH_LIMITS.inFlightPerHostMax);
  // Replies are held until a full round of fetches is waiting (or the last one arrives), so the most in flight at once
  // is what the paste allowed, never what the server happened to finish first.
  const held: http.ServerResponse[] = [];
  let seen = 0;
  let inFlightMax = 0;
  const { fetcher } = await imageServer(
    context,
    Object.fromEntries(
      Array.from({ length: PASTE_IMPORT_LIMITS.imagesMax }, (_, index) => [
        `/${index}.png`,
        (response: http.ServerResponse) => {
          seen += 1;
          held.push(response);
          inFlightMax = Math.max(inFlightMax, held.length);
          if (held.length === PASTE_STORE_LIMITS.fetchesAtOnceMax || seen === PASTE_IMPORT_LIMITS.imagesMax) {
            for (const waiting of held.splice(0)) {
              serve('image/png', PNG)(waiting);
            }
          }
        },
      ]),
    ),
  );
  const images: PasteImportImage[] = Array.from({ length: PASTE_IMPORT_LIMITS.imagesMax }, (_, index) => ({
    token: `t-${index}`,
    name: 'many',
    source: { kind: 'url', url: `https://img.example.com/${index}.png` },
  }));
  const root = project();
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const host = { store: projectPasteImageStore(root, 'optimized', () => undefined), fetch: fetcher, report: () => undefined };
  const results = await importPasteImages(images, host);
  assert.equal(seen, PASTE_IMPORT_LIMITS.imagesMax);
  assert.ok(inFlightMax <= PASTE_STORE_LIMITS.fetchesAtOnceMax, `at most ${PASTE_STORE_LIMITS.fetchesAtOnceMax} at once, saw ${inFlightMax}`);
  assert.ok(
    results.every((result) => result.path === 'src/assets/many.png'),
    'the same picture is one file',
  );
  const oneMore: PasteImportImage = { token: 'one-more', name: 'many', source: { kind: 'url', url: 'https://img.example.com/0.png' } };
  await assert.rejects(importPasteImages([...images, oneMore], host), { message: /bounded number of images/ });
});

function project(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-paste-images-'));
  fs.mkdirSync(path.join(root, 'src', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'public'));
  return root;
}

const bytes = (data: Buffer) => ({ kind: 'bytes', base64: data.toString('base64') }) as const;

test('images are saved under safe names, never over a file, the same picture once, and non-images not at all', async (context) => {
  const { fetcher } = await imageServer(context, { '/a': serve('image/png', Buffer.from('<html>not an image</html>'.padEnd(80))) });
  const root = project();
  fs.writeFileSync(path.join(root, 'src/assets/team-photo.png'), 'the author’s own');
  const results = await importPasteImages(
    [
      { token: 'a', name: '../../Team Photo!.PNG', source: bytes(PNG) },
      { token: 'b', name: 'again', source: bytes(PNG) },
      { token: 'c', name: 'con', source: bytes(OTHER) },
      { token: 'd', name: 'vector', source: bytes(Buffer.from('<svg onload="x()"/>'.padEnd(100))) },
      { token: 'e', name: 'remote', source: { kind: 'url', url: 'https://img.example.com/a' } },
      { token: 'f', name: 'inside', source: { kind: 'url', url: 'https://127.0.0.1/a.png' } },
    ],
    {
      store: projectPasteImageStore(root, 'optimized', () => undefined),
      fetch: fetcher,
      report: () => undefined,
    },
  );
  assert.deepEqual(
    results.map((result) => result.path),
    ['src/assets/team-photo-1.png', 'src/assets/team-photo-1.png', 'src/assets/image-con.png', undefined, undefined, undefined],
  );
  assert.equal(fs.readFileSync(path.join(root, 'src/assets/team-photo.png'), 'utf8'), 'the author’s own');
  assert.deepEqual(fs.readFileSync(path.join(root, 'src/assets/team-photo-1.png')), PNG);
  assert.deepEqual(fs.readdirSync(path.join(root, 'src/assets')).sort(), ['image-con.png', 'team-photo-1.png', 'team-photo.png']);
  fs.rmSync(root, { recursive: true, force: true });
});

test('raw HTML images go to public/; a folder that links out of the project takes nothing', async () => {
  const root = project();
  const served = await projectPasteImageStore(root, 'served', () => undefined).save(['a.png'], PNG);
  assert.equal(served, 'public/a.png');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-paste-outside-'));
  fs.rmSync(path.join(root, 'src/assets'), { recursive: true });
  fs.symlinkSync(outside, path.join(root, 'src/assets'), 'junction');
  await assert.rejects(projectPasteImageStore(root, 'optimized', () => undefined).save(['a.png'], PNG));
  assert.deepEqual(fs.readdirSync(outside), []);
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

test('the folder follows the project’s asset folders', () => {
  assert.equal(pasteImageFolder('optimized', ['public', 'src']), 'src/assets');
  assert.equal(pasteImageFolder('served', ['public', 'src']), 'public');
  assert.equal(pasteImageFolder('optimized', ['public', 'src/images']), 'src/images');
  assert.equal(pasteImageFolder('optimized', ['public/media']), 'public/media');
  assert.equal(pasteImageFolder('served', ['src/assets']), undefined);
});

test('names are plain, bounded and safe on every system', () => {
  assert.equal(pasteImageStem('Café  Menu (final).jpeg'), 'cafe-menu-final');
  assert.equal(pasteImageStem('../../etc/passwd'), 'etc-passwd');
  assert.equal(pasteImageStem('写真'), 'pasted-image');
  assert.equal(pasteImageStem('LPT1'), 'image-lpt1');
  assert.ok(pasteImageStem('a'.repeat(500)).length <= PASTE_IMPORT_LIMITS.stemCharsMax);
});

test('the request is parsed and bounded: no paths, no other schemes, no more than a paste holds', () => {
  const image = { token: 't-1', name: 'a', source: { kind: 'bytes', base64: 'AAAA' } };
  assert.equal(parsePasteImportRequest({ use: 'served', images: [image] }).images.length, 1);
  for (const bad of [
    [],
    [image, image],
    Array.from({ length: PASTE_IMPORT_LIMITS.imagesMax + 1 }, (_, index) => ({ ...image, token: `t-${index}` })),
    [{ ...image, token: '../x' }],
    [{ ...image, name: 'a'.repeat(PASTE_IMPORT_LIMITS.nameCharsMax + 1) }],
    [{ ...image, source: { kind: 'url', url: 'file:///etc/passwd' } }],
    [{ ...image, source: { kind: 'url', url: 'http://example.com/a.png' } }],
    [{ ...image, source: { kind: 'path', path: '/etc/passwd' } }],
    [{ ...image, source: { kind: 'bytes', base64: '../etc' } }],
    [{ ...image, source: { kind: 'bytes', base64: 'A'.repeat(30_000_000) } }],
  ]) {
    assert.throws(() => parsePasteImportImages(bad));
  }
  assert.throws(() => parsePasteImportRequest({ use: 'anywhere', images: [image] }));
  assert.throws(() => parsePasteImportResults({ results: [{ token: 'a', path: '../../x.png' }] }));
  assert.throws(() => parsePasteImportResults({ results: [{ token: 'a', path: '/etc/passwd' }] }));
});

test('the canvas messages of a paste are parsed: images going to the host, rooted addresses coming back', () => {
  const edit = { id: 'e', file: 'src/pages/index.astro', root: '0.1', breaks: 'rich' };
  const event = parseCanvasTextEvent({ type: 'avb:rich-images', session: 's', edit, images: [], dropped: 2 });
  assert.equal(event?.type, 'avb:rich-images');
  assert.throws(() => parseCanvasTextEvent({ type: 'avb:rich-images', session: 's', edit, images: [{ token: 'a' }], dropped: 0 }));
  assert.throws(() => parseCanvasTextEvent({ type: 'avb:rich-images', session: 's', edit, images: [], dropped: -1 }));
  assert.deepEqual(parseRichImageReply({ type: 'avb:rich-image', token: 't', address: '/src/assets/a.png' }), { token: 't', address: '/src/assets/a.png' });
  for (const address of ['javascript:alert(1)', '//evil.example/a.png', 'https://evil.example/a.png', '/a"onerror="x', 7]) {
    assert.equal(parseRichImageReply({ type: 'avb:rich-image', token: 't', address })?.address, undefined, String(address));
  }
  assert.equal(parseRichImageReply({ type: 'avb:rich-block' }), undefined);
});
