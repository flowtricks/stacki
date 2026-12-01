// Goal: the images of a paste are saved into the project only when they are what they claim: real raster images, fetched
// over https from the public internet within bounds, under names that take no other file's place. Pasted content is
// hostile: no address of this computer or its network is ever connected to, at the first address or after a redirect.
// Method: the address and lookup rules are called directly with made-up resolvers; fetches run against a stand-in
// transport (no network); saving runs in a temporary project folder through Desktop's own store.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import * as zlib from 'node:zlib';
import { importPasteImages, pasteImageFolder } from '#dist/electron/lib/pasteImages/importImages.js';
import { rasterKind } from '#dist/electron/lib/pasteImages/rasterImage.js';
import {
  fetchRemoteImage,
  httpsTransport,
  isPublicAddress,
  publicLookup,
  remoteImageURL,
  type RemoteResponse,
  type Transport,
} from '#dist/electron/lib/pasteImages/remoteImage.js';
import { projectPasteImageStore } from '#dist/electron/project/pasteImageStore.js';
import {
  PASTE_IMPORT_LIMITS,
  parsePasteImportImages,
  parsePasteImportRequest,
  parsePasteImportResults,
  pasteImageStem,
} from '#dist/shared/properties/pasteImport.js';
import { parseCanvasTextEvent, parseRichImageReply } from '#dist/shared/properties/canvasText.js';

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

test('only public addresses are connected to', () => {
  for (const address of [
    '127.0.0.1',
    '127.9.9.9',
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '192.0.2.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fe80::1%en0',
    'fc00::1',
    'fd12::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::7f00:1',
    '2002:7f00:1::1',
    '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '2001:db8::1',
    'not an address',
  ]) {
    assert.equal(isPublicAddress(address), false, address);
  }
  for (const address of ['8.8.8.8', '93.184.216.34', '172.32.0.1', '2606:4700:4700::1111']) {
    assert.equal(isPublicAddress(address), true, address);
  }
});

test('only plain https addresses of public hosts are fetched', () => {
  for (const address of [
    'http://example.com/a.png',
    'file:///etc/passwd',
    'ftp://example.com/a.png',
    'data:image/png;base64,AA',
    'https://user:secret@example.com/a.png',
    'https://example.com:8080/a.png',
    'https://localhost/a.png',
    'https://localhost./a.png',
    'https://app.localhost/a.png',
    'https://printer.local/a.png',
    'https://metadata.google.internal/a.png',
    'https://intranet/a.png',
    'https://127.0.0.1/a.png',
    'https://2130706433/a.png',
    'https://0x7f.1/a.png',
    'https://[::1]/a.png',
    'https://[::ffff:10.0.0.1]/a.png',
    'https://169.254.169.254/latest/meta-data',
    '/etc/passwd',
    '../secret.png',
  ]) {
    assert.equal(remoteImageURL(address), undefined, address);
  }
  assert.equal(remoteImageURL('https://example.com/a.png')?.hostname, 'example.com');
  assert.equal(remoteImageURL('https://example.com:443/a.png')?.port, '');
});

function lookupResult(addresses: readonly string[], options: { readonly all: boolean }): Promise<string> {
  return new Promise((resolve) => {
    const lookup = publicLookup(async () => addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })));
    lookup('host.example', options, (error, address) => resolve(error ? 'refused' : JSON.stringify(address)));
  });
}

test('a name is refused when any address it resolves to is not public', async () => {
  assert.equal(await lookupResult(['93.184.216.34'], { all: false }), '"93.184.216.34"');
  assert.equal(await lookupResult(['93.184.216.34'], { all: true }), '[{"address":"93.184.216.34","family":4}]');
  assert.equal(await lookupResult(['127.0.0.1'], { all: false }), 'refused');
  assert.equal(await lookupResult(['93.184.216.34', '10.0.0.5'], { all: true }), 'refused');
  assert.equal(await lookupResult([], { all: false }), 'refused');
});

test('the real transport refuses a name that resolves to this computer before connecting', async () => {
  const transport = httpsTransport(async () => [{ address: '127.0.0.1', family: 4 }]);
  await assert.rejects(transport(new URL('https://rebinding.example.com/a.png'), AbortSignal.timeout(5_000)), /public internet/);
});

type Answer = Partial<Pick<RemoteResponse, 'status' | 'headers'>> & { readonly chunks?: readonly Buffer[] };

function standIn(answers: Readonly<Record<string, Answer>>, asked: string[] = []): Transport {
  return async (url) => {
    asked.push(url.href);
    const answer = answers[url.href] ?? { status: 404 };
    return {
      status: answer.status ?? 200,
      headers: answer.headers ?? {},
      body: (async function* () {
        yield* answer.chunks ?? [];
      })(),
      close: () => undefined,
    };
  };
}

const fetchWith = (transport: Transport, address: string, bytesMax = 10_000) =>
  fetchRemoteImage(address, { transport, bytesMax, signal: new AbortController().signal });

test('every redirect is checked, and they are bounded', async () => {
  const asked: string[] = [];
  const to = (location: string): Answer => ({ status: 302, headers: { location } });
  const transport = standIn(
    {
      'https://a.example.com/1': to('https://b.example.com/2'),
      'https://b.example.com/2': { chunks: [PNG] },
      'https://a.example.com/inside': to('https://127.0.0.1/admin'),
      'https://a.example.com/plain': to('http://b.example.com/2'),
      'https://a.example.com/local': to('file:///etc/passwd'),
      'https://a.example.com/loop': to('/loop'),
    },
    asked,
  );
  assert.deepEqual(await fetchWith(transport, 'https://a.example.com/1'), PNG);
  for (const name of ['inside', 'plain', 'local']) {
    asked.length = 0;
    assert.equal(await fetchWith(transport, `https://a.example.com/${name}`), undefined);
    assert.equal(asked.length, 1, `${name} is never followed`);
  }
  asked.length = 0;
  assert.equal(await fetchWith(transport, 'https://a.example.com/loop'), undefined);
  assert.equal(asked.length, 4);
});

test('size, compression, truncation, failures and cancellation each bring nothing', async () => {
  const transport = standIn({
    'https://x.example.com/big': { chunks: [Buffer.alloc(600), Buffer.alloc(600)] },
    'https://x.example.com/claims-big': { headers: { 'content-length': '999999' }, chunks: [] },
    'https://x.example.com/zip': { headers: { 'content-encoding': 'gzip' }, chunks: [PNG] },
    'https://x.example.com/short': { headers: { 'content-length': '500' }, chunks: [Buffer.alloc(10)] },
  });
  for (const name of ['big', 'claims-big', 'zip', 'short', 'missing']) {
    assert.equal(await fetchWith(transport, `https://x.example.com/${name}`, 1_000), undefined, name);
  }
  const throwing: Transport = async () => Promise.reject(new Error('offline'));
  assert.equal(await fetchWith(throwing, 'https://x.example.com/a'), undefined);
});

function project(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-paste-images-'));
  fs.mkdirSync(path.join(root, 'src', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'public'));
  return root;
}

const bytes = (data: Buffer) => ({ kind: 'bytes', base64: data.toString('base64') }) as const;

test('images are saved under safe names, never over a file, the same picture once, and non-images not at all', async () => {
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
      transport: standIn({ 'https://img.example.com/a': { chunks: [Buffer.from('<html>not an image</html>'.padEnd(80))] } }),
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
