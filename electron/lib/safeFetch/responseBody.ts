// Reads a reply's body while counting: the encoded bytes off the wire and the decoded bytes after gzip, deflate or
// brotli. Either passing its bound, or the decoded size growing more than `decodeRatioMax` times the encoded one
// (a decompression bomb), stops the read at once; nothing is ever buffered past the bound (AGENTS.md §10).
import type * as http from 'node:http';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream';
import * as zlib from 'node:zlib';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { FetchProblem } from '../../../shared/properties/safeFetch/fetchProblem';
import { problemOfNetworkError } from './networkErrors';
import { SAFE_FETCH_LIMITS } from './safeFetchLimits';

/** `whole`: all of it or `too-large`. `prefix`: at most the first `bytesMax` bytes, the rest left unread. */
export interface BodyPlan {
  readonly mode: 'whole' | 'prefix';
  readonly bytesMax: number;
}

export interface BodyRead {
  readonly bytes: Uint8Array;
  /** True when a prefix read filled its bound; more bytes may have followed. */
  readonly truncated: boolean;
}

export async function readResponseBody(response: http.IncomingMessage, plan: BodyPlan, signal: AbortSignal): Promise<Result<BodyRead, FetchProblem>> {
  assert(Number.isSafeInteger(plan.bytesMax), 'readResponseBody: a whole number of bytes');
  assert(plan.bytesMax > 0, 'readResponseBody: the bound is positive');
  assert(plan.bytesMax <= SAFE_FETCH_LIMITS.bodyBytesMax, 'readResponseBody: the bound is within the module limit');
  const tooLarge: FetchProblem = { code: 'too-large', bytesMax: plan.bytesMax };
  const decoder = decoderOf(response.headers['content-encoding']);
  if (decoder.kind === 'unknown') {
    response.destroy();
    return err({ code: 'bad-response' });
  }
  const declared = Number(response.headers['content-length'] ?? Number.NaN);
  if (plan.mode === 'whole' && Number.isFinite(declared) && declared > plan.bytesMax) {
    response.destroy();
    return err(tooLarge);
  }
  // Without an encoding the iteration below reads the response itself, so the decoded count is the encoded count.
  // With one, the response is piped (flowing) into the decoder, and a second 'data' listener only observes it.
  let encodedBytes = 0;
  const decoded: Readable = decoder.kind === 'none' ? response : pipeline(response, decoder.stream, () => undefined);
  if (decoder.kind === 'stream') {
    response.on('data', (chunk: Buffer) => {
      encodedBytes += chunk.length;
    });
  }
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    // Every chunk carries at least one byte and the bound ends the loop; the deadline destroys the socket, which
    // ends the iteration with an error.
    for await (const chunk of decoded) {
      assert(Buffer.isBuffer(chunk), 'readResponseBody: a body is bytes');
      if (signal.aborted) {
        return err({ code: 'timeout', timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs });
      }
      const room = plan.bytesMax - total;
      if (chunk.length >= room && plan.mode === 'prefix') {
        chunks.push(chunk.subarray(0, room));
        total += room;
        return ok({ bytes: Buffer.concat(chunks, total), truncated: true });
      }
      if (chunk.length > room || encodedBytes > plan.bytesMax) {
        return err(tooLarge);
      }
      chunks.push(chunk);
      total += chunk.length;
      if (decoder.kind === 'stream' && isBomb(total, encodedBytes)) {
        return err(tooLarge);
      }
    }
  } catch (error: unknown) {
    if (signal.aborted) {
      return err({ code: 'timeout', timeoutMs: SAFE_FETCH_LIMITS.totalTimeoutMs });
    }
    return err(problemOfNetworkError(error, 'response'));
  } finally {
    decoded.destroy();
    response.destroy();
  }
  assert(total <= plan.bytesMax, 'readResponseBody: the body stayed within its bound');
  return ok({ bytes: Buffer.concat(chunks, total), truncated: false });
}

/** Whether a decoded body has grown far past what came over the wire. Small bodies are never judged by ratio. */
export function isBomb(decodedBytes: number, encodedBytes: number): boolean {
  if (decodedBytes < SAFE_FETCH_LIMITS.ratioCheckBytesMin) {
    return false;
  }
  return decodedBytes > encodedBytes * SAFE_FETCH_LIMITS.decodeRatioMax;
}

type Decoder =
  { readonly kind: 'none' } | { readonly kind: 'stream'; readonly stream: zlib.Gunzip | zlib.Inflate | zlib.BrotliDecompress } | { readonly kind: 'unknown' };

// One encoding at most: a stacked list ("gzip, br") is not something safeFetch asked for, so it is refused.
function decoderOf(header: string | undefined): Decoder {
  const encoding = (header ?? '').trim().toLowerCase();
  switch (encoding) {
    case '':
    case 'identity':
      return { kind: 'none' };
    case 'gzip':
    case 'x-gzip':
      return { kind: 'stream', stream: zlib.createGunzip() };
    case 'deflate':
      return { kind: 'stream', stream: zlib.createInflate() };
    case 'br':
      return { kind: 'stream', stream: zlib.createBrotliDecompress() };
    default:
      return { kind: 'unknown' };
  }
}
