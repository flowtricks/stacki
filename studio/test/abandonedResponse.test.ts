// Goal: a proxied response whose browser has left is released, so the container library's in-flight count falls back
// to zero and an idle container can sleep (flowtricks/stacki#145, cloudflare/containers#242).
// Method: model the library's proxy as it is in @cloudflare/containers 0.3.7: the container's body is piped through a
// transform whose readable side is returned, and the in-flight slot is freed when the pipe settles. Then abandon the
// returned response (nobody reads it) with the client's signal aborted before, or after, the response is returned, and
// check that the pipe settles. A response the runtime is already reading, and one without a body, are left alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { releaseAbandonedResponse } from '../src/cloudflare/abandonedResponse';

// The library's containerFetch for a body-bearing response: one slot per request, freed when the pipe settles.
function proxied() {
  const slot = { inFlight: 1 };
  const upstream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"kind":"idle"}'));
      // Never closed: a slow page or stream the browser did not wait for.
    },
  });
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const settled = upstream
    .pipeTo(writable)
    .catch(() => undefined)
    .finally(() => {
      slot.inFlight = Math.max(0, slot.inFlight - 1);
    });
  return { slot, settled, response: new Response(readable, { headers: { 'content-type': 'application/json' } }) };
}

async function settlesWithin(settled: Promise<void>, waitMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), waitMs);
  });
  const result = await Promise.race([settled.then(() => true as const), late]);
  clearTimeout(timer);
  return result;
}

test('without a release, an abandoned response keeps its slot (the leak this guards against)', async () => {
  const { slot, settled } = proxied();
  assert.equal(await settlesWithin(settled, 50), false);
  assert.equal(slot.inFlight, 1);
});

test('a response returned after the client left is released at once', async () => {
  const { slot, settled, response } = proxied();
  const client = new AbortController();
  client.abort();
  releaseAbandonedResponse(client.signal, response);
  assert.equal(await settlesWithin(settled, 1_000), true);
  assert.equal(slot.inFlight, 0);
});

test('a client that leaves after the response was returned, before it is read, releases it', async () => {
  const { slot, settled, response } = proxied();
  const client = new AbortController();
  const returned = releaseAbandonedResponse(client.signal, response);
  assert.equal(returned, response);
  assert.equal(await settlesWithin(settled, 20), false);
  client.abort();
  assert.equal(await settlesWithin(settled, 1_000), true);
  assert.equal(slot.inFlight, 0);
});

test('a response already being read is the reader’s: an abort does not cancel it under them', async () => {
  const { response } = proxied();
  const client = new AbortController();
  releaseAbandonedResponse(client.signal, response);
  const reader = response.body?.getReader();
  assert.ok(reader);
  client.abort();
  const first = await reader.read();
  assert.equal(first.done, false);
  await reader.cancel();
});

test('a response without a body passes through', () => {
  const client = new AbortController();
  client.abort();
  const empty = new Response(null, { status: 204 });
  assert.equal(releaseAbandonedResponse(client.signal, empty), empty);
});
