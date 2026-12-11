// Fetching a sheet source's CSV in Stacki (Desktop's main process): every request through safeFetch (SSRF-safe,
// public https only, bounded), redirects followed here by hand under the same host rule the site's generated loader
// keeps (sheetLoaderSource.ts `hostAllowed`): a Google link may land on Google's CSV download hosts, any other link
// stays on its own host. Google's ways of saying "not shared" (a redirect to its sign-in, a 401 or 403, an HTML
// page) all become one plain problem, so the person is told what to change in Sheets.
//
// Nothing here logs the link: safeFetch logs host names only, and the problems carry no address.
import { assert } from '../../../../shared/core/assert';
import { err, ok, type Result } from '../../../../shared/core/result';
import { GOOGLE_SHEETS_HOST, isGoogleLink, type SheetLink } from '../../../../shared/properties/cmsSources/sheet/sheetLink';
import { decodeCsvBytes } from '../../../../shared/properties/dataSources/csv/csvDecode';
import type { CsvProblem } from '../../../../shared/properties/dataSources/csv/csvTypes';
import type { FetchProblem } from '../../../../shared/properties/safeFetch/fetchProblem';
import { SAFE_FETCH_LIMITS, type SafeFetch } from '../../../lib/safeFetch/safeFetch';

export const SHEET_FETCH_LIMITS = {
  /** Decoded bytes of the CSV: what a server may send (safeFetch's bound), the same as the site's loader reads. */
  bodyBytesMax: 8 * 1024 * 1024,
  /** One deadline for every hop and the body (plan: requestTimeoutMs). */
  timeoutMs: 15_000,
  /** Redirects followed after the first request, as the generated loader allows. */
  redirectsMax: 3,
} as const satisfies Record<string, number>;

/**
 * Why a sheet was not fetched:
 * - `not-shared`: Google answered with its sign-in (a redirect to it, 401, 403, or an HTML page).
 * - `not-found`: Google has no sheet at that address (404).
 * - `web-page`: another site answered with a web page, not a CSV file.
 * - `moved-away`: a redirect to a host this source does not allow.
 * - `csv`: the bytes are not UTF-8 text the codec can read.
 * - `fetch`: safeFetch's own problem (blocked address, timeout, too large, HTTP status...).
 */
export type SheetFetchProblem =
  | { readonly kind: 'not-shared' }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'web-page' }
  | { readonly kind: 'moved-away' }
  | { readonly kind: 'csv'; readonly problem: CsvProblem }
  | { readonly kind: 'fetch'; readonly problem: FetchProblem };

export interface FetchedSheet {
  readonly text: string;
  readonly fetchedAtMs: number;
}

/** A Google link may land on Google's CSV download hosts; any other link stays on its own host (the loader's rule). */
export function sheetHostAllowed(host: string, linkHost: string): boolean {
  if (host === linkHost) {
    return true;
  }
  return linkHost === GOOGLE_SHEETS_HOST && (host === GOOGLE_SHEETS_HOST || host.endsWith('.googleusercontent.com'));
}

/** The sheet's CSV text, fetched now through `fetcher`. */
export async function fetchSheetText(fetcher: SafeFetch, link: SheetLink, now: () => number): Promise<Result<FetchedSheet, SheetFetchProblem>> {
  const google = isGoogleLink(link);
  const first = new URL(link.exportUrl);
  const deadlineMs = now() + SHEET_FETCH_LIMITS.timeoutMs;
  let hop = first;
  for (let redirects = 0; redirects <= SHEET_FETCH_LIMITS.redirectsMax; redirects += 1) {
    if (!sheetHostAllowed(hop.hostname, first.hostname)) {
      // Google sends an unshared sheet's export to its sign-in page; Stacki never follows it there.
      return err(google && hop.hostname.endsWith('.google.com') ? { kind: 'not-shared' } : { kind: 'moved-away' });
    }
    const remainingMs = deadlineMs - now();
    if (remainingMs < SAFE_FETCH_LIMITS.totalTimeoutMsMin) {
      return err({ kind: 'fetch', problem: { code: 'timeout', timeoutMs: SHEET_FETCH_LIMITS.timeoutMs } });
    }
    const reply = await fetcher({
      url: hop.toString(),
      expect: 'csv',
      redirects: 'report',
      statuses: 'any',
      body: { mode: 'whole', bytesMax: SHEET_FETCH_LIMITS.bodyBytesMax },
      secretHeaders: [],
      reach: 'public',
      timeoutMs: Math.min(remainingMs, SAFE_FETCH_LIMITS.totalTimeoutMs),
    });
    if (!reply.ok) {
      return err(fetchProblem(reply.error, { google }));
    }
    const { status, location } = reply.value;
    if (status >= 300 && status < 400 && location !== undefined) {
      hop = new URL(location, hop);
      continue;
    }
    if (status < 200 || status >= 300) {
      return err(statusProblem(status, { google }));
    }
    if (reply.value.mediaType === 'text/html') {
      return err(google ? { kind: 'not-shared' } : { kind: 'web-page' });
    }
    const text = decodeCsvBytes(reply.value.body);
    if (!text.ok) {
      return err({ kind: 'csv', problem: text.error });
    }
    assert(text.value.length <= SHEET_FETCH_LIMITS.bodyBytesMax, 'A fetched sheet stays within its bound');
    return ok({ text: text.value, fetchedAtMs: now() });
  }
  return err({ kind: 'fetch', problem: { code: 'too-many-redirects' } });
}

function fetchProblem(problem: FetchProblem, link: { readonly google: boolean }): SheetFetchProblem {
  if (problem.code === 'bad-content-type' && problem.received === 'web-page') {
    return link.google ? { kind: 'not-shared' } : { kind: 'web-page' };
  }
  return { kind: 'fetch', problem };
}

function statusProblem(status: number, link: { readonly google: boolean }): SheetFetchProblem {
  if (link.google) {
    if (status === 401 || status === 403) {
      return { kind: 'not-shared' };
    }
    if (status === 404) {
      return { kind: 'not-found' };
    }
  }
  return { kind: 'fetch', problem: { code: 'http-status', status } };
}
