// Goal: the Worker serves code-split editor chunks (issue #113) to a signed-in editor on the Studio host only, with the
// right content type and an immutable cache header, and never answers a malformed chunk path from the asset store.
// Method: the real Worker in workerd (workerRuntime.ts) with a stub asset store that answers 200 for every path, and a
// stub container that marks what reaches it. A valid chunk path must come from the asset store; a signed-out one, a
// preview-host one and a malformed one must not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startWorkerRuntime, studioCookie, WORKER_RUNTIME_LIMITS, WORKER_TEST } from './workerRuntime';

test('a signed-in editor gets a chunk from the asset store, cached for good', { timeout: WORKER_RUNTIME_LIMITS.testFileMs }, async (context) => {
  const runtime = await startWorkerRuntime();
  context.after(() => runtime.dispose());
  const headers = { cookie: await studioCookie(60_000) };
  for (const [name, type] of [
    ['chunk-ABC123.js', 'text/javascript'],
    ['en-ZXCV4567.js', 'text/javascript'],
    ['Panel-QWER1234.css', 'text/css'],
  ] as const) {
    const response = await runtime.fetch(`${WORKER_TEST.studioOrigin}/studio/chunks/${name}`, { headers });
    assert.equal(response.status, 200, name);
    assert.equal(await response.text(), 'studio asset', name);
    assert.equal(response.headers.get('content-type'), type, name);
    assert.equal(response.headers.get('cache-control'), 'private, max-age=31536000, immutable', name);
    assert.equal(response.headers.get('x-stub-preview'), null, name);
  }
  assert.deepEqual(runtime.unexpectedLogs([]), [], 'The runtime logged no unexpected warning or error');
});

test(
  'a malformed chunk path never comes from the asset store, and the preview host has no chunks',
  { timeout: WORKER_RUNTIME_LIMITS.testFileMs },
  async (context) => {
    const runtime = await startWorkerRuntime();
    context.after(() => runtime.dispose());
    const headers = { cookie: await studioCookie(60_000) };
    for (const pathname of [
      '/studio/chunks/',
      '/studio/chunks/a.json',
      '/studio/chunks/a.js.map',
      '/studio/chunks/sub/a.js',
      '/studio/chunks/%2e%2e%2fstudio.js',
    ]) {
      const response = await runtime.fetch(WORKER_TEST.studioOrigin + pathname, { headers, redirect: 'manual' });
      assert.notEqual(await response.text(), 'studio asset', pathname);
    }
    const preview = await runtime.fetch(WORKER_TEST.previewOrigin + '/studio/chunks/chunk-ABC123.js', { headers, redirect: 'manual' });
    assert.notEqual(await preview.text(), 'studio asset');
    const signedOut = await runtime.fetch(WORKER_TEST.studioOrigin + '/studio/chunks/chunk-ABC123.js', { redirect: 'manual' });
    assert.notEqual(await signedOut.text(), 'studio asset');
    assert.deepEqual(runtime.unexpectedLogs([]), [], 'The runtime logged no unexpected warning or error');
  },
);
