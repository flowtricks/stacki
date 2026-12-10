// A file sent by TUS (https://tus.io/protocols/resumable-upload), the
// resumable upload Bunny Stream takes from a browser: one POST makes the
// upload, then PATCH requests send the file in pieces, each starting where the
// server says the last one ended. A piece that fails is retried after asking
// the server (HEAD) how much it already has, so a dropped connection costs one
// piece, not the whole film. Nothing here holds the file in memory: each piece
// is a slice of the File, read by the browser as it is sent.
//
// The transport is injected: the browser's is XMLHttpRequest, which reports
// progress while a piece is being sent, where fetch() cannot.

import { assert } from '../../shared/core/assert';

export const TUS_LIMITS = {
  // A piece small enough that a retry is cheap, large enough that a film is a few hundred requests.
  chunkBytes: 32 * 1024 * 1024,
  // Failed attempts in a row before the upload gives up.
  retriesMax: 4,
  retryDelaysMs: [1000, 3000, 10_000, 30_000],
} as const;

export interface TusRequest {
  readonly method: 'POST' | 'PATCH' | 'HEAD';
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body?: Blob | undefined;
}

export interface TusResponse {
  readonly status: number;
  header(name: string): string | undefined;
}

/** Sends one request; `onSent` hears how many bytes of its body have gone. */
export type TusTransport = (request: TusRequest, options: { readonly signal: AbortSignal; readonly onSent: (bytes: number) => void }) => Promise<TusResponse>;

export interface TusUpload {
  readonly endpoint: string;
  readonly file: Blob;
  /** Sent with every request: Bunny's signature, expiry, video and library. */
  readonly headers: Readonly<Record<string, string>>;
  /** Plain values; each is base64-encoded into Upload-Metadata. */
  readonly metadata: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
  readonly onProgress: (sentBytes: number, totalBytes: number) => void;
  readonly transport?: TusTransport;
  readonly wait?: (ms: number) => Promise<void>;
  readonly chunkBytes?: number;
}

export class TusError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Sends the whole file; resolves when the server holds every byte, rejects when it refuses or the signal aborts. */
export async function tusUpload(upload: TusUpload): Promise<void> {
  const transport = upload.transport ?? xhrTransport;
  const wait = upload.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const chunkBytes = upload.chunkBytes ?? TUS_LIMITS.chunkBytes;
  const total = upload.file.size;
  assert(chunkBytes > 0, 'A piece has bytes');
  const base = { ...upload.headers, 'Tus-Resumable': '1.0.0' };
  const send = (request: TusRequest, onSent: (bytes: number) => void = () => undefined) => transport(request, { signal: upload.signal, onSent });
  const created = await withRetries(upload, wait, () =>
    send({ method: 'POST', url: upload.endpoint, headers: { ...base, 'Upload-Length': String(total), 'Upload-Metadata': encodeMetadata(upload.metadata) } }),
  );
  expectStatus(created, [201], 'create');
  const location = created.header('Location');
  if (location === undefined || location === '') {
    throw new TusError('The upload server did not say where to send the file.', created.status);
  }
  const address = new URL(location, upload.endpoint).toString();
  let offset = 0;
  upload.onProgress(0, total);
  // Each pass sends one piece from the server's offset; the offset only grows, so the loop ends.
  for (let pieces = 0; offset < total; pieces++) {
    assert(pieces <= Math.ceil(total / chunkBytes) * (TUS_LIMITS.retriesMax + 1), 'An upload sends a bounded number of pieces');
    const start = offset;
    const piece = upload.file.slice(start, Math.min(total, start + chunkBytes));
    offset = await withRetries(
      upload,
      wait,
      async () => {
        const sent = await send(
          {
            method: 'PATCH',
            url: address,
            headers: { ...base, 'Upload-Offset': String(start), 'Content-Type': 'application/offset+octet-stream' },
            body: piece,
          },
          (bytes) => upload.onProgress(Math.min(total, start + bytes), total),
        );
        expectStatus(sent, [204], 'send');
        return serverOffset(sent);
      },
      // After a failure, the server's own count says where the next piece starts.
      async () => {
        const head = await send({ method: 'HEAD', url: address, headers: base });
        expectStatus(head, [200, 204], 'resume');
        return serverOffset(head);
      },
    );
    if (offset <= start && offset < total) {
      throw new TusError('The upload server took none of the file.', 0);
    }
    upload.onProgress(offset, total);
  }
  assert(offset === total, 'An upload ends with every byte sent');
}

// Runs a step, retrying it after a pause when the network or the server failed; a refusal (4xx) is final.
async function withRetries<T>(
  upload: Pick<TusUpload, 'signal'>,
  wait: (ms: number) => Promise<void>,
  step: () => Promise<T>,
  recover?: () => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt <= TUS_LIMITS.retriesMax; attempt++) {
    try {
      return await step();
    } catch (error: unknown) {
      if (upload.signal.aborted || attempt === TUS_LIMITS.retriesMax || !retryable(error)) {
        throw error;
      }
    }
    await wait(TUS_LIMITS.retryDelaysMs[attempt] ?? TUS_LIMITS.retryDelaysMs[TUS_LIMITS.retryDelaysMs.length - 1] ?? 1000);
    if (recover !== undefined) {
      try {
        return await recover();
      } catch (error: unknown) {
        if (upload.signal.aborted || !retryable(error)) {
          throw error;
        }
      }
    }
  }
  // The last attempt either answers or throws, so the loop never runs out.
  throw new TusError('The upload failed after every retry.', 0);
}

function retryable(error: unknown): boolean {
  if (error instanceof TusError) {
    return error.status === 0 || error.status === 409 || error.status === 423 || error.status === 429 || error.status >= 500;
  }
  return true;
}

function expectStatus(response: TusResponse, wanted: readonly number[], step: 'create' | 'send' | 'resume'): void {
  if (!wanted.includes(response.status)) {
    throw new TusError(`The upload server refused to ${step} the upload (${response.status}).`, response.status);
  }
}

function serverOffset(response: TusResponse): number {
  const value = Number(response.header('Upload-Offset'));
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TusError('The upload server did not say how much of the file it has.', response.status);
  }
  return value;
}

/** TUS metadata: `key base64value` pairs, comma separated. */
export function encodeMetadata(metadata: Readonly<Record<string, string>>): string {
  const encoded = Object.entries(metadata)
    .map(([key, value]) => {
      assert(/^[a-zA-Z0-9]+$/.test(key), 'A metadata key is plain');
      const bytes = new TextEncoder().encode(value);
      let binary = '';
      for (const byte of bytes) {
        binary += String.fromCharCode(byte);
      }
      return `${key} ${btoa(binary)}`;
    })
    .join(',');
  return encoded;
}

/** The browser's transport: XMLHttpRequest, for its upload progress. */
export const xhrTransport: TusTransport = (request, options) =>
  new Promise<TusResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(request.method, request.url);
    for (const [name, value] of Object.entries(request.headers)) {
      xhr.setRequestHeader(name, value);
    }
    const abort = () => xhr.abort();
    options.signal.addEventListener('abort', abort, { once: true });
    xhr.upload.onprogress = (event) => options.onSent(event.loaded);
    xhr.onload = () => {
      options.signal.removeEventListener('abort', abort);
      resolve({ status: xhr.status, header: (name) => xhr.getResponseHeader(name) ?? undefined });
    };
    xhr.onerror = () => {
      options.signal.removeEventListener('abort', abort);
      reject(new TusError('The connection to the upload server failed.', 0));
    };
    xhr.onabort = () => {
      options.signal.removeEventListener('abort', abort);
      reject(new DOMException('The upload was cancelled.', 'AbortError'));
    };
    if (request.body === undefined) {
      xhr.send();
    } else {
      xhr.send(request.body);
    }
  });
