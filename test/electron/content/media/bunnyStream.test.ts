// Goal: a Bunny Stream video library works as a media connection and as the
// target of a video field's upload: the adapter (bunnyStreamStore.ts) lists,
// uploads, links and deletes videos through Bunny's API, refuses what a library
// cannot do with a sentence, and the upload ticket (videoUploadTicket) makes
// the video and signs its TUS upload the way Bunny checks it, without ever
// handing out the key. A site marks a video field in its schema with
// `stackiVideo`, and the field's type carries which file its link names.
// Method: a fake fetch plays Bunny's API, recording every request and answering
// with canned JSON; the tests check addresses, methods, the AccessKey header,
// the signature against an independent SHA-256, and the parsers at each boundary.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { bunnyStreamStore, parseVideoPage, tusSignature, videoUploadTicket, videoUploadTicketFor } from '#dist/electron/content/media/bunnyStreamStore.js';
import { storeFor } from '#dist/electron/content/media/mediaStore.js';
import { mediaService } from '#dist/electron/content/media/mediaService.js';
import { MediaHostError } from '#dist/electron/content/media/mediaHttp.js';
import { astroSchemaFields } from '#dist/electron/content/astroRemoteSchema.js';
import {
  BUNNY_TUS_ENDPOINT,
  bunnyStreamFileURL,
  parseMediaConnectionDraft,
  parseVideoUploadTicket,
  ticketHeaders,
} from '#dist/shared/properties/mediaHosting.js';
import { parseRemoteType } from '#dist/shared/properties/cmsRemoteSchema.js';

interface Sent {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: Uint8Array | undefined;
}

function fakeBunny(answer: (request: Sent) => { readonly status?: number; readonly body?: unknown }) {
  const sent: Sent[] = [];
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]));
    const body = init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : undefined;
    const request = { url, method: init.method ?? 'GET', headers, body };
    sent.push(request);
    const reply = answer(request);
    const status = reply.status ?? 200;
    return new Response(status === 204 || reply.body === undefined ? undefined : JSON.stringify(reply.body), { status });
  };
  return { sent, fetcher };
}

const LIBRARY = { libraryId: '123456', publicBaseUrl: 'https://vz-abc-123.b-cdn.net' };
const KEY = 'library-key';
const FIRST_VIDEO = '0f1e2d3c-4b5a-4968-8776-655443322110';
const SECOND_VIDEO = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const NOW = () => new Date('2026-12-10T12:00:00Z');

test('a library lists its videos as files named by their id, newest first, with sizes and UTC times', async () => {
  const bunny = fakeBunny(() => ({
    body: {
      totalItems: 2,
      items: [
        { guid: FIRST_VIDEO, title: 'Film one', storageSize: 2048, dateUploaded: '2026-12-01T10:00:00' },
        { guid: SECOND_VIDEO, title: 'Film two' },
      ],
    },
  }));
  const store = bunnyStreamStore(LIBRARY, KEY, bunny.fetcher);
  const listed = await store.list('');
  assert.deepEqual(listed.folders, []);
  assert.equal(listed.truncated, false);
  assert.deepEqual(listed.files, [
    { name: `${FIRST_VIDEO}.mp4`, sizeBytes: 2048, modified: '2026-12-01T10:00:00.000Z' },
    { name: `${SECOND_VIDEO}.mp4`, sizeBytes: undefined, modified: undefined },
  ]);
  assert.equal(bunny.sent.length, 1, 'a library shorter than a page is one request');
  assert.equal(bunny.sent[0]?.url, 'https://video.bunnycdn.com/library/123456/videos?page=1&itemsPerPage=1000&orderBy=date');
  assert.equal(bunny.sent[0]?.headers['accesskey'], KEY);
  assert.deepEqual(await store.list('anything'), { folders: [], files: [], truncated: false }, 'a library has no folders below it');
});

test('a video links to its file on the library CDN; a key that names no video is gone', () => {
  const store = bunnyStreamStore(LIBRARY, KEY, fakeBunny(() => ({})).fetcher);
  assert.equal(store.publicURL(`${FIRST_VIDEO}.mp4`), `https://vz-abc-123.b-cdn.net/${FIRST_VIDEO}/play_720p.mp4`);
  assert.equal(bunnyStreamFileURL(LIBRARY.publicBaseUrl, FIRST_VIDEO, 'playlist.m3u8'), `https://vz-abc-123.b-cdn.net/${FIRST_VIDEO}/playlist.m3u8`);
  assert.throws(() => store.publicURL('holiday.mp4'), MediaHostError);
});

test('an upload through the panel makes the video, then PUTs its bytes to it', async () => {
  const bunny = fakeBunny((request) =>
    request.method === 'POST' ? { body: { guid: FIRST_VIDEO } } : request.method === 'GET' ? { body: { totalItems: 0, items: [] } } : {},
  );
  const service = mediaService(
    storeFor(
      { kind: 'bunnyStream', id: '00000000-0000-4000-8000-000000000000', label: 'Films', ...LIBRARY },
      { kind: 'accessKey', accessKey: KEY },
      { fetch: bunny.fetcher, now: NOW },
    ),
  );
  await service.upload('', [{ name: 'Teaser cut.mov', bytes: new Uint8Array([1, 2, 3]) }]);
  const create = bunny.sent.find((request) => request.method === 'POST');
  const put = bunny.sent.find((request) => request.method === 'PUT');
  assert.equal(create?.url, 'https://video.bunnycdn.com/library/123456/videos');
  assert.deepEqual(JSON.parse(new TextDecoder().decode(create?.body)), { title: 'Teaser cut' });
  assert.equal(put?.url, `https://video.bunnycdn.com/library/123456/videos/${FIRST_VIDEO}`);
  assert.deepEqual([...(put?.body ?? [])], [1, 2, 3]);
});

test('a delete removes the video; a video already gone is not a failure', async () => {
  const bunny = fakeBunny(() => ({ status: 404 }));
  const store = bunnyStreamStore(LIBRARY, KEY, bunny.fetcher);
  await store.remove(`${SECOND_VIDEO}.mp4`);
  assert.equal(bunny.sent[0]?.method, 'DELETE');
  assert.equal(bunny.sent[0]?.url, `https://video.bunnycdn.com/library/123456/videos/${SECOND_VIDEO}`);
});

test('folders, copies, renames and an order are refused with a sentence, and send nothing', async () => {
  const bunny = fakeBunny(() => ({ body: { totalItems: 0, items: [] } }));
  const store = bunnyStreamStore(LIBRARY, KEY, bunny.fetcher);
  const refused = (error: unknown) => error instanceof MediaHostError && /Bunny’s own dashboard/.test(error.message);
  await assert.rejects(() => store.createFolder('films'), refused);
  await assert.rejects(() => store.copy(`${FIRST_VIDEO}.mp4`, `${SECOND_VIDEO}.mp4`), refused);
  await assert.rejects(() => store.write('.stacki-order.json', new Uint8Array(1), 'application/json'), refused);
  assert.equal(bunny.sent.length, 0);
  assert.equal(await store.read('.stacki-order.json', 1024), undefined, 'a library keeps no order file');
});

test('the panel’s Replace is refused: Bunny would make a second video and leave the old one’s links as they were', async () => {
  const bunny = fakeBunny(() => ({ body: { totalItems: 1, items: [{ guid: FIRST_VIDEO }] } }));
  const service = mediaService(bunnyStreamStore(LIBRARY, KEY, bunny.fetcher));
  const name = `${FIRST_VIDEO}.mp4`;
  await assert.rejects(() => service.replace('', name, { name: 'cut.mp4', bytes: new Uint8Array(1) }), MediaHostError);
  assert.deepEqual(
    bunny.sent.map((request) => request.method),
    ['GET'],
    'nothing is created',
  );
});

test('a listing that is not Bunny’s shape is refused', () => {
  assert.throws(() => parseVideoPage({ items: 'none', totalItems: 1 }), MediaHostError);
  assert.throws(() => parseVideoPage({ items: [{ guid: '../escape' }], totalItems: 1 }), MediaHostError);
});

test('a ticket makes the video and signs its upload as Bunny checks it; the key never leaves', async () => {
  const bunny = fakeBunny(() => ({ body: { guid: FIRST_VIDEO } }));
  const ticket = await videoUploadTicket(LIBRARY, KEY, { fetch: bunny.fetcher, now: NOW, title: 'Vaccine' });
  const expires = Date.parse('2026-12-11T12:00:00Z') / 1000;
  assert.equal(ticket.endpoint, BUNNY_TUS_ENDPOINT);
  assert.equal(ticket.videoId, FIRST_VIDEO);
  assert.equal(ticket.expires, expires);
  assert.equal(ticket.signature, createHash('sha256').update(`123456${KEY}${expires}${FIRST_VIDEO}`).digest('hex'));
  assert.equal(ticket.signature, tusSignature({ libraryId: '123456', accessKey: KEY, expires, videoId: FIRST_VIDEO }));
  assert.ok(!JSON.stringify(ticket).includes(KEY), 'the ticket holds a signature, not the key');
  assert.deepEqual(ticketHeaders(ticket), {
    AuthorizationSignature: ticket.signature,
    AuthorizationExpire: String(expires),
    VideoId: FIRST_VIDEO,
    LibraryId: '123456',
  });
  assert.deepEqual(parseVideoUploadTicket(JSON.parse(JSON.stringify(ticket))), ticket, 'a ticket survives the trip to the renderer');
});

test('a ticket is only for a video library; a ticket that points elsewhere is refused', async () => {
  const bunny = fakeBunny(() => ({}));
  const zone = {
    kind: 'bunny',
    id: '00000000-0000-4000-8000-000000000000',
    label: 'Images',
    storageZone: 'images',
    region: 'de',
    publicBaseUrl: 'https://images.b-cdn.net',
  } as const;
  assert.throws(
    () => videoUploadTicketFor(zone, { kind: 'accessKey', accessKey: KEY }, { fetch: bunny.fetcher, now: NOW, title: 'Film' }),
    /not a Bunny Stream library/,
  );
  assert.equal(bunny.sent.length, 0);
  const good = {
    endpoint: BUNNY_TUS_ENDPOINT,
    libraryId: '1',
    videoId: FIRST_VIDEO,
    expires: 1,
    signature: 'a'.repeat(64),
    publicBaseUrl: 'https://cdn.example',
  };
  assert.throws(() => parseVideoUploadTicket({ ...good, endpoint: 'https://evil.example/tus' }));
  assert.throws(() => parseVideoUploadTicket({ ...good, videoId: '../x' }));
  assert.doesNotThrow(() => parseVideoUploadTicket(good));
});

test('a library connection needs a numeric library id and its API key', () => {
  const draft = {
    kind: 'bunnyStream',
    label: 'Films',
    libraryId: '123456',
    publicBaseUrl: 'https://vz-abc-123.b-cdn.net',
    secret: { kind: 'accessKey', accessKey: KEY },
  };
  assert.deepEqual(parseMediaConnectionDraft(draft), draft);
  assert.throws(() => parseMediaConnectionDraft({ ...draft, libraryId: 'films' }));
  assert.throws(() => parseMediaConnectionDraft({ ...draft, secret: { kind: 'keyPair', accessKeyId: 'a', secretAccessKey: 'b' } }));
});

test('a string marked stackiVideo is a video field, linking to the file it names or the default', () => {
  const schema = {
    type: 'object',
    properties: {
      video: { type: 'string', stackiVideo: 'play_1080p.mp4' },
      preview: { type: 'string', stackiVideo: true },
      odd: { type: 'string', stackiVideo: '../x' },
      title: { type: 'string' },
    },
    required: ['title'],
  };
  const byName = new Map(astroSchemaFields(schema, new Map()).map((field) => [field.name, field.type]));
  assert.deepEqual(byName.get('video'), { kind: 'string', options: [], video: { file: 'play_1080p.mp4' } });
  assert.deepEqual(byName.get('preview'), { kind: 'string', options: [], video: { file: 'play_720p.mp4' } });
  assert.deepEqual(byName.get('odd'), { kind: 'string', options: [], video: { file: 'play_720p.mp4' } }, 'a mark naming no plain file takes the default');
  assert.equal(Reflect.get(byName.get('title') ?? {}, 'video'), undefined);
  assert.deepEqual(parseRemoteType({ kind: 'string', options: [], video: { file: 'playlist.m3u8' } }), {
    kind: 'string',
    options: [],
    video: { file: 'playlist.m3u8' },
  });
  assert.throws(() => parseRemoteType({ kind: 'number', options: [], video: { file: 'play_720p.mp4' } }), /video/);
  assert.throws(() => parseRemoteType({ kind: 'string', options: [], video: { file: '../../x' } }), /video/);
});
