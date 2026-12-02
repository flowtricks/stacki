// Goal: hosted Studio saves a project data file (JSON, CSV, YAML, TOML) up to 8 MiB, and refuses one byte more with the sentence
// "This file is too large to save from Studio (8 MB max)", in the editor before sending and on the server, while every other route
// and file keeps its old limit (MAX_SOURCE, about 1 MB).
// Method: the limit module is checked on its own at the boundary (exactly 8 MiB, 8 MiB + 1 byte, multibyte text), and the editor's
// pre-send check is called with the request bodies the CMS transport builds. The server is the real integration on a real Vite
// server over a throwaway project, with the container token and identity headers of a deployed Studio: table saves go through
// `/studio/api/cms` at 1 MB, 4 MB, exactly 8 MiB, 8 MiB + 1 byte and 9 MB, and the file on disk and the collaboration room are read
// back. A page route (`/studio/api/create`) is sent a body just over its old bound and must still be refused.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createServer as createNetServer } from 'node:net';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type Plugin } from 'vite';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import studio, { studioRuntime } from '../src/server/integration';
import { MAX_SOURCE, record, string } from '../src/shared/validation';
import {
  DATA_FILE_MESSAGE_CHARS_MAX,
  DATA_FILE_REQUEST_BYTES_MAX,
  DATA_FILE_SAVE_BYTES_MAX,
  DATA_FILE_SAVE_MEGABYTES,
  isDataFile,
  sourceFits,
  utf8ByteLength,
} from '../src/shared/dataFileLimit';
import { cmsSaveRefusal, dataFileTooLargeText } from '../src/features/cms/cmsSaveLimit';

const TOAST = 'This file is too large to save from Studio (8 MB max)';
const TOKEN = 'test-container-token';
const DATA = 'src/data/items.json';
const REL = 'data/items.json';
const DATA_SOURCE = '[\n  {\n    "text": "x"\n  }\n]\n';
const ROLES = { version: 1, defaultRole: 'admin', roles: [{ id: 'admin', name: 'Admin', members: ['owner'] }] };
const MEBIBYTE = 1024 * 1024;

test('the limit is 8 MiB of UTF-8 for data files and stays MAX_SOURCE for every other file', () => {
  assert.equal(DATA_FILE_SAVE_BYTES_MAX, 8 * 1024 * 1024);
  assert.equal(DATA_FILE_SAVE_MEGABYTES, 8);
  assert.equal(dataFileTooLargeText(), TOAST);
  for (const file of ['src/data/a.json', 'src/data/a.CSV', 'src/content/a.yaml', 'src/content/a.yml', 'src/data/a.toml']) {
    assert.equal(isDataFile(file), true, file);
  }
  for (const file of ['src/pages/index.astro', 'src/data/a.ts', 'src/content/a.md', 'src/styles/a.css', 'src/data/a.json.ts']) {
    assert.equal(isDataFile(file), false, file);
  }
  assert.equal(sourceFits(DATA, 'a'.repeat(DATA_FILE_SAVE_BYTES_MAX)), true);
  assert.equal(sourceFits(DATA, 'a'.repeat(DATA_FILE_SAVE_BYTES_MAX + 1)), false);
  // Measured in bytes on disk, not characters: half as many two-byte characters fill the file exactly.
  assert.equal(sourceFits(DATA, 'é'.repeat(DATA_FILE_SAVE_BYTES_MAX / 2)), true);
  assert.equal(sourceFits(DATA, 'é'.repeat(DATA_FILE_SAVE_BYTES_MAX / 2) + 'a'), false);
  // Other files are unchanged: a page one character over MAX_SOURCE still does not fit.
  assert.equal(sourceFits('src/pages/index.astro', 'a'.repeat(MAX_SOURCE)), true);
  assert.equal(sourceFits('src/pages/index.astro', 'a'.repeat(MAX_SOURCE + 1)), false);
  assert.equal(sourceFits('src/content/post.md', 'a'.repeat(MAX_SOURCE + 1)), false);
});

test('the UTF-8 count matches the encoder for every width, surrogate pairs and lone surrogates', () => {
  for (const text of ['', 'a', 'é', '€', '😀', 'a😀é€', '\ud800', '\udc00a', '\ud800𐀀', 'x'.repeat(1000) + '😀']) {
    assert.equal(utf8ByteLength(text, 1_000_000), Buffer.byteLength(text, 'utf8'), JSON.stringify(text));
  }
  // The count stops past the bound: it only has to say "over".
  assert.ok(utf8ByteLength('€'.repeat(100), 10) > 10);
  assert.equal(utf8ByteLength('a'.repeat(11), 10), 11);
});

test('the editor refuses before sending only what the server would refuse', () => {
  const at = { projectPath: 'studio', rel: REL, data: 'a'.repeat(DATA_FILE_SAVE_BYTES_MAX - 2) };
  const over = { ...at, data: 'a'.repeat(DATA_FILE_SAVE_BYTES_MAX - 1) };
  const body = (payload: unknown) => JSON.stringify({ operation: 'cms:write', payload, versions: {} });
  // Compact records of exactly 8 MiB may be sent; one byte more is certain to be over and is refused with the toast.
  assert.equal(JSON.stringify(at.data).length, DATA_FILE_SAVE_BYTES_MAX);
  assert.equal(cmsSaveRefusal('cms:write', at, body(at)), undefined);
  assert.equal(cmsSaveRefusal('cms:write', over, body(over)), TOAST);
  // A module collection is code with its own limit, and a content entry is serialized by the server: both are left to it.
  const module = { ...over, rel: 'data/items.ts#items' };
  assert.equal(cmsSaveRefusal('cms:write', module, body(module)), undefined);
  assert.equal(cmsSaveRefusal('content:writeEntry', over, body(over)), undefined);
  // Any CMS body over the route's bound is refused, whatever the operation.
  const huge = 'a'.repeat(DATA_FILE_REQUEST_BYTES_MAX + 1);
  assert.equal(cmsSaveRefusal('content:writeEntry', {}, huge), TOAST);
  assert.equal(cmsSaveRefusal('content:writeEntry', {}, huge.slice(1)), undefined);
});

async function freePort(): Promise<number> {
  const probe = createNetServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const address = probe.address();
  assert.ok(address && typeof address === 'object');
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return address.port;
}

async function serve(context: TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-data-limit-'));
  const files: Readonly<Record<string, string>> = {
    'package.json': '{"type":"module"}',
    '.stacki/roles.json': JSON.stringify(ROLES),
    'src/pages/index.astro': '---\nimport items from "../data/items.json";\n---\n<main>{items.length}</main>\n',
    [DATA]: DATA_SOURCE,
  };
  for (const [file, source] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), source);
  }
  await mkdir(path.join(root, 'node_modules'));
  await mkdir(path.join(root, 'public'));
  const port = await freePort();
  const integration = studio({ root, assets: root, port });
  const hook = (name: string, value: object) => {
    const run: unknown = Reflect.get(integration.hooks, name);
    assert.ok(typeof run === 'function', name);
    return Reflect.apply(run, integration.hooks, [value]) as unknown;
  };
  const plugins: unknown[] = [];
  await hook('astro:config:setup', {
    command: 'dev',
    config: { trailingSlash: 'ignore' },
    addMiddleware: () => {},
    injectRoute: () => {},
    updateConfig: (update: { readonly vite: { readonly plugins: readonly unknown[] } }) => plugins.push(...update.vite.plugins),
  });
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port, strictPort: true },
    plugins: plugins as Plugin[],
  });
  process.env['STUDIO_CONTAINER_TOKEN'] = TOKEN;
  const sockets: WebSocket[] = [];
  context.after(async () => {
    for (const socket of sockets) {
      socket.terminate();
    }
    delete process.env['STUDIO_CONTAINER_TOKEN'];
    await studioRuntime(root).rooms.persist();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  await server.listen();
  return { root, port, sockets };
}
type Served = Awaited<ReturnType<typeof serve>>;

const identity = { 'x-studio-token': TOKEN, 'x-studio-user': 'owner', 'x-studio-user-id': '7' };

async function postText(served: Served, route: string, body: string) {
  const response = await fetch(`http://127.0.0.1:${served.port}/studio/api/${route}`, {
    method: 'POST',
    headers: { ...identity, 'Content-Type': 'application/json' },
    body,
  });
  return { status: response.status, body: record(await response.json()) };
}

/** A table save of one record whose text makes the written file exactly `bytes` long. */
async function saveDataFile(served: Served, bytes: number) {
  const read = await postText(served, 'cms', JSON.stringify({ operation: 'cms:read', payload: { projectPath: 'studio', rel: REL }, versions: {} }));
  assert.equal(read.body['error'], undefined, String(read.body['error']));
  // The handler keeps the file's two-space indent and trailing newline; the record's text fills the rest.
  const overhead = Buffer.byteLength(JSON.stringify([{ text: '' }], null, 2) + '\n');
  const data = [{ text: 'a'.repeat(bytes - overhead) }];
  assert.equal(Buffer.byteLength(JSON.stringify(data, null, 2) + '\n'), bytes);
  return postText(
    served,
    'cms',
    JSON.stringify({ operation: 'cms:write', payload: { projectPath: 'studio', rel: REL, data }, versions: read.body['versions'] }),
  );
}

function message(socket: WebSocket, types: readonly string[]) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Missing ${types.join('/')} reply`)), 20_000);
    const receive = (bytes: Buffer) => {
      const value = record(JSON.parse(bytes.toString()));
      if (types.includes(String(value['type']))) {
        clearTimeout(timer);
        socket.off('message', receive);
        resolve(value);
      }
    };
    socket.on('message', receive);
  });
}

test('the CMS route saves data files up to exactly 8 MiB and refuses one byte more with the toast', async (context) => {
  const served = await serve(context);
  for (const bytes of [MEBIBYTE, 4 * MEBIBYTE, DATA_FILE_SAVE_BYTES_MAX]) {
    const saved = await saveDataFile(served, bytes);
    assert.equal(saved.body['error'], undefined, `${bytes} bytes: ${String(saved.body['error'])}`);
    assert.equal(record(saved.body['value'])['ok'], true);
    assert.equal(Buffer.byteLength(await readFile(path.join(served.root, DATA), 'utf8')), bytes, `${bytes} bytes reach the disk`);
    assert.equal(Buffer.byteLength(await studioRuntime(served.root).rooms.read(DATA)), bytes, `${bytes} bytes reach the room`);
  }
  for (const bytes of [DATA_FILE_SAVE_BYTES_MAX + 1, 9 * MEBIBYTE]) {
    const refused = await saveDataFile(served, bytes);
    assert.equal(refused.status, 400);
    assert.equal(refused.body['error'], TOAST, `${bytes} bytes are refused with the toast`);
    assert.equal(record(refused.body['messageRef'])['key'], 'studio.dataFile.tooLarge');
    assert.equal(Buffer.byteLength(await readFile(path.join(served.root, DATA), 'utf8')), DATA_FILE_SAVE_BYTES_MAX, 'the 8 MiB file is kept');
  }
});

test('an 8 MiB data file opens in a collaboration room, and an edit past the limit is refused there too', async (context) => {
  const served = await serve(context);
  const saved = await saveDataFile(served, DATA_FILE_SAVE_BYTES_MAX);
  assert.equal(saved.body['error'], undefined, String(saved.body['error']));
  const socket = new WebSocket(`ws://127.0.0.1:${served.port}/studio/sync?file=${encodeURIComponent(DATA)}`, { headers: identity });
  served.sockets.push(socket);
  const sync = await message(socket, ['sync']);
  // The whole draft arrives in one message, within the editor's data-file message bound.
  const update = string(sync['update'], DATA_FILE_MESSAGE_CHARS_MAX);
  const local = new Y.Doc();
  Y.applyUpdate(local, Buffer.from(update, 'base64'));
  const text = local.getText('source');
  assert.equal(Buffer.byteLength(text.toString()), DATA_FILE_SAVE_BYTES_MAX);
  // Only the one-character change is sent, as the editor does: the message stays far below the socket's per-message bound.
  const before = Y.encodeStateVector(local);
  text.insert(text.length - 1, ' ');
  const reply = message(socket, ['saved', 'error']);
  socket.send(JSON.stringify({ type: 'update', epoch: sync['epoch'], update: Buffer.from(Y.encodeStateAsUpdate(local, before)).toString('base64') }));
  local.destroy();
  const answer = await reply;
  assert.equal(answer['type'], 'error');
  assert.equal(answer['message'], TOAST);
  assert.equal(record(answer['messageRef'])['key'], 'studio.dataFile.tooLarge');
  socket.close();
  assert.equal(Buffer.byteLength(await readFile(path.join(served.root, DATA), 'utf8')), DATA_FILE_SAVE_BYTES_MAX);
});

test('a CMS body over its bound is refused from its declared length, before it is parsed', async (context) => {
  const served = await serve(context);
  // Not JSON at all: a parse would fail with a syntax error, so the toast proves the bound came first.
  const refused = await postText(served, 'cms', 'x'.repeat(DATA_FILE_REQUEST_BYTES_MAX + 1));
  assert.equal(refused.status, 400);
  assert.equal(refused.body['error'], TOAST);
  const within = await postText(served, 'cms', 'x'.repeat(DATA_FILE_REQUEST_BYTES_MAX));
  assert.notEqual(within.body['error'], TOAST);
});

test('other routes keep their old bound: a page create just over 1 MB is still refused', async (context) => {
  const served = await serve(context);
  const file = 'src/pages/large.astro';
  const page = (source: string) => JSON.stringify({ file, source });
  // A body one byte over the route's old bound (MAX_SOURCE + 1000) is refused before it is parsed.
  const envelope = page('').length;
  const overBound = await postText(served, 'create', page('a'.repeat(MAX_SOURCE + 1000 - envelope + 1)));
  assert.equal(overBound.status, 400);
  assert.equal(overBound.body['error'], 'Request is too large');
  // A body within the bound whose page is one character over MAX_SOURCE is refused by the route's own check.
  const overSource = await postText(served, 'create', page('a'.repeat(MAX_SOURCE + 1)));
  assert.equal(overSource.status, 400);
  assert.notEqual(overSource.body['error'], TOAST);
  // A data file created through the same route also keeps the old bound: only saves through the CMS route get 8 MiB.
  const data = await postText(served, 'create', JSON.stringify({ file: 'src/data/large.json', source: 'a'.repeat(2 * MEBIBYTE) }));
  assert.equal(data.body['error'], 'Request is too large');
});
