// A video upload that goes straight from the browser to Bunny Stream, past
// Stacki's own process: the main process (or the Studio server) makes the
// video and signs the upload with the library's key, and answers this ticket,
// which holds a signature that is good for this one video until it expires,
// never the key itself. The browser then sends the file by TUS
// (src/lib/tusUpload.ts), in pieces and with no size bound of Stacki's.

import { record, text } from '../core/boundary';
import { assert } from '../core/assert';
import { parseMediaURL } from './mediaHosting';

/** The file a video's link names unless its field says otherwise: an MP4 every browser plays, which Bunny makes when MP4 fallback is on. */
export const VIDEO_DEFAULT_FILE = 'play_720p.mp4';

/** Bunny's TUS endpoint; a ticket never points anywhere else. */
export const BUNNY_TUS_ENDPOINT = 'https://video.bunnycdn.com/tusupload';

export const VIDEO_UPLOAD_LIMITS = {
  signatureChars: 64,
  // Long enough for a large film on a slow line; Bunny accepts any expiry.
  ticketSeconds: 24 * 60 * 60,
} as const satisfies Record<string, number>;

export interface VideoUploadTicket {
  readonly endpoint: typeof BUNNY_TUS_ENDPOINT;
  readonly libraryId: string;
  readonly videoId: string;
  /** Unix seconds after which Bunny refuses the signature. */
  readonly expires: number;
  /** SHA-256 of library id, key, expiry and video id, as Bunny's TUS upload asks. */
  readonly signature: string;
  /** The library's CDN host, where the encoded video is served. */
  readonly publicBaseUrl: string;
}

/** The headers Bunny's TUS endpoint authorizes an upload with. */
export function ticketHeaders(ticket: VideoUploadTicket): Readonly<Record<string, string>> {
  return {
    AuthorizationSignature: ticket.signature,
    AuthorizationExpire: String(ticket.expires),
    VideoId: ticket.videoId,
    LibraryId: ticket.libraryId,
  };
}

export function parseVideoUploadTicket(input: unknown): VideoUploadTicket {
  const value = record(input);
  if (value['endpoint'] !== BUNNY_TUS_ENDPOINT) {
    throw new Error('Invalid video upload endpoint.');
  }
  const libraryId = text(value['libraryId']);
  const videoId = text(value['videoId']);
  const signature = text(value['signature']);
  const expires = value['expires'];
  if (!/^[1-9][0-9]{0,11}$/.test(libraryId)) {
    throw new Error('Invalid video library.');
  }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(videoId)) {
    throw new Error('Invalid video id.');
  }
  if (!/^[0-9a-f]{64}$/.test(signature)) {
    throw new Error('Invalid upload signature.');
  }
  if (typeof expires !== 'number' || !Number.isSafeInteger(expires) || expires <= 0) {
    throw new Error('Invalid upload expiry.');
  }
  assert(signature.length === VIDEO_UPLOAD_LIMITS.signatureChars, 'A signature is one SHA-256');
  return { endpoint: BUNNY_TUS_ENDPOINT, libraryId, videoId, expires, signature, publicBaseUrl: parseMediaURL(value['publicBaseUrl'], 'CDN host') };
}

/** The title a new video is made with, as the field sends it. */
export function parseVideoTitle(input: unknown): string {
  const title = text(input).trim();
  if (title.length === 0) {
    throw new Error('Invalid video title.');
  }
  return title;
}
