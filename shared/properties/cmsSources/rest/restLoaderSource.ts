// The text of `src/loaders/rest-json.ts`, the loader Stacki writes into a project for a REST API source, so the
// built site fetches the same rows Stacki shows, with no dependency but Astro and Node.
//
// Astro facts this text relies on (docs/cms-sources-astro-facts.md, stage S0, Astro 5–7):
//   - a key is read only inside load(), as import.meta.env[name] (works in dev and build, from .env and the shell);
//     top-level import.meta.env breaks Stacki's config reader, and PUBLIC_ names are inlined into pages, so refused;
//   - a loader that returns early keeps the store's entries, and `meta` survives between builds, but both are cleared
//     on a clean build or any content config change: the committed snapshot covers that case;
//   - `name` is 'stacki-rest' so Stacki's dev refresh (`/__avb/refresh` with { loaders }) refreshes only these.
//
// It is a second implementation of restPick.ts (list path, own-key reads, field kinds, slugs, ids, limits), written
// as plain strict TypeScript, for the same reason as the CSV loader: a project cannot import Stacki's modules, and
// the file must stay readable for the person who owns it. restLoaderParity.test.ts runs both on one corpus and on
// seeded random replies and requires the same rows, ids and counts, and type-checks this text in strict mode.
//
// What it cannot do that Stacki's own fetch does: check the address the host name resolves to (a private network,
// this computer). Site code has no hook into Node's connection without a dependency; it pins the host name chosen
// when the source was added and refuses any redirect to another host instead (docs/cms-sources-rest.md).
//
// The template avoids backticks and `${` so it can sit in String.raw unchanged.

/** Bumped whenever the text below changes in a way an existing project file should receive. */
export const REST_LOADER_VERSION = 1;

export const REST_LOADER_SOURCE = String.raw`// stacki:source rest-api v1. Written by Stacki; safe to edit.
// Fetches a list of items from a web address that returns JSON, for Astro's content layer. This file is yours:
// edit it freely. Stacki only updates it while it is unchanged. It needs nothing but Astro and Node.
//
// On every dev start and build it fetches the address (https only, the host it was added with, same-host redirects
// only, 15 seconds, 8 MB), sends the key from .env by its variable's name, and keeps at most 5,000 items. When the
// fetch fails it keeps the last good rows (Astro's cache, else the snapshot file); it fails only with no data at all.
// It cannot check which network address the host name points to: Stacki checks that when the source is added.

import { readFile } from 'node:fs/promises';
import type { Loader, LoaderContext } from 'astro/loaders';

export type RestValue = string | number | boolean | readonly (string | number | boolean)[];

export interface RestHeader {
  readonly name: string;
  /** The .env variable holding the key; never a PUBLIC_ name. */
  readonly env: string;
  readonly scheme: 'bearer' | 'plain';
}

export interface RestParam {
  readonly name: string;
  readonly env: string;
}

export interface RestField {
  readonly key: string;
  /** One key, or a key inside an object one level down. */
  readonly path: readonly string[];
  /** A plain value, a list of plain values, or nested data kept as JSON text. */
  readonly kind: 'value' | 'list' | 'json';
  /** The field's type in Stacki; the schema in content.config.ts is what checks it. */
  readonly type?: string;
}

export interface RestOptions {
  readonly url: string;
  /** Dotted keys to the list of items; empty when the reply is the list. */
  readonly itemsPath: string;
  /** The field whose values become page addresses. */
  readonly idField: string;
  readonly fields: readonly RestField[];
  readonly headers?: readonly RestHeader[];
  readonly params?: readonly RestParam[];
  /** A copy of the last good rows in the project, read when the address cannot be reached and nothing is cached. */
  readonly snapshot?: string;
}

export interface RestRow {
  readonly id: string;
  readonly data: Record<string, RestValue>;
}

// The same limits Stacki enforces, so a source that previews in Stacki builds, and the other way round.
const LIMITS = {
  bytesMax: 8388608,
  itemsMax: 5000,
  timeoutMs: 15000,
  redirectsMax: 3,
  depthMax: 64,
  textCharsMax: 10000,
  listItemsMax: 200,
  keyCharsMax: 128,
  pathCharsMax: 256,
  idCharsMax: 128,
};

// Keys never read from an item: assigning them could change an object's prototype.
const UNSAFE_KEYS = ['__proto__', 'constructor', 'prototype'];

export class RestSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RestSourceError';
  }
}

export function restLoader(options: RestOptions): Loader & { readonly source: Readonly<Record<string, unknown>> } {
  const source: Record<string, unknown> = {
    stacki: 1,
    kind: 'rest-api',
    url: options.url,
    itemsPath: options.itemsPath,
    idField: options.idField,
    headers: options.headers ?? [],
    params: options.params ?? [],
  };
  if (options.snapshot !== undefined) {
    source['snapshot'] = options.snapshot;
  }
  return {
    name: 'stacki-rest',
    source,
    load: async (context: LoaderContext) => {
      let fetched: Awaited<ReturnType<typeof fetchRows>>;
      try {
        fetched = await fetchRows(options);
      } catch (error: unknown) {
        await keepLastGood(options, context, error instanceof Error ? error : new RestSourceError(String(error)));
        return;
      }
      // Rows the schema refuses fail the build here, loudly: that is a change to fix, not a fetch to retry.
      await keepRows(context, fetched.rows);
      context.meta.set('fetchedAt', new Date().toISOString());
      if (fetched.skipped > 0) {
        context.logger.warn('Left out ' + fetched.skipped + ' items with no page address, or one an earlier item has.');
      }
      if (fetched.capped > 0) {
        context.logger.warn('Kept the first ' + LIMITS.itemsMax + ' items; left out ' + fetched.capped + '.');
      }
    },
  };
}

// The fetch failed: the rows from the last run if Astro kept them, else the snapshot, else the build stops.
async function keepLastGood(options: RestOptions, context: LoaderContext, failure: Error): Promise<void> {
  const host = hostOf(options.url);
  if (context.store.keys().length > 0) {
    context.logger.warn(failure.message + ' Keeping the rows from ' + (context.meta.get('fetchedAt') ?? 'the last fetch') + ' (' + host + ').');
    return;
  }
  const snapshot = options.snapshot === undefined ? undefined : await readSnapshot(options.snapshot, context);
  if (snapshot !== undefined) {
    await keepRows(context, snapshot);
    context.logger.warn(failure.message + ' Using the copy saved in ' + options.snapshot + ' (' + host + ').');
    return;
  }
  throw new RestSourceError(failure.message + ' No earlier rows to keep (' + host + ').');
}

async function keepRows(context: LoaderContext, rows: readonly RestRow[]): Promise<void> {
  context.store.clear();
  for (const row of rows) {
    const data = await context.parseData({ id: row.id, data: row.data });
    context.store.set({ id: row.id, data, digest: context.generateDigest(row.data) });
  }
}

async function readSnapshot(file: string, context: LoaderContext): Promise<readonly RestRow[] | undefined> {
  let text: string;
  try {
    text = await readFile(new URL(file, context.config.root), 'utf8');
  } catch {
    return undefined;
  }
  return snapshotRows(text);
}

/** A snapshot file's rows, or undefined when the file is not one Stacki wrote. */
export function snapshotRows(text: string): readonly RestRow[] | undefined {
  if (text.length > 2 * LIMITS.bytesMax || depthOf(text) > LIMITS.depthMax) {
    return undefined;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const items = ownValue(value, 'items');
  if (ownValue(value, 'stacki') !== 1 || !Array.isArray(items) || items.length > LIMITS.itemsMax) {
    return undefined;
  }
  const rows: RestRow[] = [];
  for (const item of items) {
    const id = ownValue(item, 'id');
    const data = ownValue(item, 'data');
    if (typeof id !== 'string' || id.length === 0 || typeof data !== 'object' || data === null || Array.isArray(data)) {
      return undefined;
    }
    const kept: Record<string, RestValue> = {};
    for (const key of Object.keys(data)) {
      const field = keptValue(ownValue(data, key), 'value') ?? keptValue(ownValue(data, key), 'list');
      if (UNSAFE_KEYS.includes(key) || field === undefined) {
        return undefined;
      }
      kept[key] = field;
    }
    rows.push({ id, data: kept });
  }
  return rows;
}

/** Fetches the address and reads its rows. Throws a RestSourceError naming the host only, never the address or a key. */
export async function fetchRows(
  options: RestOptions,
  fetcher: typeof fetch = fetch,
): Promise<{ readonly rows: readonly RestRow[]; readonly skipped: number; readonly capped: number }> {
  const start = new URL(options.url);
  if (start.protocol !== 'https:' || start.username !== '' || start.password !== '') {
    throw new RestSourceError('Only https:// addresses without a user name or password are fetched.');
  }
  const request = withKey(options, start);
  const signal = AbortSignal.timeout(LIMITS.timeoutMs);
  let current = request.url;
  for (let hop = 0; hop <= LIMITS.redirectsMax; hop += 1) {
    const response = await fetcher(current, { headers: request.headers, redirect: 'manual', signal }).catch((error: unknown) => {
      throw new RestSourceError(signal.aborted ? 'The API did not answer within 15 seconds.' : 'Could not reach the API (' + networkCode(error) + ').');
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      const next = location === null ? undefined : new URL(location, current);
      // The host the source was added with, over https: a redirect anywhere else is refused, a key never follows it.
      if (next === undefined || next.protocol !== 'https:' || next.host !== start.host) {
        throw new RestSourceError('The API redirected to another site, which this loader does not follow.');
      }
      current = next;
      continue;
    }
    return readReply(response, options);
  }
  throw new RestSourceError('The API redirected too many times.');
}

async function readReply(response: Response, options: RestOptions) {
  if (response.status === 401 || response.status === 403) {
    throw new RestSourceError('The API refused the key (' + response.status + '). Check the key in .env.');
  }
  if (!response.ok) {
    throw new RestSourceError('The API answered with an error (' + response.status + ').');
  }
  const type = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const text = await bodyText(response);
  const jsonType = type === 'application/json' || type.endsWith('+json');
  const looksJson = /^\s*[[{]/.test(text);
  if (!jsonType && !((type === '' || type === 'text/plain') && looksJson)) {
    throw new RestSourceError(type === 'text/html' ? 'The address returned a web page, not data.' : 'The address did not return JSON.');
  }
  if (depthOf(text) > LIMITS.depthMax) {
    throw new RestSourceError('The reply is nested more than ' + LIMITS.depthMax + ' levels deep.');
  }
  let reply: unknown;
  try {
    reply = JSON.parse(text);
  } catch {
    throw new RestSourceError('The reply is not valid JSON.');
  }
  const items = itemsAt(reply, options.itemsPath);
  if (items === undefined) {
    throw new RestSourceError('The reply has no list of items at "' + options.itemsPath + '".');
  }
  return restRows(items, options.fields, options.idField);
}

// The body, read in chunks and stopped at the byte bound (a declared length past it stops before reading).
async function bodyText(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') ?? '0');
  if (declared > LIMITS.bytesMax) {
    throw new RestSourceError('The reply is larger than 8 MB.');
  }
  const reader = response.body?.getReader();
  if (reader === undefined) {
    return '';
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    size += chunk.value.byteLength;
    if (size > LIMITS.bytesMax) {
      await reader.cancel();
      throw new RestSourceError('The reply is larger than 8 MB.');
    }
    chunks.push(chunk.value);
  }
  const whole = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    whole.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(whole);
}

// The address and headers with the key, read here, inside load(), by its .env variable's name.
function withKey(options: RestOptions, start: URL): { readonly url: URL; readonly headers: Record<string, string> } {
  const url = new URL(start.href);
  const headers: Record<string, string> = { accept: 'application/json' };
  for (const header of options.headers ?? []) {
    const value = keyValue(header.env);
    headers[header.name] = header.scheme === 'bearer' ? 'Bearer ' + value : value;
  }
  for (const param of options.params ?? []) {
    url.searchParams.set(param.name, keyValue(param.env));
  }
  return { url, headers };
}

function keyValue(name: string): string {
  if (name.startsWith('PUBLIC_')) {
    throw new RestSourceError(name + ' starts with PUBLIC_, which would publish the key in the pages. Rename it.');
  }
  const env: Record<string, unknown> = import.meta.env;
  const value = env[name];
  if (typeof value !== 'string' || value.trim() === '' || /[\r\n]/.test(value)) {
    throw new RestSourceError(name + ' is not set in .env or the environment.');
  }
  return value.trim();
}

// A failed connection's code (ENOTFOUND, ECONNREFUSED, a certificate's), never its message: messages can quote the address.
function networkCode(error: unknown): string {
  const cause: unknown = error instanceof Error ? error.cause : undefined;
  const code: unknown = typeof cause === 'object' && cause !== null ? Reflect.get(cause, 'code') : undefined;
  return typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code) ? code : 'network error';
}

function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return 'an invalid address';
  }
}

/** The deepest nesting of [ and { outside strings: one pass over the text. */
export function depthOf(text: string): number {
  let depth = 0;
  let deepest = 0;
  let inString = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charCodeAt(index);
    if (inString) {
      if (char === 92) {
        index += 1;
      } else if (char === 34) {
        inString = false;
      }
    } else if (char === 34) {
      inString = true;
    } else if (char === 91 || char === 123) {
      depth += 1;
      deepest = Math.max(deepest, depth);
    } else if (char === 93 || char === 125) {
      depth -= 1;
    }
  }
  return deepest;
}

function readableKey(key: string): boolean {
  return key.length > 0 && key.length <= LIMITS.keyCharsMax && /^[A-Za-z_$][\w$-]*$/.test(key) && !UNSAFE_KEYS.includes(key);
}

/** An own property of a plain object, never an inherited one. */
export function ownValue(node: unknown, key: string): unknown {
  if (typeof node !== 'object' || node === null || Array.isArray(node) || UNSAFE_KEYS.includes(key)) {
    return undefined;
  }
  return Object.prototype.hasOwnProperty.call(node, key) ? Reflect.get(node, key) : undefined;
}

/** The array at the dotted list path ('' is the reply itself), or undefined. */
export function itemsAt(reply: unknown, itemsPath: string): readonly unknown[] | undefined {
  if (itemsPath.length > LIMITS.pathCharsMax) {
    return undefined;
  }
  const segments = itemsPath === '' ? [] : itemsPath.split('.');
  if (!segments.every(readableKey)) {
    return undefined;
  }
  let node: unknown = reply;
  for (const segment of segments) {
    node = ownValue(node, segment);
  }
  return Array.isArray(node) ? node : undefined;
}

function plainValue(value: unknown): string | number | boolean | undefined {
  if (typeof value === 'string') {
    return value.length <= LIMITS.textCharsMax ? value : undefined;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  return typeof value === 'boolean' ? value : undefined;
}

function keptValue(value: unknown, kind: RestField['kind']): RestValue | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (kind === 'value') {
    return plainValue(value);
  }
  if (kind === 'list') {
    if (!Array.isArray(value) || value.length > LIMITS.listItemsMax) {
      return undefined;
    }
    const items: (string | number | boolean)[] = [];
    for (const each of value) {
      const plain = plainValue(each);
      if (plain === undefined) {
        return undefined;
      }
      items.push(plain);
    }
    return items;
  }
  const json = JSON.stringify(value);
  return json.length <= LIMITS.textCharsMax ? json : undefined;
}

/** One item's fields as the schema reads them; absent, null or too-long values are left out. */
export function pickFields(item: unknown, fields: readonly RestField[]): Record<string, RestValue> {
  const data: Record<string, RestValue> = {};
  for (const field of fields) {
    if (UNSAFE_KEYS.includes(field.key)) {
      continue;
    }
    let value: unknown = item;
    for (const segment of field.path) {
      value = ownValue(value, segment);
    }
    const kept = keptValue(value, field.kind);
    if (kept !== undefined) {
      data[field.key] = kept;
    }
  }
  return data;
}

/** A page address from any text: lower case, accents dropped, anything else between words a hyphen. */
export function slugOf(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

/** The rows a list of items makes: the first 5,000, each with its page address; the rest counted. */
export function restRows(items: readonly unknown[], fields: readonly RestField[], idField: string): { readonly rows: RestRow[]; readonly skipped: number; readonly capped: number } {
  const kept = items.slice(0, LIMITS.itemsMax);
  const rows: RestRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const item of kept) {
    const data = pickFields(item, fields);
    const raw = Object.prototype.hasOwnProperty.call(data, idField) ? data[idField] : undefined;
    const id = typeof raw === 'string' || typeof raw === 'number' ? slugOf(String(raw)) : '';
    if (id === '' || id.length > LIMITS.idCharsMax || seen.has(id)) {
      skipped += 1;
    } else {
      seen.add(id);
      rows.push({ id, data });
    }
  }
  return { rows, skipped, capped: items.length - kept.length };
}
`;
