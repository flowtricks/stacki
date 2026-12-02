// The text of `src/loaders/sheet-link.ts`, the loader Stacki writes into a project for a "Google Sheet or CSV link"
// source. It fetches the sheet's CSV when Astro syncs content (dev start, build, Stacki's Refresh in dev) and reads
// it with the CSV codec the table-file loader already holds (`./table-file`, csvLoaderSource.ts), so a sheet's rows
// become entries exactly as a CSV file's do. It needs nothing but Astro and Node.
//
// Rules this text keeps, and why (docs/cms-sources-sheet.md):
//   - It cannot use Stacki's safeFetch (the site does not have Stacki), so it carries its own small guard: https
//     only, no user name or password, and redirects followed by hand (at most 3) only to the hosts the link allows:
//     a Google link to docs.google.com and Google's CSV download hosts (*.googleusercontent.com), any other link to
//     its own host. Private-address blocking is not repeated here: the site's owner chose the link.
//   - One deadline (15 s) covers every hop and the body; the body stops at 8 MB, counted while it streams.
//   - A web page instead of CSV is refused in words; from Google it means the sheet is not shared.
//   - Keep last good (plan decision 5): when the fetch or the CSV fails, the rows Astro kept from the last sync stay
//     and the build log warns. With none kept (a clean CI build, or the first build after the content config
//     changed, which clears Astro's store: facts §3) the copy saved in the project (`snapshot`) is read instead.
//     With neither, the build fails, naming only the link's host.
//   - A schema mismatch (a column renamed in the sheet) is never hidden: parseData throws and the build fails.
//   - Messages name the host only, never the path or query: a link's query can carry a key.
//
// The template avoids backticks and `${` so it can sit in String.raw unchanged.

/** Bumped whenever the text below changes in a way an existing project file should receive. */
export const SHEET_LOADER_VERSION = 1;

export const SHEET_LOADER_PATH = 'src/loaders/sheet-link.ts';

export const SHEET_LOADER_SOURCE = String.raw`// stacki:source sheet-link v1. Written by Stacki; safe to edit.
// Fetches a shared Google Sheet, or any public CSV link, when Astro syncs content, and reads it the
// way Stacki does. This file is yours: edit it freely. Stacki only updates it while it is unchanged.
// It needs nothing but Astro and Node.

import { readFileSync } from 'node:fs';
import type { Loader, LoaderContext } from 'astro/loaders';
import { readTable, tableEntries, type TableDelimiter, type TableHeader } from './table-file';

export interface SheetLoaderOptions {
  /** The CSV address Stacki made from the link you pasted. */
  readonly url: string;
  /** The column whose values become each entry's id (as a slug). */
  readonly idColumn: string;
  readonly delimiter?: TableDelimiter;
  readonly header?: TableHeader;
  /** A copy of the rows saved in this project, read when the sheet can't be reached and no earlier rows are kept. */
  readonly snapshot?: string;
}

const LIMITS = { bytesMax: 8388608, timeoutMs: 15000, redirectsMax: 3 };
const GOOGLE_HOST = 'docs.google.com';
const CSV_TYPES = ['text/csv', 'application/csv', 'text/tab-separated-values', 'text/plain', 'application/vnd.ms-excel'];
const REDIRECTS = [301, 302, 303, 307, 308];

export class SheetFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetFetchError';
  }
}

/** Why a hop may not be fetched, or undefined when it may. The first hop is the link itself. */
export function refusedHop(hop: URL, link: URL): string | undefined {
  if (hop.protocol !== 'https:') {
    return 'Only https links are fetched.';
  }
  if (hop.username !== '' || hop.password !== '') {
    return 'A link with a user name or password is not fetched.';
  }
  return hostAllowed(hop.hostname, link.hostname) ? undefined : 'The sheet moved to ' + hop.hostname + ', which this source does not allow.';
}

/** A Google link may land on Google's CSV download hosts; any other link stays on its own host. */
export function hostAllowed(host: string, linkHost: string): boolean {
  if (host === linkHost) {
    return true;
  }
  return linkHost === GOOGLE_HOST && (host === GOOGLE_HOST || host.endsWith('.googleusercontent.com'));
}

/** The media type of a Content-Type header, lower case, without parameters. */
export function mediaTypeOf(header: string | null): string | undefined {
  const type = (header ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return type === '' ? undefined : type;
}

/** The sheet's CSV, or SheetFetchError in words naming only the host. undefined when the server says it is unchanged. */
export async function fetchSheet(link: string, etag: string | undefined): Promise<{ readonly text: string; readonly etag: string | undefined } | undefined> {
  const first = new URL(link);
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), LIMITS.timeoutMs);
  try {
    let hop = first;
    for (let redirects = 0; redirects <= LIMITS.redirectsMax; redirects += 1) {
      const refused = refusedHop(hop, first);
      if (refused !== undefined) {
        throw new SheetFetchError(refused);
      }
      const headers: Record<string, string> = { accept: 'text/csv, text/plain;q=0.5' };
      if (etag !== undefined && redirects === 0) {
        headers['if-none-match'] = etag;
      }
      const response = await fetch(hop, { redirect: 'manual', signal: deadline.signal, headers });
      const location = response.headers.get('location');
      if (REDIRECTS.includes(response.status) && location !== null) {
        await response.body?.cancel();
        hop = new URL(location, hop);
        continue;
      }
      if (response.status === 304) {
        await response.body?.cancel();
        return undefined;
      }
      return { text: await csvText(response, first), etag: response.headers.get('etag') ?? undefined };
    }
    throw new SheetFetchError('The link redirected more than ' + LIMITS.redirectsMax + ' times.');
  } catch (error) {
    if (deadline.signal.aborted) {
      throw new SheetFetchError(first.hostname + ' did not answer within ' + LIMITS.timeoutMs / 1000 + ' seconds.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function csvText(response: Response, first: URL): Promise<string> {
  const google = first.hostname === GOOGLE_HOST;
  const type = mediaTypeOf(response.headers.get('content-type'));
  if (google && (response.status === 401 || response.status === 403 || type === 'text/html')) {
    await response.body?.cancel();
    throw new SheetFetchError("This sheet isn't shared. Set it to 'Anyone with the link can view'.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new SheetFetchError(first.hostname + ' answered ' + response.status + '.');
  }
  if (type !== undefined && !CSV_TYPES.includes(type)) {
    await response.body?.cancel();
    throw new SheetFetchError(type === 'text/html' ? 'The link opens a web page, not a CSV file.' : 'The link did not return a CSV file.');
  }
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > LIMITS.bytesMax) {
    await response.body?.cancel();
    throw new SheetFetchError('The sheet is larger than 8 MB.');
  }
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  if (response.body !== null) {
    const reader = response.body.getReader();
    for (;;) {
      const read = await reader.read();
      if (read.done) {
        break;
      }
      bytes += read.value.byteLength;
      if (bytes > LIMITS.bytesMax) {
        await reader.cancel();
        throw new SheetFetchError('The sheet is larger than 8 MB.');
      }
      chunks.push(read.value);
    }
  }
  const body = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    throw new SheetFetchError('The sheet is not UTF-8 text.');
  }
}

/** The collection loader: sheetLoader({ url: 'https://docs.google.com/…/export?format=csv&gid=0', idColumn: 'slug' }). */
export function sheetLoader(options: SheetLoaderOptions): Loader & { readonly source: ReturnType<typeof sourceOf> } {
  return {
    name: 'stacki-sheet',
    source: sourceOf(options),
    load: (context) => loadSheet(options, context),
  };
}

async function loadSheet(options: SheetLoaderOptions, context: LoaderContext): Promise<void> {
  const { store, meta, logger } = context;
  const host = new URL(options.url).hostname;
  const kept = store.keys().length > 0;
  let text: string;
  let etag: string | undefined;
  try {
    const fetched = await fetchSheet(options.url, kept ? meta.get('etag') : undefined);
    if (fetched === undefined) {
      logger.info('The sheet at ' + host + ' is unchanged.');
      return;
    }
    text = fetched.text;
    etag = fetched.etag;
    // The fetched rows must read before the kept ones are replaced.
    entriesOf(text, options);
  } catch (error) {
    const reason = reasonOf(error);
    if (kept) {
      logger.warn("Couldn't update the sheet from " + host + ': ' + reason + ' Keeping the rows from the last sync.');
      return;
    }
    const saved = snapshotText(options.snapshot, context);
    if (saved === undefined) {
      throw new SheetFetchError("Couldn't fetch the sheet from " + host + ': ' + reason);
    }
    logger.warn("Couldn't fetch the sheet from " + host + ': ' + reason + ' Using the copy saved in ' + options.snapshot + '.');
    text = saved;
    etag = undefined;
  }
  const entries = entriesOf(text, options);
  // Every row is checked against the schema before the kept rows go: a renamed column fails the build loudly.
  const parsed = [];
  for (const entry of entries) {
    parsed.push({ id: entry.id, data: await context.parseData({ id: entry.id, data: entry.data }), digest: context.generateDigest(entry.data) });
  }
  store.clear();
  for (const entry of parsed) {
    store.set(entry);
  }
  if (etag === undefined) {
    meta.delete('etag');
  } else {
    meta.set('etag', etag);
  }
}

// Why a fetch failed, in a sentence: fetch's own "fetch failed" says nothing, so its cause's code is named instead.
function reasonOf(error: unknown): string {
  const failure = typeof error === 'object' && error !== null ? error : { message: String(error) };
  const name = 'name' in failure ? String(failure.name) : '';
  const message = 'message' in failure ? String(failure.message) : String(error);
  if (name !== 'TypeError') {
    return message;
  }
  const cause = 'cause' in failure ? failure.cause : undefined;
  const code = typeof cause === 'object' && cause !== null && 'code' in cause ? String(cause.code) : undefined;
  return code === undefined ? "The sheet's server couldn't be reached." : "The sheet's server couldn't be reached (" + code + ').';
}

function entriesOf(text: string, options: SheetLoaderOptions): { id: string; data: Record<string, string> }[] {
  return tableEntries(readTable(text, { delimiter: options.delimiter ?? 'comma', header: options.header ?? 'first-row' }), options.idColumn);
}

function snapshotText(snapshot: string | undefined, context: LoaderContext): string | undefined {
  if (snapshot === undefined) {
    return undefined;
  }
  try {
    return readFileSync(new URL(snapshot, context.config.root), 'utf8');
  } catch {
    return undefined;
  }
}

// Lets Stacki tell its own loader from any other when it reads content.config.ts. Plain data only.
function sourceOf(options: SheetLoaderOptions) {
  return {
    stacki: 1,
    kind: 'sheet-link',
    url: options.url,
    idColumn: options.idColumn,
    delimiter: options.delimiter ?? 'comma',
    header: options.header ?? 'first-row',
    ...(options.snapshot === undefined ? {} : { snapshot: options.snapshot }),
  };
}
`;
