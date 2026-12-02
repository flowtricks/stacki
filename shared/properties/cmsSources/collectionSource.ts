// What a collection's listing says about its source, across IPC and Studio's server: which registry kind it is and
// whether the table may edit it now. The access is a value of its own, not the kind's capability: a CSV file is an
// editable kind, but one whose rows Stacki reads differently from the build is shown read-only until they agree.
import { assert } from '../../core/assert';
import { isCmsSourceKind, sourceDescriptor, type CmsSourceKind } from './sourceKinds';

export const COLLECTION_SOURCE_LIMITS = {
  detailCharsMax: 300,
  urlCharsMax: 2048,
  rowsCountMax: 1_000_000,
} as const satisfies Record<string, number>;

/**
 * Why a collection is read-only, each with one plain sentence in the catalog (`cmsSources.readOnly.*`):
 * - `web-source`: rows come from a sheet, an API or a feed; change them there.
 * - `built-by-code`: a loader in the project builds the rows on every sync.
 * - `differs-from-build`: Stacki reads the file differently from the build (a parser Stacki cannot reverse, or a
 *   multi-line cell the old reader splits), so a save could land on the wrong row.
 * - `parser-failed`: the file's parser throws; the build has no rows. This is the errored state.
 */
export type ReadOnlyReason = 'web-source' | 'built-by-code' | 'differs-from-build' | 'parser-failed';
const REASONS: readonly ReadOnlyReason[] = ['web-source', 'built-by-code', 'differs-from-build', 'parser-failed'];

export type SourceAccess =
  | { readonly kind: 'edit' }
  | { readonly kind: 'read'; readonly reason: Exclude<ReadOnlyReason, 'parser-failed'> }
  | { readonly kind: 'read'; readonly reason: 'parser-failed'; readonly detail: string };

export interface CollectionSource {
  readonly kind: CmsSourceKind;
  readonly access: SourceAccess;
  /** Rows in the file the build leaves out: no id, or an id a later row repeats. */
  readonly skippedRows: number;
  /** A CSV source's page address field: its column cannot be removed, and its values stay addresses. */
  readonly addressField?: string | undefined;
  /** A web source's address (opened from the table's menu) and when its rows were last fetched, if ever. */
  readonly web?: WebSourceInfo | undefined;
}

export interface WebSourceInfo {
  readonly url: string;
  readonly fetchedAtMs: number | undefined;
}

/** The access a kind has when nothing about the collection's current state takes it away. */
export function kindAccess(kind: CmsSourceKind): SourceAccess {
  const { capabilities } = sourceDescriptor(kind);
  if (capabilities.editable) {
    return { kind: 'edit' };
  }
  return { kind: 'read', reason: capabilities.refreshable ? 'web-source' : 'built-by-code' };
}

export function parseCollectionSource(input: unknown): CollectionSource {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('Expected a collection source.');
  }
  const value: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(input));
  const kind = value['kind'];
  if (!isCmsSourceKind(kind)) {
    throw new Error('Unknown source kind.');
  }
  const skippedRows = value['skippedRows'];
  if (typeof skippedRows !== 'number' || !Number.isSafeInteger(skippedRows) || skippedRows < 0 || skippedRows > COLLECTION_SOURCE_LIMITS.rowsCountMax) {
    throw new Error('Invalid skipped row count.');
  }
  const access = parseAccess(value['access']);
  // An editable kind may be read-only now; a read-only kind is never editable.
  if (access.kind === 'edit' && !sourceDescriptor(kind).capabilities.editable) {
    throw new Error('A read-only source kind cannot be listed as editable.');
  }
  const addressField = value['addressField'];
  if (
    addressField !== undefined &&
    (typeof addressField !== 'string' || addressField.length === 0 || addressField.length > COLLECTION_SOURCE_LIMITS.detailCharsMax)
  ) {
    throw new Error('Invalid address field.');
  }
  const web = value['web'] === undefined ? undefined : parseWebInfo(value['web']);
  const parsed: CollectionSource = {
    kind,
    access,
    skippedRows,
    ...(addressField === undefined ? {} : { addressField }),
    ...(web === undefined ? {} : { web }),
  };
  assert(parsed.skippedRows <= COLLECTION_SOURCE_LIMITS.rowsCountMax, 'A parsed source keeps its bound');
  return parsed;
}

function parseWebInfo(input: unknown): WebSourceInfo {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('Expected a web source.');
  }
  const value: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(input));
  const url = value['url'];
  const fetchedAtMs = value['fetchedAtMs'];
  if (typeof url !== 'string' || url.length > COLLECTION_SOURCE_LIMITS.urlCharsMax || !/^https:\/\//i.test(url)) {
    throw new Error('A web source has an https address.');
  }
  if (fetchedAtMs !== undefined && (typeof fetchedAtMs !== 'number' || !Number.isSafeInteger(fetchedAtMs) || fetchedAtMs <= 0)) {
    throw new Error('Invalid fetch time.');
  }
  return { url, fetchedAtMs };
}

function parseAccess(input: unknown): SourceAccess {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new Error('Expected a source access.');
  }
  const value: Readonly<Record<string, unknown>> = Object.fromEntries(Object.entries(input));
  if (value['kind'] === 'edit') {
    return { kind: 'edit' };
  }
  if (value['kind'] !== 'read') {
    throw new Error('Unknown source access.');
  }
  const reason = REASONS.find((candidate) => candidate === value['reason']);
  if (reason === undefined) {
    throw new Error('Unknown read-only reason.');
  }
  if (reason !== 'parser-failed') {
    return { kind: 'read', reason };
  }
  const detail = value['detail'];
  if (typeof detail !== 'string' || detail.length > COLLECTION_SOURCE_LIMITS.detailCharsMax) {
    throw new Error('Invalid parser failure.');
  }
  return { kind: 'read', reason, detail };
}
