// A link a person pastes for the "Google Sheet or CSV link" source, parsed once into the one address Stacki and the
// site's loader fetch (AGENTS.md §2). A Google Sheets link in any of the shapes Sheets hands out (the address bar,
// Share, "Publish to web") becomes that sheet's CSV export; any other public https link is taken as a CSV file.
//
// The rules, and why:
// - The link must be one safeFetch would open (fetchTarget.ts): https, no user name or password, no private or local
//   address, no low port. A link with credentials could forward them; a local one reaches this computer.
// - A Google link is recognised only on exactly docs.google.com. A Sheets-shaped path on any other host
//   (`docs.google.com.example.com/spreadsheets/d/…`, `docs-google.com/…`) is refused as a lookalike, never taken
//   as a plain CSV link: it is the shape of a phishing link, and "Open in Google Sheets" must never open one.
// - Only the pieces Stacki needs survive: the spreadsheet id and the tab (gid). Everything else in a Google link
//   (`usp=sharing`, `ouid`, a resource key) is dropped, so the stored address is the same however it was copied.
// - A plain CSV link keeps its path and query (the file may need them) but never its fragment.
import { assert } from '../../../core/assert';
import { err, ok, type Result } from '../../../core/result';
import type { FetchProblemCode } from '../../safeFetch/fetchProblem';
import { parseFetchTarget } from '../../safeFetch/fetchTarget';

export const SHEET_LINK_LIMITS = {
  /** The stored address's length: the source descriptor's own bound (sourceConfig.ts urlCharsMax). */
  linkCharsMax: 2048,
  idCharsMin: 10,
  idCharsMax: 128,
  /** Google tab ids are 32-bit integers: at most 10 digits. */
  gidDigitsMax: 10,
} as const satisfies Record<string, number>;

/** The only host Stacki treats as Google Sheets. */
export const GOOGLE_SHEETS_HOST = 'docs.google.com';

export type SheetLink =
  /** A sheet shared by link: its export of one tab (or the first tab when the link names none). */
  | {
      readonly kind: 'google-sheet';
      readonly spreadsheetId: string;
      readonly gid: string | undefined;
      readonly exportUrl: string;
      readonly openUrl: string;
    }
  /** A sheet published to the web ("File → Share → Publish to web"): its published CSV. */
  | {
      readonly kind: 'google-published';
      readonly publishedId: string;
      readonly gid: string | undefined;
      readonly exportUrl: string;
      readonly openUrl: string;
    }
  /** Any other public https link, read as a CSV file. */
  | { readonly kind: 'csv-link'; readonly host: string; readonly exportUrl: string; readonly openUrl: string };

/**
 * Why a pasted link is not used. Each has one plain sentence in the catalog (`cmsSheet.link.*`):
 * - `empty`: nothing pasted.
 * - `too-long`: over 2048 characters.
 * - `not-a-link`: not a complete web address.
 * - `not-https`: http, ftp, file and every other scheme.
 * - `credentials`: a user name or password in the link.
 * - `private-address`: this computer, a local network, a private or reserved address, or a low port.
 * - `lookalike`: a Google Sheets path on a host that is not docs.google.com.
 * - `not-a-sheet`: a Google Docs, Slides, Forms or Drive link.
 * - `unknown-sheet-link`: a Sheets address in a shape Stacki does not know (copy it from Share instead).
 */
export const SHEET_LINK_PROBLEMS = [
  'empty',
  'too-long',
  'not-a-link',
  'not-https',
  'credentials',
  'private-address',
  'lookalike',
  'not-a-sheet',
  'unknown-sheet-link',
] as const;
export type SheetLinkProblem = (typeof SHEET_LINK_PROBLEMS)[number];

/** The link as Stacki fetches it, or why it is not used. Trims surrounding spaces; nothing else is forgiven. */
export function parseSheetLink(input: string): Result<SheetLink, SheetLinkProblem> {
  const textValue = input.trim();
  if (textValue.length === 0) {
    return err('empty');
  }
  if (textValue.length > SHEET_LINK_LIMITS.linkCharsMax) {
    return err('too-long');
  }
  const target = parseFetchTarget(textValue, 'public');
  if (!target.ok) {
    return err(targetProblem(target.error.code));
  }
  assert(target.value.scheme === 'https', 'A public link is https');
  // The checked address, with the fragment as typed: a Sheets tab is named after the #, which fetching drops.
  const url = new URL(target.value.url);
  url.hash = new URL(textValue).hash;
  if (target.value.host === GOOGLE_SHEETS_HOST) {
    if (target.value.port !== 443) {
      return err('unknown-sheet-link');
    }
    return googleLink(url);
  }
  if (looksLikeSheets(target.value.host, url.pathname)) {
    return err('lookalike');
  }
  url.hash = '';
  const exportUrl = url.toString();
  if (exportUrl.length > SHEET_LINK_LIMITS.linkCharsMax) {
    return err('too-long');
  }
  return ok({ kind: 'csv-link', host: target.value.host, exportUrl, openUrl: exportUrl });
}

/** Whether a link is a Google Sheets one: "Open in Google Sheets" is offered only then. */
export function isGoogleLink(link: SheetLink): boolean {
  return link.kind === 'google-sheet' || link.kind === 'google-published';
}

/** The tab a link names, for the link's tooltip; undefined for the first tab or a plain CSV link. */
export function sheetTabOf(link: SheetLink): string | undefined {
  return link.kind === 'csv-link' ? undefined : link.gid;
}

// --- Google links ----------------------------------------------------------------------------

// The path tails a shared sheet's link can end in. `export` covers links that already export (any format: the
// export Stacki makes is always CSV).
const SHARED_TAILS: readonly string[] = ['', 'edit', 'view', 'htmlview', 'preview', 'export', 'pubhtml', 'pub'];
const PUBLISHED_TAILS: readonly string[] = ['pubhtml', 'pub', 'pubchart'];

function googleLink(url: URL): Result<SheetLink, SheetLinkProblem> {
  // Multi-account links put the account first: /spreadsheets/u/1/d/<id>/edit.
  const parts = url.pathname.split('/').filter((part) => part !== '');
  const [product, ...rest] = parts;
  if (product !== 'spreadsheets') {
    return err('not-a-sheet');
  }
  const path = rest[0] === 'u' && /^\d{1,2}$/.test(rest[1] ?? '') ? rest.slice(2) : rest;
  if (path[0] !== 'd') {
    return err('unknown-sheet-link');
  }
  const gid = gidOf(url);
  if (gid === 'bad') {
    return err('unknown-sheet-link');
  }
  if (path[1] === 'e') {
    return publishedLink(path.slice(2), gid);
  }
  const spreadsheetId = path[1] ?? '';
  const tail = path.slice(2);
  if (!isSheetId(spreadsheetId) || tail.length > 1 || !SHARED_TAILS.includes(tail[0] ?? '')) {
    return err('unknown-sheet-link');
  }
  const base = `https://${GOOGLE_SHEETS_HOST}/spreadsheets/d/${spreadsheetId}`;
  const exportUrl = gid === undefined ? `${base}/export?format=csv` : `${base}/export?format=csv&gid=${gid}`;
  const openUrl = gid === undefined ? `${base}/edit` : `${base}/edit#gid=${gid}`;
  return ok({ kind: 'google-sheet', spreadsheetId, gid, exportUrl, openUrl });
}

function publishedLink(rest: readonly string[], gid: string | undefined): Result<SheetLink, SheetLinkProblem> {
  const publishedId = rest[0] ?? '';
  const tail = rest.slice(1);
  if (!isSheetId(publishedId) || tail.length !== 1 || !PUBLISHED_TAILS.includes(tail[0] ?? '')) {
    return err('unknown-sheet-link');
  }
  const base = `https://${GOOGLE_SHEETS_HOST}/spreadsheets/d/e/${publishedId}`;
  const exportUrl = gid === undefined ? `${base}/pub?output=csv` : `${base}/pub?gid=${gid}&single=true&output=csv`;
  const openUrl = gid === undefined ? `${base}/pubhtml` : `${base}/pubhtml?gid=${gid}&single=true`;
  return ok({ kind: 'google-published', publishedId, gid, exportUrl, openUrl });
}

// The tab: the fragment's `gid=` (the tab on screen when the link was copied), else the query's. Two that disagree
// are not guessed between.
function gidOf(url: URL): string | undefined | 'bad' {
  const fromHash = new URLSearchParams(url.hash.replace(/^#/, '')).get('gid') ?? undefined;
  const fromQuery = url.searchParams.getAll('gid');
  if (fromQuery.length > 1) {
    return 'bad';
  }
  const [query] = fromQuery;
  if (fromHash !== undefined && query !== undefined && fromHash !== query) {
    return 'bad';
  }
  const gid = fromHash ?? query;
  if (gid === undefined) {
    return undefined;
  }
  const pattern = new RegExp(`^\\d{1,${SHEET_LINK_LIMITS.gidDigitsMax}}$`);
  return pattern.test(gid) ? gid : 'bad';
}

function isSheetId(value: string): boolean {
  if (value.length < SHEET_LINK_LIMITS.idCharsMin || value.length > SHEET_LINK_LIMITS.idCharsMax) {
    return false;
  }
  return /^[A-Za-z0-9_-]+$/.test(value);
}

// A Sheets path on a host that only looks like Google's.
function looksLikeSheets(host: string, pathname: string): boolean {
  if (!/(^|\/)spreadsheets\//.test(pathname)) {
    return false;
  }
  return /google|goog1e|gooogle/i.test(host);
}

function targetProblem(code: FetchProblemCode): SheetLinkProblem {
  switch (code) {
    case 'blocked-scheme':
      return 'not-https';
    case 'credentials-in-address':
      return 'credentials';
    case 'blocked-address':
    case 'blocked-port':
      return 'private-address';
    // The rest are about fetching, which parsing never does; a link refused for anything else is not a usable address.
    case 'bad-address':
    case 'bad-content-type':
    case 'bad-header':
    case 'bad-redirect':
    case 'bad-response':
    case 'busy':
    case 'connect-failure':
    case 'dns-failure':
    case 'http-status':
    case 'rate-limited':
    case 'timeout':
    case 'tls-failure':
    case 'too-large':
    case 'too-many-redirects':
      return 'not-a-link';
    default: {
      const exhaustive: never = code;
      return exhaustive;
    }
  }
}
