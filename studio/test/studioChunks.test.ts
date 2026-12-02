// Goal: the route that serves code-split editor chunks (issue #113) answers only for files the build can have written,
// with the right content type and cache header, and never for a path that could leave the chunk directory.
// Method: the pure path parser is exercised with valid names and with every odd shape (traversal, encoded dots and
// slashes, backslashes, nested directories, wrong extension, empty and oversized names); the two hosts are checked to
// use the parser after their session check; and the names of a real build are checked against it when one is present.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseStudioChunkPath, studioChunkContentType, STUDIO_CHUNK_CACHE_CONTROL, STUDIO_CHUNK_DIRECTORY } from '../src/shared/studioChunks';

test('a content-hashed chunk name is accepted with its extension', () => {
  assert.deepEqual(parseStudioChunkPath('/studio/chunks/chunk-IZZEGDRW.js'), { name: 'chunk-IZZEGDRW', extension: 'js' });
  assert.deepEqual(parseStudioChunkPath('/studio/chunks/zhTW-4KORI6MA.js'), { name: 'zhTW-4KORI6MA', extension: 'js' });
  assert.deepEqual(parseStudioChunkPath('/studio/chunks/Panel_2-AB12CD34.css'), { name: 'Panel_2-AB12CD34', extension: 'css' });
});

test('anything else is refused', () => {
  const refused = [
    '/studio/chunks/',
    '/studio/chunks',
    '/studio/chunks/.js',
    '/studio/chunks/a.js.map',
    '/studio/chunks/a.json',
    '/studio/chunks/a.JS',
    '/studio/chunks/a.mjs',
    '/studio/chunks/a',
    '/studio/chunks/sub/a.js',
    '/studio/chunks//a.js',
    '/studio/chunks/../studio.js',
    '/studio/chunks/..%2fstudio.js',
    '/studio/chunks/%2e%2e/a.js',
    '/studio/chunks/a%2eb.js',
    '/studio/chunks/a%00.js',
    '/studio/chunks/..\\a.js',
    '/studio/chunks/a b.js',
    '/studio/chunks/a.b.js',
    '/studio/chunks/' + 'a'.repeat(129) + '.js',
    '/studio/chunk/a.js',
    '/studio/chunks/a.js/',
    '/studio/chunks/a.js\n',
    '/studio/api/chunks/a.js',
    '/chunks/a.js',
    'studio/chunks/a.js',
  ];
  for (const pathname of refused) {
    assert.equal(parseStudioChunkPath(pathname), undefined, pathname);
  }
});

test('a request URL that climbs out of the directory is normalised away before it is matched', () => {
  const climbing = new URL('https://studio.test/studio/chunks/../../etc/passwd.js');
  assert.equal(climbing.pathname, '/etc/passwd.js');
  assert.equal(parseStudioChunkPath(climbing.pathname), undefined);
  const encoded = new URL('https://studio.test/studio/chunks/%2e%2e/a.js');
  assert.equal(parseStudioChunkPath(encoded.pathname), undefined);
});

test('content types and the cache header', () => {
  assert.equal(studioChunkContentType({ name: 'a', extension: 'js' }), 'text/javascript');
  assert.equal(studioChunkContentType({ name: 'a', extension: 'css' }), 'text/css');
  assert.match(STUDIO_CHUNK_CACHE_CONTROL, /immutable/);
  assert.match(STUDIO_CHUNK_CACHE_CONTROL, /^private,/);
});

test('both hosts route chunks through the parser', async () => {
  const server = await readFile(fileURLToPath(new URL('../src/server/integration.ts', import.meta.url)), 'utf8');
  const worker = await readFile(fileURLToPath(new URL('../src/cloudflare/worker.ts', import.meta.url)), 'utf8');
  assert.match(server, /parseStudioChunkPath\(url\.pathname\)/);
  assert.match(worker, /parseStudioChunkPath\(asset\.pathname\)/);
  // The Worker resolves the identity before it asks for an asset, so a chunk never bypasses the sign-in.
  assert.ok(worker.indexOf('await studioIdentity(request,') < worker.indexOf('await studioAsset(request,'));
});

test('every chunk a build wrote can be requested', async (context) => {
  const directory = fileURLToPath(new URL(`../dist/${STUDIO_CHUNK_DIRECTORY}`, import.meta.url));
  const names = await readdir(directory).catch(() => undefined);
  if (names === undefined) {
    context.skip('no build in dist/');
    return;
  }
  for (const name of names.filter((candidate) => !candidate.endsWith('.map'))) {
    assert.notEqual(parseStudioChunkPath(`/studio/chunks/${name}`), undefined, name);
  }
});
