// Online font search and previews, through safeFetch only (docs/safe-fetch.md): https, the allowed hosts
// (fontCatalog.ts, CATALOG_HOSTS), bounded size and time, no cookies, no redirects followed. Each provider's catalog
// (Fontsource's, Bunny Fonts', Fontshare's, an Adobe Fonts web project's) is its whole list, downloaded once and
// kept for a day (in memory, and on disk so an offline search still works and says the list's date); searching
// filters it on the person's computer, so what they type never leaves it. One loader per catalog in `CATALOG_LOADERS`,
// keyed by the registry's network catalogs (fontProviderRegistry.ts), so a catalog without a loader does not compile.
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
  isCatalogId,
  parseCatalog,
  parseCatalogReply,
  previewUrlOf,
  type CatalogFamily,
  type CatalogParse,
  type FontCatalog,
  type OnlinePreviewRequest,
} from '../../../shared/properties/fonts/fontCatalog';
import {
  adobeProjectUrl,
  BUNNY_LIST_URL,
  fontshareListUrl,
  parseAdobeProject,
  parseBunnyCatalog,
  parseFontsharePage,
} from '../../../shared/properties/fonts/fontProviderCatalogs';
import { CAPABILITY_LIMITS, parseFontsourceAxes, type AxisCapability } from '../../../shared/properties/fonts/fontCapabilities';
import type { NetworkCatalog } from '../../../shared/properties/fonts/fontProviderRegistry';
import type { CatalogRequest } from '../../../shared/properties/fonts/fontProviderRequests';
import type { FontError, FontsResult } from '../../../shared/properties/fonts/fontsContract';
import type { FetchProblem } from '../../../shared/properties/safeFetch/fetchProblem';
import type { SafeFetch } from '../../lib/safeFetch/safeFetcher';
import type { FontReader } from './fontReader';

export interface OnlineFonts {
  /** A provider's list of families; Fontsource's when no request is given (the samples of configured fonts). */
  readonly catalog: (request?: CatalogRequest) => Promise<FontsResult<FontCatalog>>;
  readonly preview: (request: OnlinePreviewRequest) => Promise<FontsResult<{ readonly bytes: Uint8Array }>>;
  /** A Fontsource family's variable axes with their ranges and defaults; empty for a static family (404). */
  readonly variableAxes: (id: string) => Promise<FontsResult<readonly AxisCapability[]>>;
}

/** Families whose axes are kept in memory: a card opens a few. */
const AXES_KEPT_MAX = 64;

export interface OnlineOptions {
  readonly fetch: SafeFetch;
  readonly reader: FontReader;
  /** Where Fontsource's downloaded list is kept between runs (the others beside it); undefined keeps them in memory only. */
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

/** Projects whose lists are kept in memory at once; a person tries one or two. */
const PROJECTS_KEPT_MAX = 8;

type Fetched = { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly error: FontError };
type GetJson = (url: string) => Promise<Fetched>;

/** One catalog's download: every reply parsed into families, or refused. */
type Loader = (get: GetJson, request: CatalogRequest) => Promise<FontsResult<readonly CatalogFamily[]>>;

function familiesOf(parsed: CatalogParse): FontsResult<readonly CatalogFamily[]> {
  return parsed.kind === 'refused' ? err({ code: 'online-unexpected' }) : ok(parsed.families);
}

async function whole(get: GetJson, url: string, parse: (input: unknown) => CatalogParse): Promise<FontsResult<readonly CatalogFamily[]>> {
  const reply = await get(url);
  return reply.ok ? familiesOf(parse(reply.value)) : reply;
}

/** Fontshare's list, page by page while it says there is more, at most `pagesMax` pages. */
async function fontsharePages(get: GetJson): Promise<FontsResult<readonly CatalogFamily[]>> {
  const families: CatalogFamily[] = [];
  for (let page = 0; page < CATALOG_LIMITS.pagesMax; page += 1) {
    const reply = await get(fontshareListUrl(page));
    if (!reply.ok) {
      return reply;
    }
    const parsed = parseFontsharePage(reply.value);
    if (parsed.kind === 'refused') {
      return err({ code: 'online-unexpected' });
    }
    families.push(...parsed.families);
    if (!parsed.more) {
      return families.length === 0 ? err({ code: 'online-unexpected' }) : ok(families);
    }
  }
  // Still more past the bound: the list is not what it was when the bound was set.
  return err({ code: 'online-unexpected' });
}

export const CATALOG_LOADERS: Readonly<Record<NetworkCatalog, Loader>> = {
  fontsource: (get) => whole(get, CATALOG_URL, parseCatalog),
  bunny: (get) => whole(get, BUNNY_LIST_URL, parseBunnyCatalog),
  fontshare: (get) => fontsharePages(get),
  'adobe-kit': (get, request) => {
    assert(request.catalog === 'adobe-kit', 'The Adobe loader reads a web project');
    return whole(get, adobeProjectUrl(request.project), parseAdobeProject);
  },
};

/** Where a catalog is kept on disk: Fontsource's at the given file, each other beside it. */
function cacheFileOf(file: string | undefined, request: CatalogRequest): string | undefined {
  if (file === undefined) {
    return undefined;
  }
  switch (request.catalog) {
    case 'fontsource':
      return file;
    case 'bunny':
    case 'fontshare':
      return file.replace(/\.json$/, `-${request.catalog}.json`);
    case 'adobe-kit':
      return file.replace(/\.json$/, `-adobe-${request.project}.json`);
    default: {
      const exhaustive: never = request;
      return exhaustive;
    }
  }
}

function keyOf(request: CatalogRequest): string {
  return request.catalog === 'adobe-kit' ? `adobe-kit:${request.project}` : request.catalog;
}

export function createOnlineFonts(options: OnlineOptions): OnlineFonts {
  assert(options.timeoutMs > 0, 'Online requests have a deadline');
  const kept = new Map<string, FontCatalog>();
  const loading = new Map<string, Promise<FontsResult<FontCatalog>>>();
  const previews = new Map<string, Uint8Array>();

  const get: GetJson = async (url) => {
    assert(isCatalogHostUrl(url), 'A catalog is on an allowed host');
    const reply = await options.fetch({
      url,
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
    return { ok: true, value: decodeJson(reply.value.body) };
  };

  const download = async (request: CatalogRequest): Promise<FontsResult<FontCatalog>> => {
    const families = await CATALOG_LOADERS[request.catalog](get, request);
    if (!families.ok) {
      return families;
    }
    assert(families.value.length <= CATALOG_LIMITS.familiesMax * 2, 'A downloaded catalog is bounded');
    const catalog: FontCatalog = { fetchedMs: options.now(), families: families.value.slice(0, CATALOG_LIMITS.familiesMax) };
    writeCache(cacheFileOf(options.cacheFile, request), catalog);
    return ok(catalog);
  };

  const catalog = async (asked?: CatalogRequest): Promise<FontsResult<FontCatalog>> => {
    const request: CatalogRequest = asked ?? { catalog: 'fontsource' };
    const key = keyOf(request);
    const known = kept.get(key) ?? readCache(cacheFileOf(options.cacheFile, request));
    if (known !== undefined && options.now() - known.fetchedMs < CATALOG_LIMITS.freshMsMax) {
      kept.set(key, known);
      return ok(known);
    }
    let pending = loading.get(key);
    if (pending === undefined) {
      pending = download(request).finally(() => {
        loading.delete(key);
      });
      loading.set(key, pending);
    }
    const downloaded = await pending;
    if (downloaded.ok) {
      kept.set(key, downloaded.value);
      for (const oldest of kept.keys()) {
        if (kept.size <= PROJECTS_KEPT_MAX + 3) {
          break;
        }
        kept.delete(oldest);
      }
      return downloaded;
    }
    // An older list beats none: the screen shows its date.
    return known === undefined ? downloaded : ok(known);
  };

  const axesKept = new Map<string, readonly AxisCapability[]>();
  const variableAxes = async (id: string): Promise<FontsResult<readonly AxisCapability[]>> => {
    assert(isCatalogId(id), 'Axes are asked for by a catalog id');
    const known = axesKept.get(id);
    if (known !== undefined) {
      return ok(known);
    }
    const url = `https://api.fontsource.org/v1/variable/${id}`;
    assert(isCatalogHostUrl(url), 'Axes are on an allowed host');
    const reply = await options.fetch({
      url,
      expect: 'json',
      redirects: 'report',
      statuses: 'any',
      body: { mode: 'whole', bytesMax: CAPABILITY_LIMITS.axesReplyBytesMax },
      secretHeaders: [],
      reach: 'public',
      timeoutMs: options.timeoutMs,
    });
    if (!reply.ok) {
      return err(onlineErrorOf(reply.error));
    }
    // Fontsource answers 404 for a family with no variable version: it is static.
    const axes = reply.value.status === 404 ? [] : reply.value.status === 200 ? parseFontsourceAxes(decodeJson(reply.value.body)) : undefined;
    if (axes === undefined) {
      return err({ code: 'online-unexpected' });
    }
    axesKept.set(id, axes);
    for (const oldest of axesKept.keys()) {
      if (axesKept.size <= AXES_KEPT_MAX) {
        break;
      }
      axesKept.delete(oldest);
    }
    return ok(axes);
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

  return { catalog, preview, variableAxes };
}
