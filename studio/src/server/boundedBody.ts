// A request body, read with a bound that is checked before any of it is parsed. A declared Content-Length over the bound is refused
// before a byte is read; a body without one (chunked) is counted as it streams and refused the moment it passes the bound, so no
// request holds more than the bound in memory. The whole body is buffered once: JSON.parse needs the complete text.
//
// Every route reads at most SOURCE_REQUEST_BYTES_MAX, except the CMS route, whose table and entry saves carry a data file and read up
// to DATA_FILE_REQUEST_BYTES_MAX (dataFileLimit.ts). Its refusal is the data-file sentence, the same one the editor shows when it
// catches the file before sending.
import type { IncomingMessage } from 'node:http';
import { assert } from '../../vendor/stacki/shared/core/assert';
import { DATA_FILE_REQUEST_BYTES_MAX, SOURCE_REQUEST_BYTES_MAX } from '../shared/dataFileLimit';
import { dataFileTooLarge } from '../shared/dataFileRefusal';

/** The route whose saves carry project data files. */
export const DATA_FILE_ROUTE = '/studio/api/cms';

/** The body of a request to `pathname` as text, within that route's bound. */
export async function routeBody(request: IncomingMessage, pathname: string): Promise<string> {
  if (pathname === DATA_FILE_ROUTE) {
    return (await bodyBytes(request, DATA_FILE_REQUEST_BYTES_MAX, dataFileTooLarge)).toString('utf8');
  }
  return (await bodyBytes(request, SOURCE_REQUEST_BYTES_MAX)).toString('utf8');
}

/** The body of a request, refused with `tooLarge` once it declares or streams more than `bytesMax`. */
export async function bodyBytes(request: IncomingMessage, bytesMax: number, tooLarge: () => Error = () => new Error('Request is too large')): Promise<Buffer> {
  assert(Number.isSafeInteger(bytesMax), 'A request body bound is a whole number of bytes');
  assert(bytesMax > 0, 'A request body bound is positive');
  if (declaredBytes(request) > bytesMax) {
    // Not buffering the body: the rest is drained and dropped while the refusal is sent.
    request.resume();
    throw tooLarge();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const input of request) {
    const value: unknown = input;
    if (!Buffer.isBuffer(value) && typeof value !== 'string') {
      throw new Error('Invalid request chunk');
    }
    const chunk = typeof value === 'string' ? Buffer.from(value) : value;
    size += chunk.length;
    if (size > bytesMax) {
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks, size);
  assert(body.length <= bytesMax, 'A request body stays within its bound');
  return body;
}

// The length a request declares, or zero when it declares none or an unreadable one: the streamed count bounds those.
function declaredBytes(request: IncomingMessage): number {
  const header = request.headers['content-length'];
  if (header === undefined) {
    return 0;
  }
  const bytes = Number(header);
  return Number.isSafeInteger(bytes) ? bytes : 0;
}
