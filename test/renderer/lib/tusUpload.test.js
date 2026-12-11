// Goal: src/lib/tusUpload.ts sends a file by TUS the way Bunny Stream takes it
// from a browser: one POST makes the upload with its length, metadata and
// Bunny's authorization headers; PATCH requests send the file in pieces from
// the server's offset; progress is reported as bytes go; a piece that fails on
// the network is retried after a HEAD asks the server how much it has, so a
// dropped connection costs one piece; a refusal (4xx) is final; and a cancel
// stops the upload without retrying.
// Method: a fake transport plays the TUS server over a Blob, recording each
// request; failures are injected per request; waits resolve at once.
const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('../../helpers/rendererModule');
const { tusUpload, encodeMetadata, TusError } = load('src/lib/tusUpload.ts');

const AUTH = { AuthorizationSignature: 'sig', AuthorizationExpire: '99', VideoId: 'video', LibraryId: '1' };

function tusServer(options = {}) {
  const requests = [];
  let stored = 0;
  let total = 0;
  let patches = 0;
  const transport = async (request, { onSent }) => {
    requests.push({ method: request.method, url: request.url, headers: { ...request.headers }, size: request.body?.size });
    const respond = (status, headers = {}) => ({ status, header: (name) => headers[name] });
    if (request.method === 'POST') {
      total = Number(request.headers['Upload-Length']);
      return respond(options.createStatus ?? 201, { Location: '/tusupload/abc' });
    }
    if (request.method === 'HEAD') {
      return respond(200, { 'Upload-Offset': String(stored) });
    }
    patches++;
    if (options.failPatch?.(patches)) {
      // Half the piece arrived before the connection dropped.
      stored += Math.floor(request.body.size / 2);
      throw new TusError('The connection to the upload server failed.', 0);
    }
    if (options.patchStatus !== undefined) {
      return respond(options.patchStatus);
    }
    assert.equal(Number(request.headers['Upload-Offset']), stored, 'each piece starts at the server offset');
    onSent(request.body.size);
    stored += request.body.size;
    assert.ok(stored <= total);
    return respond(204, { 'Upload-Offset': String(stored) });
  };
  return { transport, requests, stored: () => stored };
}

const upload = (server, overrides = {}) => {
  const progress = [];
  const promise = tusUpload({
    endpoint: 'https://video.bunnycdn.com/tusupload',
    file: new Blob([new Uint8Array(10)]),
    headers: AUTH,
    metadata: { filetype: 'video/mp4', title: 'Vaccine' },
    signal: new AbortController().signal,
    onProgress: (sent, total) => progress.push([sent, total]),
    transport: server.transport,
    wait: () => Promise.resolve(),
    chunkBytes: 4,
    ...overrides,
  });
  return { promise, progress };
};

test('a file is made by POST, then sent in pieces from the server offset, with progress', async () => {
  const server = tusServer();
  const { promise, progress } = upload(server);
  await promise;
  assert.equal(server.stored(), 10);
  const [create, ...pieces] = server.requests;
  assert.equal(create.method, 'POST');
  assert.equal(create.headers['Upload-Length'], '10');
  assert.equal(create.headers['Tus-Resumable'], '1.0.0');
  assert.equal(create.headers.AuthorizationSignature, 'sig');
  assert.equal(create.headers['Upload-Metadata'], encodeMetadata({ filetype: 'video/mp4', title: 'Vaccine' }));
  assert.deepEqual(
    pieces.map((piece) => [piece.method, piece.url, piece.headers['Upload-Offset'], piece.size]),
    [
      ['PATCH', 'https://video.bunnycdn.com/tusupload/abc', '0', 4],
      ['PATCH', 'https://video.bunnycdn.com/tusupload/abc', '4', 4],
      ['PATCH', 'https://video.bunnycdn.com/tusupload/abc', '8', 2],
    ],
  );
  assert.ok(pieces.every((piece) => piece.headers.VideoId === 'video' && piece.headers['Content-Type'] === 'application/offset+octet-stream'));
  assert.deepEqual(progress.at(0), [0, 10]);
  assert.deepEqual(progress.at(-1), [10, 10]);
});

test('a piece dropped on the network resumes from what the server holds', async () => {
  const server = tusServer({ failPatch: (patch) => patch === 2 });
  await upload(server).promise;
  assert.equal(server.stored(), 10);
  const methods = server.requests.map((request) => `${request.method}${request.headers['Upload-Offset'] ? `@${request.headers['Upload-Offset']}` : ''}`);
  // Half of the second piece arrived before the drop: the HEAD says 6, and the next piece starts there.
  assert.deepEqual(methods, ['POST', 'PATCH@0', 'PATCH@4', 'HEAD', 'PATCH@6']);
});

test('a piece of which nothing arrived is sent again from the same place', async () => {
  const server = tusServer();
  let dropped = false;
  await upload(server, {
    transport: async (request, options) => {
      if (request.method === 'PATCH' && !dropped) {
        dropped = true;
        throw new TusError('The connection to the upload server failed.', 0);
      }
      return server.transport(request, options);
    },
  }).promise;
  assert.equal(server.stored(), 10);
});

test('a server error while making the upload is tried again', async () => {
  const server = tusServer();
  let creates = 0;
  await upload(server, {
    transport: async (request, options) =>
      request.method === 'POST' && ++creates === 1 ? { status: 503, header: () => undefined } : server.transport(request, options),
  }).promise;
  assert.equal(server.stored(), 10);
});

test('a refusal is final and is not retried', async () => {
  const server = tusServer({ createStatus: 401 });
  await assert.rejects(upload(server).promise, (error) => error instanceof TusError && error.status === 401);
  assert.equal(server.requests.length, 1);
});

test('a network that never recovers gives up after its retries', async () => {
  const server = tusServer({ failPatch: () => true });
  await assert.rejects(upload(server).promise, TusError);
  assert.ok(server.requests.length < 30, 'the retries are bounded');
});

test('a cancel stops the upload without retrying', async () => {
  const controller = new AbortController();
  const server = tusServer({
    failPatch: () => {
      controller.abort();
      return true;
    },
  });
  await assert.rejects(upload(server, { signal: controller.signal }).promise);
  assert.equal(server.requests.filter((request) => request.method === 'PATCH').length, 1);
});

test('a cancel before the first request sends nothing', async () => {
  const controller = new AbortController();
  controller.abort();
  const server = tusServer();
  await assert.rejects(upload(server, { signal: controller.signal }).promise);
  assert.equal(server.requests.length, 0);
});

test('a cancel during the pause before a retry sends nothing more', async () => {
  const controller = new AbortController();
  const server = tusServer({ failPatch: () => true });
  const wait = async () => controller.abort();
  await assert.rejects(upload(server, { signal: controller.signal, wait }).promise);
  assert.deepEqual(
    server.requests.map((request) => request.method),
    ['POST', 'PATCH'],
  );
});

test('metadata is base64 of each value’s UTF-8', () => {
  assert.equal(encodeMetadata({ title: 'Ærø' }), `title ${Buffer.from('Ærø', 'utf8').toString('base64')}`);
});
