// Online font search and previews, through safeFetch only (docs/safe-fetch.md): https, two allowed hosts
// (fontCatalog.ts, CATALOG_HOSTS), bounded size and time, no cookies, no redirects followed. The catalog is the
// whole list, downloaded once and kept for a day (in memory, and on disk so an offline search still works and
// says the list's date); searching filters it on the person's computer, so what they type never leaves it.
// A preview downloads one face's WOFF2 file, built from checked parts (never a link from a reply), reads it in
// the separate reading process (fontReader.ts) to prove it is the font it claims, and hands the bytes to the
// screen, which draws them with `FontFace` from memory: no remote CSS or font is ever loaded into the page.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok } from '../../../shared/core/result';
import {
  CATALOG_LIMITS,
  CATALOG_URL,
  isCatalogHostUrl,
  parseCatalog,
  parseCatalogReply,
  previewUrlOf,
  type FontCatalog,
  type OnlinePreviewRequest,
} from '../../../shared/properties/fonts/fontCatalog';
import type { FontError, FontsResult } from '../../../shared/properties/fonts/fontsContract';
import type { FetchProblem } from '../../../shared/properties/safeFetch/fetchProblem';
import type { SafeFetch } from '../../lib/safeFetch/safeFetcher';
import type { FontReader } from './fontReader';

export interface OnlineFonts {
  readonly catalog: () => Promise<FontsResult<FontCatalog>>;
  readonly preview: (request: OnlinePreviewRequest) => Promise<FontsResult<{ readonly bytes: Uint8Array }>>;
}

export interface OnlineOptions {
  readonly fetch: SafeFetch;
  readonly reader: FontReader;
  /** Where the downloaded list is kept between runs; undefined keeps it in memory only. */
  readonly cacheFile: string | undefined;
  readonly now: () => number;
  readonly timeoutMs: number;
}

/** Previews kept in memory, newest last: a person comparing a few families does not download them twice. */
const PREVIEWS_KEPT_MAX = 24;

/** Network trouble reads "couldn't reach"; anything the reply itself got wrong reads "unexpected". */
export function onlineErrorOf(problem: FetchProblem): FontError {
  switch (problem.code) {
    case 'connect-failure':
    case 'dns-failure':
    case 'timeout':
    case 'tls-failure':
    case 'busy':
    case 'rate-limited':
      return { code: 'online-unreachable' };
    case 'http-status':
      return { code: problem.status === 404 ? 'not-found' : 'online-unexpected' };
    case 'bad-address':
    case 'bad-content-type':
    case 'bad-header':
    case 'bad-redirect':
    case 'bad-response':
    case 'blocked-address':
    case 'blocked-port':
    case 'blocked-scheme':
    case 'credentials-in-address':
    case 'too-large':
    case 'too-many-redirects':
      return { code: 'online-unexpected' };
    default: {
      const exhaustive: never = problem;
      return exhaustive;
    }
  }
}

function readCache(file: string | undefined): FontCatalog | undefined {
  if (file === undefined) {
    return undefined;
  }
  try {
    if (fs.statSync(file).size > CATALOG_LIMITS.bodyBytesMax * 2) {
      return undefined;
    }
    return parseCatalogReply(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    return undefined;
  }
}

function writeCache(file: string | undefined, catalog: FontCatalog): void {
  if (file === undefined) {
    return;
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(catalog));
    fs.renameSync(temporary, file);
  } catch (failure: unknown) {
    // The list still works from memory; the next run downloads it again.
    console.warn('The font list could not be kept on disk.', failure);
  }
}

function decodeJson(bytes: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

export function createOnlineFonts(options: OnlineOptions): OnlineFonts {
  assert(options.timeoutMs > 0, 'Online requests have a deadline');
  let kept: FontCatalog | undefined;
  let loading: Promise<FontsResult<FontCatalog>> | undefined;
  const previews = new Map<string, Uint8Array>();

  const download = async (): Promise<FontsResult<FontCatalog>> => {
    assert(isCatalogHostUrl(CATALOG_URL), 'The catalog is on an allowed host');
    const reply = await options.fetch({
      url: CATALOG_URL,
      expect: 'json',
      redirects: 'report',
      statuses: 'success',
      body: { mode: 'whole', bytesMax: CATALOG_LIMITS.bodyBytesMax },
      secretHeaders: [],
      reach: 'public',
      timeoutMs: options.timeoutMs,
    });
    if (!reply.ok) {
      return err(onlineErrorOf(reply.error));
    }
    if (reply.value.status !== 200) {
      return err({ code: 'online-unexpected' });
    }
    const parsed = parseCatalog(decodeJson(reply.value.body));
    if (parsed.kind === 'refused') {
      return err({ code: 'online-unexpected' });
    }
    const catalog: FontCatalog = { fetchedMs: options.now(), families: parsed.families };
    writeCache(options.cacheFile, catalog);
    return ok(catalog);
  };

  const catalog = async (): Promise<FontsResult<FontCatalog>> => {
    kept ??= readCache(options.cacheFile);
    if (kept !== undefined && options.now() - kept.fetchedMs < CATALOG_LIMITS.freshMsMax) {
      return ok(kept);
    }
    loading ??= download().finally(() => {
      loading = undefined;
    });
    const downloaded = await loading;
    if (downloaded.ok) {
      kept = downloaded.value;
      return downloaded;
    }
    // An older list beats none: the screen shows its date.
    return kept === undefined ? downloaded : ok(kept);
  };

  const preview = async (request: OnlinePreviewRequest): Promise<FontsResult<{ readonly bytes: Uint8Array }>> => {
    const url = previewUrlOf(request);
    assert(isCatalogHostUrl(url), 'A preview is on an allowed host');
    const known = previews.get(url);
    if (known !== undefined) {
      return ok({ bytes: known });
    }
    const reply = await options.fetch({
      url,
      expect: 'font',
      redirects: 'report',
      statuses: 'success',
      body: { mode: 'whole', bytesMax: CATALOG_LIMITS.previewBytesMax },
      secretHeaders: [],
      reach: 'public',
      timeoutMs: options.timeoutMs,
    });
    if (!reply.ok) {
      return err(onlineErrorOf(reply.error));
    }
    if (reply.value.status !== 200) {
      return err({ code: 'online-unexpected' });
    }
    const bytes = reply.value.body;
    const read = await options.reader(bytes);
    if (read.kind !== 'font' || read.metadata.format !== 'woff2') {
      return err({ code: 'online-unexpected' });
    }
    previews.set(url, bytes);
    for (const oldest of previews.keys()) {
      if (previews.size <= PREVIEWS_KEPT_MAX) {
        break;
      }
      previews.delete(oldest);
    }
    return ok({ bytes });
  };

  return { catalog, preview };
}
