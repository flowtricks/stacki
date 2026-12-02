// The plain `source` descriptor a Stacki-written loader carries, so Stacki's scan can tell its own loaders and their
// options apart from anyone else's without running them. The content config reader copies it out of the loader as
// bounded JSON (electron/content/workers/introspect.mjs); this parser is the only way back in.
//
// The contract later stages generate against:
//   tableParser(options)  → a function with `source = { stacki: 1, kind: 'csv-file', delimiter, idColumn, header }`
//   tableFile(file, opts) → file()'s loader spread, plus the same `source` (the wrapper's own parser hides the first)
//   sheetLoader(options)  → a loader named 'stacki-sheet' with
//                           `source = { stacki: 1, kind: 'sheet-link', url, idColumn, delimiter, header, snapshot? }`
//   restLoader(options)   → 'stacki-rest', `source = { stacki: 1, kind: 'rest-api', url, itemsPath, idField, headers, params,
//                            snapshot? }` (params: a key sent as a query parameter; snapshot: the committed copy's path)
//   feedLoader(options)   → 'stacki-feed', `source = { stacki: 1, kind: 'rss-feed', url, itemsMax, idFrom, snapshot }`
// Secrets appear only as `.env` names; a value never reaches a descriptor (facts §2).
import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import { FEED_ID_SOURCES, type FeedIdSource } from '../dataSources/feed/feedRead';
import { parseSheetLink } from './sheet/sheetLink';
import type { GeneratedSourceKind } from './sourceKinds';

export const SOURCE_CONFIG_LIMITS = {
  urlCharsMax: 2048,
  columnCharsMax: 128,
  itemsPathCharsMax: 256,
  headersMax: 8,
  headerNameCharsMax: 128,
  paramsMax: 4,
  paramNameCharsMax: 64,
  snapshotPathCharsMax: 256,
  envNameCharsMax: 128,
  descriptorKeysMax: 16,
  /** A feed source's posts: 50 unless the person chose otherwise, never more than 200. */
  feedItemsDefault: 50,
  feedItemsMax: 200,
} as const satisfies Record<string, number>;

/** The version of the descriptor shape; a loader written by a newer Stacki is not guessed at. */
export const SOURCE_CONFIG_VERSION = 1;

// The delimiters the shared CSV codec reads (csvTypes.ts CSV_DELIMITERS), so every file it opens can become a source.
export type TableDelimiter = 'comma' | 'semicolon' | 'tab' | 'pipe';
const DELIMITERS: readonly TableDelimiter[] = ['comma', 'semicolon', 'tab', 'pipe'];

/** Whether a table file's first row names its columns; a descriptor without one means it does (the loader's default). */
export type TableHeader = 'first-row' | 'none';

export interface SourceHeaderSecret {
  readonly name: string;
  /** The `.env` variable the loader reads inside load(); never a `PUBLIC_` name, which Vite inlines into pages. */
  readonly env: string;
  readonly scheme: 'bearer' | 'plain';
}

/** A key sent as a query parameter (`?key=…`): its name and the `.env` variable it is read from inside load(). */
export interface SourceParamSecret {
  readonly name: string;
  readonly env: string;
}

export type SourceConfig =
  | { readonly kind: 'csv-file'; readonly delimiter: TableDelimiter; readonly idColumn: string; readonly header: TableHeader }
  | {
      readonly kind: 'sheet-link';
      /** The CSV address the loader fetches (cmsSources/sheet/sheetLink.ts). */
      readonly url: string;
      readonly idColumn: string;
      readonly delimiter: TableDelimiter;
      readonly header: TableHeader;
      /** The copy of the rows saved in the project, used when the sheet cannot be reached; undefined when none. */
      readonly snapshot: string | undefined;
    }
  | {
      readonly kind: 'rest-api';
      readonly url: string;
      readonly itemsPath: string;
      readonly idField: string;
      readonly headers: readonly SourceHeaderSecret[];
      readonly params: readonly SourceParamSecret[];
      /** The committed copy of the last good rows (`src/data/<name>.snapshot.json`), when the person keeps one. */
      readonly snapshot?: string;
    }
  | {
      readonly kind: 'rss-feed';
      readonly url: string;
      readonly itemsMax: number;
      readonly idFrom: FeedIdSource;
      /** The committed snapshot the loader falls back to (`src/data/<name>.snapshot.json`); undefined for none. */
      readonly snapshot: string | undefined;
    };

/** Why a descriptor was not accepted; the scan then treats the loader as somebody's own code. */
export type SourceConfigProblem = 'not-stacki' | 'newer-version' | 'unknown-kind' | 'bad-field';

/** A loader's `source` descriptor as a typed config, or why it is not one of Stacki's. */
export function parseSourceConfig(input: unknown): Result<SourceConfig, SourceConfigProblem> {
  const value = plainRecord(input);
  if (value === undefined || value['stacki'] === undefined) {
    return err('not-stacki');
  }
  if (value['stacki'] !== SOURCE_CONFIG_VERSION) {
    return err(typeof value['stacki'] === 'number' && value['stacki'] > SOURCE_CONFIG_VERSION ? 'newer-version' : 'bad-field');
  }
  if (Object.keys(value).length > SOURCE_CONFIG_LIMITS.descriptorKeysMax) {
    return err('bad-field');
  }
  const kind = value['kind'];
  switch (kind) {
    case 'csv-file':
      return csvConfig(value);
    case 'sheet-link':
      return sheetConfig(value);
    case 'rest-api':
      return restConfig(value);
    case 'rss-feed':
      return feedConfig(value);
    default:
      return err('unknown-kind');
  }
}

/** The kind a parsed config is for; the recognition rule checks it against the loader's name. */
export function configKind(config: SourceConfig): GeneratedSourceKind {
  return config.kind;
}

function csvConfig(value: Readonly<Record<string, unknown>>): Result<SourceConfig, SourceConfigProblem> {
  const delimiter = DELIMITERS.find((candidate) => candidate === value['delimiter']);
  const idColumn = boundedText(value['idColumn'], SOURCE_CONFIG_LIMITS.columnCharsMax);
  const header = value['header'] ?? 'first-row';
  if (delimiter === undefined || idColumn === undefined) {
    return err('bad-field');
  }
  if (header !== 'first-row' && header !== 'none') {
    return err('bad-field');
  }
  return ok({ kind: 'csv-file', delimiter, idColumn, header });
}

function sheetConfig(value: Readonly<Record<string, unknown>>): Result<SourceConfig, SourceConfigProblem> {
  const url = httpsURL(value['url']);
  const idColumn = boundedText(value['idColumn'], SOURCE_CONFIG_LIMITS.columnCharsMax);
  const delimiter = DELIMITERS.find((candidate) => candidate === (value['delimiter'] ?? 'comma'));
  const header = value['header'] ?? 'first-row';
  const snapshot = value['snapshot'] === undefined ? ok(undefined) : snapshotPath(value['snapshot']);
  if (url === undefined || idColumn === undefined || delimiter === undefined || !snapshot.ok) {
    return err('bad-field');
  }
  // Only a link the Add source step would take: a public https address, never this computer or a private network.
  if (!parseSheetLink(url).ok) {
    return err('bad-field');
  }
  if (header !== 'first-row' && header !== 'none') {
    return err('bad-field');
  }
  return ok({ kind: 'sheet-link', url, idColumn, delimiter, header, snapshot: snapshot.value });
}

// A snapshot's project-relative path: a .csv file inside the project; a descriptor naming another place is refused.
function snapshotPath(input: unknown): Result<string, 'bad-field'> {
  const path = boundedText(input, SOURCE_CONFIG_LIMITS.snapshotPathCharsMax);
  if (path === undefined || !/\.csv$/i.test(path)) {
    return err('bad-field');
  }
  if (path.startsWith('/') || path.includes('\\') || path.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    return err('bad-field');
  }
  return ok(path);
}

function restConfig(value: Readonly<Record<string, unknown>>): Result<SourceConfig, SourceConfigProblem> {
  const url = httpsURL(value['url']);
  const itemsPath = boundedText(value['itemsPath'] ?? '', SOURCE_CONFIG_LIMITS.itemsPathCharsMax, { emptyAllowed: true });
  const idField = boundedText(value['idField'], SOURCE_CONFIG_LIMITS.columnCharsMax);
  const headers = headerList(value['headers'] ?? []);
  const params = paramList(value['params'] ?? []);
  if (url === undefined || itemsPath === undefined || idField === undefined || headers === undefined || params === undefined) {
    return err('bad-field');
  }
  const snapshot = value['snapshot'];
  if (snapshot === undefined) {
    return ok({ kind: 'rest-api', url, itemsPath, idField, headers, params });
  }
  const path = boundedText(snapshot, SOURCE_CONFIG_LIMITS.snapshotPathCharsMax);
  // The copy sits in the project's data folder as JSON; any other path is not one Stacki wrote.
  if (path === undefined || !/^src\/data\/[A-Za-z0-9_-]{1,128}\.snapshot\.json$/.test(path)) {
    return err('bad-field');
  }
  return ok({ kind: 'rest-api', url, itemsPath, idField, headers, params, snapshot: path });
}

function paramList(input: unknown): readonly SourceParamSecret[] | undefined {
  if (!Array.isArray(input) || input.length > SOURCE_CONFIG_LIMITS.paramsMax) {
    return undefined;
  }
  const params: SourceParamSecret[] = [];
  for (const item of input) {
    const param = plainRecord(item);
    const name = boundedText(param?.['name'], SOURCE_CONFIG_LIMITS.paramNameCharsMax);
    const env = boundedText(param?.['env'], SOURCE_CONFIG_LIMITS.envNameCharsMax);
    if (name === undefined || env === undefined || !/^[A-Za-z0-9_.~-]+$/.test(name)) {
      return undefined;
    }
    // The same rule as a header's variable: never a PUBLIC_ name, which Vite inlines into pages.
    if (!/^[A-Z_][A-Z0-9_]*$/.test(env) || env.startsWith('PUBLIC_')) {
      return undefined;
    }
    params.push({ name, env });
  }
  assert(params.length <= SOURCE_CONFIG_LIMITS.paramsMax, 'A source has bounded query keys');
  return params;
}

function feedConfig(value: Readonly<Record<string, unknown>>): Result<SourceConfig, SourceConfigProblem> {
  const url = httpsURL(value['url']);
  const itemsMax = value['itemsMax'] ?? SOURCE_CONFIG_LIMITS.feedItemsDefault;
  const idFrom = FEED_ID_SOURCES.find((source) => source === (value['idFrom'] ?? 'link'));
  const snapshot = value['snapshot'];
  if (url === undefined || idFrom === undefined) {
    return err('bad-field');
  }
  if (typeof itemsMax !== 'number' || !Number.isSafeInteger(itemsMax) || itemsMax < 1 || itemsMax > SOURCE_CONFIG_LIMITS.feedItemsMax) {
    return err('bad-field');
  }
  if (snapshot !== undefined && !isSnapshotPath(snapshot)) {
    return err('bad-field');
  }
  return ok({ kind: 'rss-feed', url, itemsMax, idFrom, snapshot });
}

/** A snapshot file's project-relative path: inside src/, a .json file, no way out of the project. */
export function isSnapshotPath(input: unknown): input is string {
  if (typeof input !== 'string' || input.length > SOURCE_CONFIG_LIMITS.snapshotPathCharsMax) {
    return false;
  }
  return /^src\/(?:[\w.-]+\/)*[\w-][\w.-]*\.json$/.test(input) && !input.split('/').some((part) => part === '..' || part === '.');
}

function headerList(input: unknown): readonly SourceHeaderSecret[] | undefined {
  if (!Array.isArray(input)) {
    return undefined;
  }
  if (input.length > SOURCE_CONFIG_LIMITS.headersMax) {
    return undefined;
  }
  const headers: SourceHeaderSecret[] = [];
  for (const item of input) {
    const header = plainRecord(item);
    const name = boundedText(header?.['name'], SOURCE_CONFIG_LIMITS.headerNameCharsMax);
    const env = boundedText(header?.['env'], SOURCE_CONFIG_LIMITS.envNameCharsMax);
    const scheme = header?.['scheme'];
    if (name === undefined || env === undefined) {
      return undefined;
    }
    if (scheme !== 'bearer' && scheme !== 'plain') {
      return undefined;
    }
    // A PUBLIC_ name is inlined into the built pages by Vite: a key there is published, so it is refused outright.
    if (!/^[A-Z_][A-Z0-9_]*$/.test(env) || env.startsWith('PUBLIC_')) {
      return undefined;
    }
    headers.push({ name, env, scheme });
  }
  assert(headers.length <= SOURCE_CONFIG_LIMITS.headersMax, 'A source has bounded headers');
  return headers;
}

function plainRecord(input: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(input));
}

function boundedText(input: unknown, max: number, how: { readonly emptyAllowed?: boolean } = {}): string | undefined {
  if (typeof input !== 'string' || input.length > max) {
    return undefined;
  }
  if (input.length === 0 && how.emptyAllowed !== true) {
    return undefined;
  }
  return input;
}

// A source's address: https only, no user name or password in it (plan, security model).
function httpsURL(input: unknown): string | undefined {
  const value = boundedText(input, SOURCE_CONFIG_LIMITS.urlCharsMax);
  if (value === undefined) {
    return undefined;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:') {
    return undefined;
  }
  if (url.username !== '' || url.password !== '') {
    return undefined;
  }
  return value;
}
