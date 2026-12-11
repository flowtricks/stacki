// What a connected CMS field holds and how it is edited: its type, read from
// the site's own schema code where there is one (sanitySchema.ts) and from the
// value where there is not, and the value itself as plain JSON.
//
// Every field is editable. Scalars are edited in place; an object or a
// location opens into its fields; a list holds items of its member types; an
// image or file is uploaded to the CMS; a reference picks a document; rich
// text is edited as formatted text. A field is written whole — the panel sends
// its new value, or its removal — so a list's order, an image's alt text and a
// rich text's marks travel together and nothing is half-written.

import { record, text } from '../core/boundary';
import { assert } from '../core/assert';
import { parseOptionalMessageRef, type MessageRef } from '../core/i18n/messageReference';
import { rebuildRemoteValue, type RemoteNode } from './cmsRemoteTree';

// No limit on how deeply types or values nest, nor on how large a value is:
// both are the person's own content (AGENTS.md rule 11).
export const REMOTE_SCHEMA_LIMITS = {
  fieldsMax: 120,
  membersMax: 24,
  rulesMax: 16,
  optionsMax: 200,
  nameCharsMax: 128,
  titleCharsMax: 200,
  descriptionCharsMax: 1000,
  valueCharsMax: 100_000,
} as const;

/** A video field: which of Bunny's files for the video its link names, e.g. `play_720p.mp4` or `playlist.m3u8`. */
export interface RemoteVideo {
  readonly file: string;
}

/** A file name Bunny serves for a video: one plain path segment. */
export function parseVideoFile(input: unknown): string {
  if (typeof input !== 'string' || !/^[a-z0-9_]+\.[a-z0-9]+$/.test(input)) {
    throw new Error('Invalid video file.');
  }
  return input;
}

export type RemoteScalarKind = 'string' | 'text' | 'url' | 'email' | 'number' | 'boolean' | 'date' | 'datetime' | 'slug';

export type RemoteType =
  | {
      readonly kind: RemoteScalarKind;
      readonly options: readonly RemoteOption[];
      /** A string that names a project file of this kind: an Astro `image()` path. */
      readonly asset?: 'image';
      /** A link to a video its field uploads to a Bunny Stream library: `z.string().meta({ stackiVideo: true })`. */
      readonly video?: RemoteVideo;
      /** Text written in this language: a Markdown entry's body is edited as formatted text. */
      readonly format?: 'markdown';
    }
  | { readonly kind: 'geopoint' }
  | {
      readonly kind: 'object';
      readonly name: string;
      readonly fields: readonly RemoteSchemaField[];
      /**
       * Set where the CMS tells list items apart by this type (a Sanity `_type`, a Payload
       * block), so a row says which it is: the schema's title, or '' when it gives none.
       */
      readonly typeTitle?: string;
      /** The icon the schema gives the type, as SVG markup; drawn as a picture, never as part of the page. */
      readonly typeIcon?: string;
      /** How one shows as a list row, from its schema's `preview` (paths into it). */
      readonly preview?: RemoteRowPreview;
      /** Fields side by side, from `options: { columns }` (2 to 4). */
      readonly columns?: number;
    }
  | { readonly kind: 'image'; readonly fields: readonly RemoteSchemaField[] }
  | { readonly kind: 'file' }
  | { readonly kind: 'reference'; readonly to: readonly string[] }
  | { readonly kind: 'array'; readonly of: readonly RemoteType[] }
  | { readonly kind: 'richText' };

/** A row's title path and the paths its subtitle joins, in order (`campus.name`). */
export interface RemoteRowPreview {
  readonly title: string | undefined;
  readonly parts: readonly string[];
}

/** A choice a string field offers instead of free text (`options.list`). */
export interface RemoteOption {
  readonly title: string;
  readonly value: string;
  /** The picture of the record it names, as a project file (an Astro entry's first image). */
  readonly imageFile?: string;
}

export interface RemoteSchemaField {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  /** Set on a field Stacki itself adds (an entry's Body): says `title` and `description` in the language on screen. */
  readonly titleRef?: MessageRef | undefined;
  readonly descriptionRef?: MessageRef | undefined;
  /** The Studio refuses to publish without it (`validation: (rule) => rule.required()`). */
  readonly required: boolean;
  /** The checks its schema states that can be read without running code. */
  readonly rules: readonly RemoteRule[];
  readonly type: RemoteType;
  /** Shown but not edited, as the Studio locks it; absent where it can be edited. */
  readonly readOnly?: RemoteReadOnly;
}

/**
 * When the Studio refuses edits to a field: `always` (`readOnly: true`), or
 * `when-set`, once it holds a value (`readOnly: ({ value }) => value !== undefined`),
 * so a choice made once is kept. A rule that asks who is signed in is the
 * Studio's own code, so that field stays editable.
 */
export type RemoteReadOnly = 'always' | 'when-set';

const READ_ONLY = ['always', 'when-set'] as const;

/** Whether a field takes no edit while it holds `value`. */
export function isLocked(field: Pick<RemoteSchemaField, 'readOnly'>, value: RemoteValue | undefined): boolean {
  switch (field.readOnly) {
    case undefined:
      return false;
    case 'always':
      return true;
    case 'when-set':
      return value !== undefined;
    default: {
      const exhaustive: never = field.readOnly;
      return exhaustive;
    }
  }
}

/**
 * One validation check from a schema's `validation: (rule) => rule.…` chain.
 * An `error` blocks publishing, as in the Studio; a `warning` only says so.
 */
export type RemoteRule = { readonly level: 'error' | 'warning' } & (
  | { readonly kind: 'required' | 'email' | 'unique' | 'integer' | 'positive' }
  | { readonly kind: 'min' | 'max' | 'length'; readonly limit: number }
  | { readonly kind: 'uri'; readonly schemes: readonly string[]; readonly relative: boolean }
);

const RULE_KINDS = ['required', 'email', 'unique', 'integer', 'positive'] as const;
const LIMIT_KINDS = ['min', 'max', 'length'] as const;

export function parseRemoteRule(input: unknown): RemoteRule {
  const value = record(input);
  const level = value['level'];
  if (level !== 'error' && level !== 'warning') {
    throw new Error('Invalid rule level.');
  }
  const kind = value['kind'];
  const plain = RULE_KINDS.find((candidate) => candidate === kind);
  if (plain !== undefined) {
    return { level, kind: plain };
  }
  const limited = LIMIT_KINDS.find((candidate) => candidate === kind);
  if (limited !== undefined) {
    const limit = value['limit'];
    if (typeof limit !== 'number' || !Number.isFinite(limit)) {
      throw new Error('Invalid rule limit.');
    }
    return { level, kind: limited, limit };
  }
  if (kind !== 'uri') {
    throw new Error('Unknown rule.');
  }
  const schemes = bounded(value['schemes'], REMOTE_SCHEMA_LIMITS.optionsMax).map((scheme) => short(scheme, 32));
  const relative = value['relative'];
  if (typeof relative !== 'boolean') {
    throw new Error('Invalid rule option.');
  }
  assert(schemes.length <= REMOTE_SCHEMA_LIMITS.optionsMax, 'A rule names few schemes');
  return { level, kind, schemes, relative };
}

/** A JSON value as a CMS stores it. Absence is `undefined`; JSON's null is dropped. */
export type RemoteValue = string | number | boolean | readonly RemoteValue[] | { readonly [key: string]: RemoteValue };

const SCALARS: readonly RemoteScalarKind[] = ['string', 'text', 'url', 'email', 'number', 'boolean', 'date', 'datetime', 'slug'];

// A leading digit is allowed: exported content names fields `1-logo-svg`.
const NAME = /^[A-Za-z0-9_][\w.-]{0,127}$/;

/** A field type, however deeply it nests; `table` holds the types it names by `{ kind: "ref" }` (cmsRemoteTypeWire.ts). */
export function parseRemoteType(input: unknown, table?: unknown): RemoteType {
  return remoteTypeReader(table).type(input);
}

export function parseRemoteSchemaField(input: unknown): RemoteSchemaField {
  return remoteTypeReader(undefined).field(input);
}

export interface RemoteTypeReader {
  readonly type: (input: unknown) => RemoteType;
  readonly field: (input: unknown) => RemoteSchemaField;
}

/** A field while the types inside it are still being read. */
type OpenField = Omit<RemoteSchemaField, 'type'> & { type: RemoteType };

interface Reading {
  readonly input: unknown;
  readonly place: (type: RemoteType) => void;
}

// What a type's place holds until it is read.
const UNREAD: RemoteType = { kind: 'string', options: [] };

/**
 * Reads the field types of one document. A type is made first and its inner
 * types read from a queue, so nesting never grows the call stack; each input
 * object is read once, so a type that contains itself becomes one that does.
 */
export function remoteTypeReader(table: unknown): RemoteTypeReader {
  const entries: readonly unknown[] = table === undefined ? [] : list(table);
  const read = new Map<unknown, RemoteType>();
  const pending: Reading[] = [];
  const open = (input: unknown): RemoteType => {
    const target = referenced(input, entries);
    const known = read.get(target);
    if (known !== undefined) {
      return known;
    }
    const type = openType(record(target), pending);
    read.set(target, type);
    return type;
  };
  const drain = () => {
    // Each distinct input object queues its own inner types once, so the input's size bounds the queue.
    for (let at = 0; at < pending.length; at++) {
      const next = pending[at];
      assert(next !== undefined, 'A queued type is in bounds');
      next.place(open(next.input));
    }
    pending.length = 0;
  };
  return {
    type: (input) => {
      const type = open(input);
      drain();
      return type;
    },
    field: (input) => {
      const field = openField(input, pending);
      drain();
      return field;
    },
  };
}

function referenced(input: unknown, table: readonly unknown[]): unknown {
  const value = record(input);
  if (value['kind'] !== 'ref') {
    return input;
  }
  const index = value['ref'];
  const entry = typeof index === 'number' && Number.isSafeInteger(index) ? table[index] : undefined;
  if (entry === undefined || record(entry)['kind'] === 'ref') {
    throw new Error('Unknown field type.');
  }
  return entry;
}

// One type, with its inner types queued.
function openType(value: Readonly<Record<string, unknown>>, pending: Reading[]): RemoteType {
  const kind = value['kind'];
  const scalar = SCALARS.find((candidate) => candidate === kind);
  if (scalar !== undefined) {
    return { kind: scalar, options: parseOptions(value['options']), ...parseAsset(value, scalar), ...parseVideo(value, scalar), ...parseFormat(value, scalar) };
  }
  switch (kind) {
    case 'geopoint':
    case 'file':
    case 'richText':
      return { kind };
    case 'object': {
      const preview = value['preview'];
      return {
        kind,
        name: name(value['name']),
        fields: openFields(value['fields'], pending),
        ...parseTypeTitle(value['typeTitle']),
        ...parseTypeIcon(value['typeIcon']),
        ...(preview === undefined ? {} : { preview: parseRowPreview(preview) }),
        ...parseColumns(value['columns']),
      };
    }
    case 'image':
      return { kind, fields: openFields(value['fields'], pending) };
    case 'reference':
      return { kind, to: bounded(value['to'], REMOTE_SCHEMA_LIMITS.membersMax).map(name) };
    case 'array': {
      const of: RemoteType[] = [];
      for (const [index, member] of list(value['of']).entries()) {
        of.push(UNREAD);
        pending.push({ input: member, place: (type) => (of[index] = type) });
      }
      return { kind, of };
    }
    default:
      throw new Error('Unknown field type.');
  }
}

function openField(input: unknown, pending: Reading[]): RemoteSchemaField {
  const value = record(input);
  const required = value['required'];
  if (typeof required !== 'boolean') {
    throw new Error('Expected whether the field is required.');
  }
  const titleRef = parseOptionalMessageRef(value['titleRef']);
  const descriptionRef = parseOptionalMessageRef(value['descriptionRef']);
  const field: OpenField = {
    name: name(value['name']),
    required,
    rules: bounded(value['rules'], REMOTE_SCHEMA_LIMITS.rulesMax).map(parseRemoteRule),
    title: short(value['title'], REMOTE_SCHEMA_LIMITS.titleCharsMax),
    description: short(value['description'], REMOTE_SCHEMA_LIMITS.descriptionCharsMax),
    type: UNREAD,
    ...parseReadOnly(value['readOnly']),
    ...(titleRef === undefined ? {} : { titleRef }),
    ...(descriptionRef === undefined ? {} : { descriptionRef }),
  };
  pending.push({ input: value['type'], place: (type) => (field.type = type) });
  assert(field.name.length > 0, 'A field has a name');
  return field;
}

/** A stored value: JSON with string lengths checked; nulls dropped. Any depth, any size. */
export function parseRemoteValue(input: unknown): RemoteValue | undefined {
  return rebuildRemoteValue(input, remoteNode);
}

/** One node of a stored value, checked. */
export function remoteNode(input: unknown): RemoteNode {
  if (input === null || input === undefined) {
    return { kind: 'leaf', value: undefined };
  }
  if (typeof input === 'string') {
    if (input.length > REMOTE_SCHEMA_LIMITS.valueCharsMax) {
      throw new Error('The value is too long.');
    }
    return { kind: 'leaf', value: input };
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('Expected a finite number.');
    }
    return { kind: 'leaf', value: input };
  }
  if (typeof input === 'boolean') {
    return { kind: 'leaf', value: input };
  }
  if (Array.isArray(input)) {
    return { kind: 'list', items: input };
  }
  const entries = Object.entries(record(input));
  if (entries.some(([key]) => !/^[A-Za-z0-9_$][\w$-]{0,127}$/.test(key))) {
    throw new Error('Invalid key in a value.');
  }
  return { kind: 'record', entries };
}

function parseReadOnly(input: unknown): { readonly readOnly?: RemoteReadOnly } {
  if (input === undefined) {
    return {};
  }
  const readOnly = READ_ONLY.find((candidate) => candidate === input);
  if (readOnly === undefined) {
    throw new Error('Invalid read-only rule.');
  }
  assert(READ_ONLY.includes(readOnly), 'A read-only rule is a known one');
  return { readOnly };
}

// Only a string names a file; an asset mark on anything else is refused.
function parseAsset(value: Readonly<Record<string, unknown>>, kind: RemoteScalarKind): { readonly asset?: 'image' } {
  const asset = value['asset'];
  if (asset === undefined) {
    return {};
  }
  if (asset !== 'image' || kind !== 'string') {
    throw new Error('Invalid asset field.');
  }
  assert(kind === 'string', 'Only a string field names an asset');
  return { asset };
}

// Only a string holds a video's link; a video mark on anything else is refused.
function parseVideo(value: Readonly<Record<string, unknown>>, kind: RemoteScalarKind): { readonly video?: RemoteVideo } {
  const video = value['video'];
  if (video === undefined) {
    return {};
  }
  if (kind !== 'string' || typeof video !== 'object' || video === null) {
    throw new Error('Invalid video field.');
  }
  return { video: { file: parseVideoFile(Reflect.get(video, 'file')) } };
}

function parseFormat(value: Readonly<Record<string, unknown>>, kind: RemoteScalarKind): { readonly format?: 'markdown' } {
  const format = value['format'];
  if (format === undefined) {
    return {};
  }
  // Only long text is written in a language; a one-line string never is.
  if (format !== 'markdown' || kind !== 'text') {
    throw new Error('Invalid text format.');
  }
  assert(kind === 'text', 'Only a text field is written in a language');
  return { format };
}

const PREVIEW_PATH = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/;

function parseTypeTitle(input: unknown): { readonly typeTitle?: string } {
  return input === undefined ? {} : { typeTitle: short(input, REMOTE_SCHEMA_LIMITS.titleCharsMax) };
}

// The person's own drawing, so of any size.
function parseTypeIcon(input: unknown): { readonly typeIcon?: string } {
  if (input === undefined) {
    return {};
  }
  const typeIcon = text(input);
  if (!typeIcon.startsWith('<svg') || !typeIcon.endsWith('</svg>')) {
    throw new Error('Invalid type icon.');
  }
  return { typeIcon };
}

function parseColumns(input: unknown): { readonly columns?: number } {
  if (input === undefined) {
    return {};
  }
  if (input !== 2 && input !== 3 && input !== 4) {
    throw new Error('Invalid column count.');
  }
  assert(Number.isSafeInteger(input), 'A column count is whole');
  return { columns: input };
}

function parseRowPreview(input: unknown): RemoteRowPreview {
  const value = record(input);
  const path = (entry: unknown): string => {
    const text = short(entry, REMOTE_SCHEMA_LIMITS.nameCharsMax);
    if (!PREVIEW_PATH.test(text)) {
      throw new Error('Invalid preview path.');
    }
    assert(!text.includes('..'), 'A preview path has no empty steps');
    return text;
  };
  const parts = bounded(value['parts'], REMOTE_SCHEMA_LIMITS.membersMax).map(path);
  assert(parts.length <= REMOTE_SCHEMA_LIMITS.membersMax, 'A preview joins few values');
  return { title: value['title'] === undefined ? undefined : path(value['title']), parts };
}

function openFields(input: unknown, pending: Reading[]): RemoteSchemaField[] {
  const fields = bounded(input, REMOTE_SCHEMA_LIMITS.fieldsMax).map((field) => openField(field, pending));
  if (new Set(fields.map((field) => field.name)).size !== fields.length) {
    throw new Error('A field is named twice.');
  }
  assert(fields.length <= REMOTE_SCHEMA_LIMITS.fieldsMax, 'A type holds a bounded field list');
  return fields;
}

function parseOptions(input: unknown): RemoteOption[] {
  return bounded(input, REMOTE_SCHEMA_LIMITS.optionsMax).map((option) => {
    const value = record(option);
    return {
      title: short(value['title'], REMOTE_SCHEMA_LIMITS.titleCharsMax),
      value: short(value['value'], REMOTE_SCHEMA_LIMITS.titleCharsMax),
      ...(value['imageFile'] === undefined ? {} : { imageFile: parseProjectFile(value['imageFile']) }),
    };
  });
}

/** A path inside the project: relative, forward slashes, never climbing out of it. */
export function parseProjectFile(input: unknown): string {
  const file = text(input);
  if (file.length === 0 || file.length > 1024 || file.startsWith('/') || file.includes('\\')) {
    throw new Error('Invalid document file.');
  }
  if (file.split('/').some((part) => part === '..' || part === '' || part.includes('\0'))) {
    throw new Error('Invalid document file.');
  }
  assert(!file.startsWith('/'), 'A document file is relative to its project');
  return file;
}

function name(input: unknown): string {
  const value = text(input);
  if (!NAME.test(value)) {
    throw new Error('Invalid field or type name.');
  }
  assert(value.length <= REMOTE_SCHEMA_LIMITS.nameCharsMax, 'A name stays within its bound');
  return value;
}

function short(input: unknown, max: number): string {
  const value = text(input);
  if (value.length > max) {
    throw new Error('A schema label is too long.');
  }
  assert(value.length <= max, 'A label stays within its bound');
  return value;
}

function list(input: unknown): unknown[] {
  if (!Array.isArray(input)) {
    throw new Error('Expected a list.');
  }
  return input;
}

function bounded(input: unknown, max: number): unknown[] {
  assert(Number.isSafeInteger(max), 'A list bound is a whole number');
  if (!Array.isArray(input)) {
    throw new Error('Expected a list.');
  }
  if (input.length > max) {
    throw new Error('Too many items.');
  }
  return input;
}

/** The plain-object view of a value, or undefined when it is not one. */
export function remoteObject(value: RemoteValue | undefined): { readonly [key: string]: RemoteValue } | undefined {
  if (value === undefined || typeof value !== 'object' || isRemoteList(value)) {
    return undefined;
  }
  return value;
}

/** The list view of a value, or undefined when it is not one. */
export function remoteList(value: RemoteValue | undefined): readonly RemoteValue[] | undefined {
  return value !== undefined && isRemoteList(value) ? value : undefined;
}

// `Array.isArray` does not narrow a readonly array out of a union; this does.
function isRemoteList(value: RemoteValue): value is readonly RemoteValue[] {
  return Array.isArray(value);
}
