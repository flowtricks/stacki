// What crosses between the CMS panel and Desktop's main process for a REST API source, on its own channel
// (`cmsRest:request`, docs/contracts.md). Its own channel, not the content calls Studio's server also answers,
// because two requests carry a key the person typed: the sample fetch before the source is saved, and the add that
// saves it to `.env`. A key's value crosses once, renderer to main, and never comes back: no answer below has a field
// that could hold it. Studio has no such channel, so the step and Refresh are Desktop's (plan decision 7).
//
// Planning (Review changes) still goes through `sourcePlan` on the content calls, since a plan names keys by their
// `.env` variable only: the `add-rest`, `edit-rest` and `remove-rest` requests below.
import { assert } from '../../../core/assert';
import { record, text } from '../../../core/boundary';
import { SECRETS_IGNORE_STATES, type SecretsIgnore } from '../../secrets';
// Type-only: csvSourceContract.ts imports this module's plan parser, so values are not imported back from it.
import type { SourceStep } from '../csvSourceContract';
import { isRestFieldType, kindOfType, type DetectedField, type DetectedList, type RestFieldType } from './restDetect';
import { parseKeyEnvName, parseKeyHeaderName, parseKeyParamName, parseKeyValue, type RestKey } from './restKey';
import { REST_SOURCE_LIMITS } from './restLimits';
import { isReadableKey, pathSegments, type RestFieldPath } from './restPick';

/** One field as the person set it up: where it is read, how it is kept, and its type in the schema. */
export interface RestFieldSpec extends RestFieldPath {
  readonly type: RestFieldType;
}

/** Everything the Add source step decided. No key value: a key is named by its `.env` variable. */
export interface RestSourceSpec {
  readonly collection: string;
  /** https only; the host here is the one the generated loader is pinned to. */
  readonly url: string;
  /** Dotted keys to the list of items; empty when the reply is the list. */
  readonly itemsPath: string;
  readonly key: RestKey;
  /** The field key whose values become page addresses. */
  readonly idField: string;
  readonly fields: readonly RestFieldSpec[];
  /** Keep a copy of the rows in the project (`src/data/<collection>.snapshot.json`). */
  readonly snapshot: 'save' | 'none';
}

/** How a key is sent, before it has a variable: as Bearer, a named header, or a named query parameter. */
export type KeySend = { readonly kind: 'bearer' } | { readonly kind: 'header'; readonly name: string } | { readonly kind: 'query'; readonly name: string };

/** The key a sample fetch uses: none, one just typed (its value crosses once), or one already saved in `.env`. */
export type PreviewKey =
  | { readonly kind: 'none' }
  | { readonly kind: 'typed'; readonly send: KeySend; readonly value: string }
  | { readonly kind: 'saved'; readonly send: KeySend; readonly env: string };

export interface RestPreviewRequest {
  readonly url: string;
  readonly key: PreviewKey;
  /** The list the person picked; undefined lets the host pick the first one it finds. */
  readonly itemsPath: string | undefined;
}

/** A sample fetch's answer: where the lists are, the chosen one's fields and first rows. Never a header or a key. */
export interface RestPreview {
  /** The address's host in ASCII (punycode), the one the loader will be pinned to. */
  readonly host: string;
  readonly lists: readonly DetectedList[];
  readonly itemsPath: string | undefined;
  readonly itemCount: number;
  readonly fields: readonly DetectedField[];
  /** The first items' cells, by field, as text. */
  readonly rows: readonly (readonly string[])[];
  readonly idSuggestion: string | undefined;
  /** Fields whose sampled values all give a page address, none repeated. */
  readonly addressKeys: readonly string[];
}

/** What the step opens with: the `.env` variable names in use (never a value), so a new key gets a free name. */
export interface RestStart {
  readonly envNames: readonly string[];
}

/** An existing source, to set up again: its spec as the config states it, and whether its key is in `.env`. */
export interface RestConnection {
  readonly spec: RestSourceSpec;
  readonly keySaved: boolean;
}

export interface RestRefreshed {
  readonly fetchedAtMs: number;
  readonly rowCount: number;
  readonly skipped: number;
  readonly capped: number;
}

/** A written add or edit: its undo step, and where `.env` stands with Git when a key was saved (else `none`). */
export interface RestWritten {
  readonly step: SourceStep;
  readonly envIgnore: SecretsIgnore | 'none';
}

export type RestRequest =
  | { readonly operation: 'start' }
  | { readonly operation: 'preview'; readonly preview: RestPreviewRequest }
  | { readonly operation: 'connection'; readonly collection: string }
  | { readonly operation: 'add'; readonly spec: RestSourceSpec; readonly revision: string; readonly keyValue: string | undefined }
  | { readonly operation: 'edit'; readonly collection: string; readonly spec: RestSourceSpec; readonly revision: string; readonly keyValue: string | undefined }
  | {
      readonly operation: 'remove';
      readonly collection: string;
      readonly revision: string;
      readonly snapshot: 'keep' | 'delete';
      readonly key: 'keep' | 'delete';
    }
  | { readonly operation: 'refresh'; readonly collection: string }
  | { readonly operation: 'ignoreEnv' };

/** The plan requests the REST source adds to `sourcePlan` (csvSourceContract.ts SourcePlanRequest). */
/** `typed`: the person typed a key now, saved to `.env` on Add; `saved`: the key already in `.env` stays (or none). */
export type KeyEntry = 'typed' | 'saved';

export type RestPlanRequest =
  | { readonly kind: 'add-rest'; readonly spec: RestSourceSpec; readonly key: KeyEntry }
  | { readonly kind: 'edit-rest'; readonly collection: string; readonly spec: RestSourceSpec; readonly key: KeyEntry }
  | { readonly kind: 'remove-rest'; readonly collection: string; readonly snapshot: 'keep' | 'delete'; readonly key: 'keep' | 'delete' };

// --- requests, parsed by main --------------------------------------------------------------------

export function parseRestRequest(input: unknown): RestRequest {
  const value = record(input);
  switch (value['operation']) {
    case 'start':
      return { operation: 'start' };
    case 'preview':
      return { operation: 'preview', preview: parseRestPreviewRequest(value['preview']) };
    case 'connection':
      return { operation: 'connection', collection: parseCollection(value['collection']) };
    case 'add':
      return {
        operation: 'add',
        spec: parseRestSourceSpec(value['spec']),
        revision: parseRevision(value['revision']),
        keyValue: optionalKeyValue(value['keyValue']),
      };
    case 'edit':
      return {
        operation: 'edit',
        collection: parseCollection(value['collection']),
        spec: parseRestSourceSpec(value['spec']),
        revision: parseRevision(value['revision']),
        keyValue: optionalKeyValue(value['keyValue']),
      };
    case 'remove':
      return {
        operation: 'remove',
        collection: parseCollection(value['collection']),
        revision: parseRevision(value['revision']),
        snapshot: keepOrDelete(value['snapshot']),
        key: keepOrDelete(value['key']),
      };
    case 'refresh':
      return { operation: 'refresh', collection: parseCollection(value['collection']) };
    case 'ignoreEnv':
      return { operation: 'ignoreEnv' };
    default:
      throw new Error('Unknown REST source request.');
  }
}

export function parseRestPlanRequest(input: unknown): RestPlanRequest {
  const value = record(input);
  switch (value['kind']) {
    case 'add-rest':
      return { kind: 'add-rest', spec: parseRestSourceSpec(value['spec']), key: keyEntry(value['key']) };
    case 'edit-rest':
      return { kind: 'edit-rest', collection: parseCollection(value['collection']), spec: parseRestSourceSpec(value['spec']), key: keyEntry(value['key']) };
    case 'remove-rest':
      return {
        kind: 'remove-rest',
        collection: parseCollection(value['collection']),
        snapshot: keepOrDelete(value['snapshot']),
        key: keepOrDelete(value['key']),
      };
    default:
      throw new Error('Unknown REST source plan.');
  }
}

export function isRestPlanKind(kind: unknown): kind is RestPlanRequest['kind'] {
  return kind === 'add-rest' || kind === 'edit-rest' || kind === 'remove-rest';
}

export function parseRestPreviewRequest(input: unknown): RestPreviewRequest {
  const value = record(input);
  const itemsPath = value['itemsPath'];
  return {
    url: parseSourceURL(value['url']),
    key: parsePreviewKey(value['key']),
    itemsPath: itemsPath === undefined ? undefined : parseItemsPath(itemsPath),
  };
}

export function parseRestSourceSpec(input: unknown): RestSourceSpec {
  const value = record(input);
  const fields = boundedList(value['fields'], REST_SOURCE_LIMITS.fieldsMax).map(parseFieldSpec);
  if (fields.length === 0) {
    throw new Error('A source keeps at least one field.');
  }
  const keys = new Set(fields.map((field) => field.key));
  if (keys.size !== fields.length) {
    throw new Error('Two fields share a key.');
  }
  const idField = parseFieldKey(value['idField']);
  const address = fields.find((field) => field.key === idField);
  if (address === undefined) {
    throw new Error('The address field is not one of the fields.');
  }
  if (address.kind !== 'value') {
    throw new Error('Page addresses come from a plain field.');
  }
  const snapshot = value['snapshot'];
  if (snapshot !== 'save' && snapshot !== 'none') {
    throw new Error('Expected whether to save a copy.');
  }
  const spec: RestSourceSpec = {
    collection: parseNewCollection(value['collection']),
    url: parseSourceURL(value['url']),
    itemsPath: parseItemsPath(value['itemsPath']),
    key: parseRestKey(value['key']),
    idField,
    fields,
    snapshot,
  };
  assert(spec.fields.length <= REST_SOURCE_LIMITS.fieldsMax, 'A REST spec keeps a bounded number of fields');
  return spec;
}

export function parseRestKey(input: unknown): RestKey {
  const value = record(input);
  switch (value['kind']) {
    case 'none':
      return { kind: 'none' };
    case 'bearer':
      return { kind: 'bearer', env: parseEnv(value['env']) };
    case 'header':
      return { kind: 'header', name: checked(parseKeyHeaderName(text(value['name']))), env: parseEnv(value['env']) };
    case 'query':
      return { kind: 'query', name: checked(parseKeyParamName(text(value['name']))), env: parseEnv(value['env']) };
    default:
      throw new Error('Unknown key placement.');
  }
}

// --- answers, parsed by the panel ----------------------------------------------------------------

export function parseRestStart(input: unknown): RestStart {
  const value = record(input);
  return { envNames: boundedList(value['envNames'], 1000).map((name) => boundedText(name, 256)) };
}

export function parseRestPreview(input: unknown): RestPreview {
  const value = record(input);
  const lists = boundedList(value['lists'], REST_SOURCE_LIMITS.listsMax).map((each) => {
    const list = record(each);
    return { path: parseItemsPath(list['path']), count: count(list['count']) };
  });
  const fields = boundedList(value['fields'], REST_SOURCE_LIMITS.fieldsMax).map(parseDetectedField);
  const rows = boundedList(value['rows'], REST_SOURCE_LIMITS.previewRowsMax).map((row) =>
    boundedList(row, REST_SOURCE_LIMITS.fieldsMax).map((cell) => boundedText(cell, REST_SOURCE_LIMITS.previewCellCharsMax)),
  );
  const itemsPath = value['itemsPath'];
  const idSuggestion = value['idSuggestion'];
  return {
    host: boundedText(value['host'], 253),
    lists,
    itemsPath: itemsPath === undefined ? undefined : parseItemsPath(itemsPath),
    itemCount: count(value['itemCount']),
    fields,
    rows,
    idSuggestion: idSuggestion === undefined ? undefined : parseFieldKey(idSuggestion),
    addressKeys: boundedList(value['addressKeys'], REST_SOURCE_LIMITS.fieldsMax).map(parseFieldKey),
  };
}

export function parseRestConnection(input: unknown): RestConnection {
  const value = record(input);
  const keySaved = value['keySaved'];
  if (typeof keySaved !== 'boolean') {
    throw new Error('Expected whether the key is saved.');
  }
  return { spec: parseRestSourceSpec(value['spec']), keySaved };
}

export function parseRestRefreshed(input: unknown): RestRefreshed {
  const value = record(input);
  return { fetchedAtMs: count(value['fetchedAtMs']), rowCount: count(value['rowCount']), skipped: count(value['skipped']), capped: count(value['capped']) };
}

export function parseRestWritten(input: unknown): RestWritten {
  const value = record(input);
  const envIgnore = value['envIgnore'];
  const ignore = envIgnore === 'none' ? 'none' : SECRETS_IGNORE_STATES.find((state) => state === envIgnore);
  if (ignore === undefined) {
    throw new Error('Unknown .env state.');
  }
  return { step: parseSourceStep(value['step']), envIgnore: ignore };
}

export function parseIgnoreAnswer(input: unknown): SecretsIgnore {
  const state = SECRETS_IGNORE_STATES.find((each) => each === input);
  if (state === undefined) {
    throw new Error('Unknown .env state.');
  }
  return state;
}

// --- pieces ----------------------------------------------------------------------------------------

// The same rules as csvSourceContract.ts parseRevision and parseSourceStep, which this module cannot import.
function parseRevision(input: unknown): string {
  const revision = text(input);
  if (!/^[0-9a-f]{16,128}$/.test(revision)) {
    throw new Error('Invalid revision.');
  }
  return revision;
}

function parseSourceStep(input: unknown): SourceStep {
  const value = record(input);
  const undo = text(value['undo']);
  const collection = value['collection'];
  if (!/^[0-9a-f-]{8,64}$/.test(undo)) {
    throw new Error('Invalid undo token.');
  }
  return { undo, row: undefined, collection: collection === undefined ? undefined : parseCollection(collection) };
}

/** A source's address: https, no user name or password, bounded. safeFetch checks the rest when it fetches. */
export function parseSourceURL(input: unknown): string {
  const value = boundedText(input, 2048).trim();
  if (!URL.canParse(value)) {
    throw new Error('Expected a web address.');
  }
  const url = new URL(value);
  if (url.protocol !== 'https:') {
    throw new Error('Only https:// addresses work here.');
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('An address carries no user name or password.');
  }
  if (/[\u0000- \u007f\\]/.test(value)) {
    throw new Error('An address has no spaces or control characters.');
  }
  return value;
}

export function parseItemsPath(input: unknown): string {
  const path = boundedText(input, REST_SOURCE_LIMITS.pathCharsMax);
  if (pathSegments(path) === undefined) {
    throw new Error('Invalid list path.');
  }
  return path;
}

function parsePreviewKey(input: unknown): PreviewKey {
  const value = record(input);
  switch (value['kind']) {
    case 'none':
      return { kind: 'none' };
    case 'typed':
      return {
        kind: 'typed',
        send: parseKeySend(value['send']),
        value: checked(parseKeyValue(boundedText(value['value'], REST_SOURCE_LIMITS.keyValueCharsMax + 64))),
      };
    case 'saved':
      return { kind: 'saved', send: parseKeySend(value['send']), env: parseEnv(value['env']) };
    default:
      throw new Error('Unknown key.');
  }
}

function parseKeySend(input: unknown): KeySend {
  const value = record(input);
  switch (value['kind']) {
    case 'bearer':
      return { kind: 'bearer' };
    case 'header':
      return { kind: 'header', name: checked(parseKeyHeaderName(text(value['name']))) };
    case 'query':
      return { kind: 'query', name: checked(parseKeyParamName(text(value['name']))) };
    default:
      throw new Error('Unknown key placement.');
  }
}

function parseFieldSpec(input: unknown): RestFieldSpec {
  const value = record(input);
  const type = value['type'];
  if (!isRestFieldType(type)) {
    throw new Error('Unknown field type.');
  }
  const path = boundedList(value['path'], REST_SOURCE_LIMITS.fieldPathSegmentsMax).map((segment) => {
    const key = boundedText(segment, REST_SOURCE_LIMITS.keyCharsMax);
    if (!isReadableKey(key)) {
      throw new Error('Invalid field path.');
    }
    return key;
  });
  if (path.length === 0) {
    throw new Error('A field has a path.');
  }
  const kind = value['kind'];
  if (kind !== 'value' && kind !== 'list' && kind !== 'json') {
    throw new Error('Unknown field kind.');
  }
  // A type reads one kind of value; a list kept as text is the one allowed change of kind.
  if (kindOfType(type) !== kind && !(kind === 'list' && type === 'json')) {
    throw new Error('A field type does not fit its values.');
  }
  return { key: parseFieldKey(value['key']), path, kind: type === 'json' ? 'json' : kind, type };
}

function parseDetectedField(input: unknown): DetectedField {
  const value = record(input);
  const spec = parseFieldSpec({ ...value, type: value['guess'] });
  return {
    key: spec.key,
    path: spec.path,
    kind: spec.kind,
    label: boundedText(value['label'], REST_SOURCE_LIMITS.pathCharsMax),
    guess: spec.type,
    present: count(value['present']),
  };
}

/** A field key the schema uses: an identifier, never a prototype key. */
export function parseFieldKey(input: unknown): string {
  const key = boundedText(input, REST_SOURCE_LIMITS.keyCharsMax);
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') {
    throw new Error('Invalid field key.');
  }
  return key;
}

function parseCollection(input: unknown): string {
  const name = text(input);
  if (!/^[A-Za-z_][\w.-]{0,127}$/.test(name)) {
    throw new Error('Invalid collection name.');
  }
  return name;
}

// A new collection's name, as the CSV source names one: lower camelCase, so it is also a plain constant name.
function parseNewCollection(input: unknown): string {
  const name = text(input);
  if (!/^[a-z][A-Za-z0-9]{0,63}$/.test(name)) {
    throw new Error('A collection name starts with a lower-case letter and has only letters and digits.');
  }
  return name;
}

function parseEnv(input: unknown): string {
  return checked(parseKeyEnvName(text(input)));
}

function optionalKeyValue(input: unknown): string | undefined {
  return input === undefined ? undefined : checked(parseKeyValue(boundedText(input, REST_SOURCE_LIMITS.keyValueCharsMax + 64)));
}

function keyEntry(input: unknown): KeyEntry {
  if (input !== 'typed' && input !== 'saved') {
    throw new Error('Expected whether a key was typed.');
  }
  return input;
}

function keepOrDelete(input: unknown): 'keep' | 'delete' {
  if (input !== 'keep' && input !== 'delete') {
    throw new Error('Expected keep or delete.');
  }
  return input;
}

// A refused name or value: the rule it broke, never the text itself (a key's value must not reach an error).
function checked<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string }): T {
  if (!result.ok) {
    throw new Error(`Refused: ${result.error}.`);
  }
  return result.value;
}

function boundedList(input: unknown, max: number): readonly unknown[] {
  if (!Array.isArray(input) || input.length > max) {
    throw new Error('Expected a bounded list.');
  }
  const items: readonly unknown[] = input;
  return items;
}

function boundedText(input: unknown, max: number): string {
  const value = text(input);
  if (value.length > max) {
    throw new Error('Text exceeds its limit.');
  }
  return value;
}

function count(input: unknown): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0) {
    throw new Error('Expected a whole number.');
  }
  return input;
}
