// Bunny Stream through its HTTP API (https://docs.bunny.net/reference/video_list):
// a video library holds videos, not files. Each video has an id (its `guid`),
// and Bunny encodes what it is sent and serves the result from the library's
// CDN host as `{guid}/playlist.m3u8`, `{guid}/play_720p.mp4` and the like. The
// library's API key goes in an `AccessKey` header.
//
// The Assets panel sees a library as one folder of files named `{guid}.mp4`:
// listing, previewing, picking and deleting work as for any host. A library has
// no folders and no rename or copy, so those are refused with a sentence that
// says so. A big video is not uploaded here, through this process: a video
// field sends it straight from the browser to Bunny. This process only makes
// the empty video and signs its TUS upload with the library's key
// (videoUploadTicket); the key stays here.

import { assert } from '../../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { described, type Described } from '../../../shared/properties/i18n/messageRef';
import {
  BUNNY_TUS_ENDPOINT,
  MEDIA_ORDER_FILE,
  VIDEO_DEFAULT_FILE,
  VIDEO_UPLOAD_LIMITS,
  type MediaConnection,
  type MediaSecret,
  type VideoUploadTicket,
} from '../../../shared/properties/mediaHosting';
import { MEDIA_HTTP_LIMITS, MediaHostError, expectOk, readListing, readText, send, statusProblem, type MediaFetch, type MediaRequest } from './mediaHttp';
import type { MediaStore, StoredFile } from './mediaStore';
import { sha256Hex } from './sigV4';

export type BunnyStreamConnection = Extract<MediaConnection, { readonly kind: 'bunnyStream' }>;

/** Bunny Stream's API host; every library is a path below it. */
export const BUNNY_STREAM_API = 'https://video.bunnycdn.com';

export const BUNNY_STREAM_LIMITS = {
  // Bunny's largest listing page.
  itemsPerPage: 1000,
} as const satisfies Record<string, number>;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VIDEO_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.mp4$/;

/** A video's id, checked: it is a path segment of every address made from it. */
export function parseVideoGuid(input: unknown): string {
  if (typeof input !== 'string' || !GUID.test(input)) {
    throw new MediaHostError(described('cmsBackend.media.streamUnreadable'), 0);
  }
  return input;
}

/** The address of one of a video's files on the library's CDN host. */
export function bunnyStreamFileURL(publicBaseUrl: string, guid: string, file: string): string {
  assert(GUID.test(guid), 'A video file address is made from a video id');
  assert(/^[a-z0-9_.]+$/.test(file), 'A video file is one plain path segment');
  return `${publicBaseUrl}/${guid}/${file}`;
}

/** The title a video is created with: the file's name without its extension, bounded. */
export function videoTitleOf(name: string): string {
  const dot = name.lastIndexOf('.');
  const title = (dot > 0 ? name.slice(0, dot) : name).trim();
  return title === '' ? 'Video' : title;
}

export function bunnyStreamStore(connection: Pick<BunnyStreamConnection, 'libraryId' | 'publicBaseUrl'>, accessKey: string, fetcher: MediaFetch): MediaStore {
  assert(accessKey.length > 0, 'Bunny Stream needs its library API key');
  assert(/^[0-9]+$/.test(connection.libraryId), 'A library id is a number');
  const library = `${BUNNY_STREAM_API}/library/${connection.libraryId}/videos`;
  const request = (method: MediaRequest['method'], url: string, extra: Readonly<Record<string, string>>, body?: Uint8Array): Promise<Response> =>
    send(fetcher, {
      method,
      url,
      headers: { AccessKey: accessKey, accept: 'application/json', ...extra },
      body,
      timeoutMs: body === undefined ? MEDIA_HTTP_LIMITS.requestTimeoutMs : MEDIA_HTTP_LIMITS.transferTimeoutMs,
    });
  // Every store call answers a promise, so a refusal is a rejected one, never a throw the caller does not await.
  const unsupported = (): Promise<never> => Promise.reject(new MediaHostError(described('cmsBackend.media.streamUnsupported'), 0));
  const videos = async (): Promise<readonly StoredFile[]> => {
    const files: StoredFile[] = [];
    const seen = new Set<string>();
    // Newest first, a page at a time, until the library ends (or a page brings nothing new).
    for (let page = 1; page <= PLATFORM_LIMITS.arrayLengthMax; page++) {
      const response = await request('GET', `${library}?page=${page}&itemsPerPage=${BUNNY_STREAM_LIMITS.itemsPerPage}&orderBy=date`, {});
      await expectOk(response, describeFailure);
      const listed = parseVideoPage(JSON.parse(await readListing(response)));
      const fresh = listed.files.filter((file) => !seen.has(file.name));
      for (const file of fresh) {
        seen.add(file.name);
        files.push(file);
      }
      if (listed.files.length < BUNNY_STREAM_LIMITS.itemsPerPage || files.length >= listed.total || fresh.length === 0) {
        break;
      }
    }
    return files;
  };
  return {
    // i18n-ignore: Brand name of the media host.
    host: 'Bunny Stream',
    async list(folder) {
      if (folder !== '') {
        return { folders: [], files: [], truncated: false };
      }
      return { folders: [], files: await videos(), truncated: false };
    },
    keysUnder: () => unsupported(),
    // The only file the panel reads is a folder's order, which a library does not keep: it lists newest first.
    read: () => Promise.resolve(undefined),
    async write(key, bytes) {
      assert(bytes.length <= MEDIA_HTTP_LIMITS.fileBytesMax, 'An upload is bounded');
      if (key === MEDIA_ORDER_FILE || key.includes('/')) {
        return unsupported();
      }
      const guid = await createVideo(request, library, videoTitleOf(key));
      const response = await request('PUT', `${library}/${guid}`, { 'content-type': 'application/octet-stream' }, bytes);
      await expectOk(response, describeFailure);
      await response.body?.cancel();
    },
    copy: () => unsupported(),
    async remove(key) {
      const guid = guidOfKey(key);
      const response = await request('DELETE', `${library}/${guid}`, {});
      if (response.status !== 404) {
        await expectOk(response, describeFailure);
      }
      await response.body?.cancel();
    },
    createFolder: () => unsupported(),
    removeFolder: () => unsupported(),
    publicURL: (key) => bunnyStreamFileURL(connection.publicBaseUrl, guidOfKey(key), VIDEO_DEFAULT_FILE),
  };
}

type StreamRequest = (method: MediaRequest['method'], url: string, extra: Readonly<Record<string, string>>, body?: Uint8Array) => Promise<Response>;

/** Makes an empty video with this title and answers its id; its bytes come after, in one PUT or by TUS. */
async function createVideo(request: StreamRequest, library: string, title: string): Promise<string> {
  assert(title.length > 0, 'A video has a title');
  const body = new TextEncoder().encode(JSON.stringify({ title }));
  const response = await request('POST', library, { 'content-type': 'application/json' }, body);
  await expectOk(response, describeFailure);
  const made: unknown = JSON.parse(await readText(response));
  return parseVideoGuid(typeof made === 'object' && made !== null ? Reflect.get(made, 'guid') : undefined);
}

/** The server half of a video field's upload: an empty video, and the signature the browser sends its file with. */
export async function videoUploadTicket(
  connection: Pick<BunnyStreamConnection, 'libraryId' | 'publicBaseUrl'>,
  accessKey: string,
  options: { readonly fetch: MediaFetch; readonly now: () => Date; readonly title: string },
): Promise<VideoUploadTicket> {
  assert(accessKey.length > 0, 'An upload is signed with the library API key');
  const library = `${BUNNY_STREAM_API}/library/${connection.libraryId}/videos`;
  const videoId = await createVideo(
    (method, url, extra, body) =>
      send(options.fetch, {
        method,
        url,
        headers: { AccessKey: accessKey, accept: 'application/json', ...extra },
        body,
        timeoutMs: MEDIA_HTTP_LIMITS.requestTimeoutMs,
      }),
    library,
    options.title,
  );
  const expires = Math.floor(options.now().getTime() / 1000) + VIDEO_UPLOAD_LIMITS.ticketSeconds;
  return {
    endpoint: BUNNY_TUS_ENDPOINT,
    libraryId: connection.libraryId,
    videoId,
    expires,
    signature: tusSignature({ libraryId: connection.libraryId, accessKey, expires, videoId }),
    publicBaseUrl: connection.publicBaseUrl,
  };
}

/** Bunny's TUS signature: SHA-256 of library id, API key, expiry and video id, joined as they are. */
export function tusSignature(parts: { readonly libraryId: string; readonly accessKey: string; readonly expires: number; readonly videoId: string }): string {
  const signature = sha256Hex(`${parts.libraryId}${parts.accessKey}${parts.expires}${parts.videoId}`);
  assert(signature.length === VIDEO_UPLOAD_LIMITS.signatureChars, 'A signature is one SHA-256');
  return signature;
}

/** A ticket for a saved connection, which must be a video library: a bucket or storage zone takes no TUS upload. */
export function videoUploadTicketFor(
  connection: MediaConnection,
  secret: MediaSecret,
  options: { readonly fetch: MediaFetch; readonly now: () => Date; readonly title: string },
): Promise<VideoUploadTicket> {
  if (connection.kind !== 'bunnyStream' || secret.kind !== 'accessKey') {
    throw new MediaHostError(described('cmsBackend.media.notVideoLibrary', { label: connection.label }), 0);
  }
  return videoUploadTicket(connection, secret.accessKey, options);
}

function guidOfKey(key: string): string {
  const guid = VIDEO_FILE.exec(key)?.[1];
  if (guid === undefined) {
    throw new MediaHostError(described('cmsBackend.media.fileGone'), 404);
  }
  return guid;
}

/** One page of a library's listing: its videos as files, and how many the library holds. */
export function parseVideoPage(input: unknown): { readonly files: readonly StoredFile[]; readonly total: number } {
  const items: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, 'items') : undefined;
  const total: unknown = typeof input === 'object' && input !== null ? Reflect.get(input, 'totalItems') : undefined;
  if (!Array.isArray(items) || typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) {
    throw new MediaHostError(described('cmsBackend.media.streamUnreadable'), 0);
  }
  const videos: readonly unknown[] = items;
  return { files: videos.map(parseVideo), total };
}

function parseVideo(input: unknown): StoredFile {
  if (typeof input !== 'object' || input === null) {
    throw new MediaHostError(described('cmsBackend.media.streamUnreadable'), 0);
  }
  const guid = parseVideoGuid(Reflect.get(input, 'guid'));
  const size: unknown = Reflect.get(input, 'storageSize');
  const uploaded: unknown = Reflect.get(input, 'dateUploaded');
  return {
    name: `${guid}.mp4`,
    sizeBytes: typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : undefined,
    modified: typeof uploaded === 'string' ? bunnyTime(uploaded) : undefined,
  };
}

// Bunny writes its times without a zone; they are UTC.
function bunnyTime(value: string): string | undefined {
  const zoned = /(Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`;
  const time = Date.parse(zoned);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

function describeFailure(status: number, body: string): Described {
  let detail = '';
  try {
    const parsed: unknown = JSON.parse(body);
    const message: unknown = typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'Message') : undefined;
    // i18n-ignore: The host's own words, appended to the translated sentence.
    detail = typeof message === 'string' ? ` Bunny said: ${message}` : '';
  } catch {
    // Not every refusal has a JSON body.
  }
  return statusProblem(status, detail);
}
