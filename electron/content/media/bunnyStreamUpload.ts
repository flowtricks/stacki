// The server half of a video field's upload: make an empty video in the
// library, then sign a TUS upload of it with the library's key, so the
// browser can send the file to Bunny itself (shared/properties/videoUpload.ts).
// The key stays here; the browser gets a signature for this one video.

import { assert } from '../../../shared/core/assert';
import { BUNNY_TUS_ENDPOINT, VIDEO_UPLOAD_LIMITS, type VideoUploadTicket } from '../../../shared/properties/videoUpload';
import { described } from '../../../shared/properties/i18n/messageRef';
import type { MediaConnection, MediaSecret } from '../../../shared/properties/mediaHosting';
import { MEDIA_HTTP_LIMITS, MediaHostError, send, type MediaFetch } from './mediaHttp';
import { BUNNY_STREAM_API, createVideo, type BunnyStreamConnection } from './bunnyStreamStore';
import { sha256Hex } from './sigV4';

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
