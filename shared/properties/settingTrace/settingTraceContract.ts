// Where a setting written as code really comes from: the contract between a settings screen and whoever holds the
// project's files (Electron's main process on Desktop). The screen names a setting by its path in astro.config
// (`['site']`); the host reads the config and the files it imports as text, never running any of it, and says
// where the setting is written (the lines of its property, key through value), each name it followed to reach the
// value (`SITE_URL` › `src/consts.ts:3`), and what the value is when that can be known without running code: a
// plain literal, an environment variable (named, set or not, its value masked when the name looks secret), or
// why it cannot be known. A literal found in a project file may be changed in place: the screen sends back the
// exact token it was shown, and the host replaces only that token, reviewed first and undone as one step.
// Replies are parsed in settingTraceReplies.ts.
import { assert } from '../../core/assert';
import { count, digest, record, text } from '../../core/boundary';
import type { Digest } from '../../core/brand';
import type { Result } from '../../core/result';
import type { ChangePreview } from '../siteSettings/changePreview';
import { SETTING_TRACE_LIMITS } from './settingTraceLimits';

/** A setting's path in astro.config: `['build', 'format']`. */
export type TracePath = readonly string[];

/** Lines of one project file, 1-based and inclusive: what a chip opens and the code window highlights. */
export interface TraceSpan {
  readonly file: string;
  readonly line: number;
  readonly lineLast: number;
}

export const TRACE_HOP_KINDS = ['name', 'import', 'property', 'env'] as const;
/** `name`: a declaration followed; `import`: an import followed into another file; `property`: a key picked from an object; `env`: an environment file. */
export type TraceHopKind = (typeof TRACE_HOP_KINDS)[number];

export interface TraceHop {
  readonly kind: TraceHopKind;
  /** What the chip says: the name (`SITE_URL`), the key path (`links.home`) or the variable. */
  readonly label: string;
  readonly span: TraceSpan;
}

export const TRACE_REASONS = ['call', 'computed', 'package', 'missing-file', 'missing-name', 'depth', 'cycle', 'too-large', 'unreadable', 'unset'] as const;
/**
 * Why a value cannot be known without running code. `call`: a function makes it. `computed`: an expression,
 * a reassignable or destructured name, a spread. `package`: it comes from a package, not the project's files.
 * `missing-file`, `missing-name`: an import that points at nothing. `depth`: the chain is longer than the bound.
 * `cycle`: names that lead back to themselves. `too-large`, `unreadable`: a file that cannot be read as text.
 * `unset`: the config does not write the setting.
 */
export type TraceReason = (typeof TRACE_REASONS)[number];

export type TraceLiteral = string | number | boolean;

/** The one token a literal edit replaces, exactly as it was shown: its file, the file's digest, and where it is. */
export interface LiteralSite {
  readonly file: string;
  readonly revision: Digest;
  /** UTF-16 offsets of the token in the file's text, as JavaScript counts them. */
  readonly start: number;
  readonly end: number;
  /** The token as written, quotes included: `"https://example.com"`. */
  readonly original: string;
}

export type TraceValue =
  | { readonly kind: 'literal'; readonly value: TraceLiteral; readonly site: LiteralSite | undefined }
  /** A list or object written as data: shown as one bounded line, edited in its file. */
  | { readonly kind: 'data'; readonly summary: string }
  /** `process.env.NAME` or `import.meta.env.NAME`; `value` is absent when it is not set or its name looks secret. */
  | { readonly kind: 'env'; readonly name: string; readonly set: boolean; readonly masked: boolean; readonly value: string | undefined }
  | { readonly kind: 'unresolved'; readonly reason: TraceReason };

export interface SettingTrace {
  /** The config file, project-relative. */
  readonly file: string;
  /** Where the setting is written, key through value; undefined when nothing written decides it. */
  readonly span: TraceSpan | undefined;
  /** The names followed from the setting to its value, in order; empty when the value is written in place. */
  readonly hops: readonly TraceHop[];
  readonly value: TraceValue;
}

export const TRACE_ERROR_CODES = ['needs-permission', 'not-found', 'changed', 'invalid', 'not-literal', 'unreadable', 'filesystem', 'undo-gone'] as const;
export type TraceErrorCode = (typeof TRACE_ERROR_CODES)[number];

export interface TraceError {
  readonly code: TraceErrorCode;
}

export type TraceResult<T> = Result<T, TraceError>;

export interface TraceRequest {
  readonly path: TracePath;
}

export interface LiteralEditRequest {
  readonly site: LiteralSite;
  readonly value: TraceLiteral;
}

export interface LiteralPlan {
  readonly changes: readonly ChangePreview[];
}

export interface LiteralChanged {
  /** Names the step for undo and redo; undefined when nothing was written. */
  readonly undo: string | undefined;
}

export interface TraceRevertRequest {
  readonly token: string;
  readonly direction: 'undo' | 'redo';
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

const KEY = /^[A-Za-z_$][\w$-]*$/;

/** One segment of a setting's path: a property name astro.config can write without quotes. */
export function tracePathSegment(input: unknown): string {
  const value = text(input);
  if (value.length === 0 || value.length > SETTING_TRACE_LIMITS.keyCharsMax) {
    throw new Error('A path segment is a short name');
  }
  if (!KEY.test(value)) {
    throw new Error('A path segment is a property name');
  }
  return value;
}

export function parseTracePath(input: unknown): TracePath {
  if (!Array.isArray(input)) {
    throw new Error('A setting path is a list of names');
  }
  if (input.length === 0 || input.length > SETTING_TRACE_LIMITS.pathSegmentsMax) {
    throw new Error('A setting path has one to a few names');
  }
  const path: readonly string[] = input.map(tracePathSegment);
  assert(path.length > 0, 'A parsed path names a setting');
  return path;
}

/** A project-relative file: no leading slash, no `..`, no backslash, never an environment file. */
export function traceFile(input: unknown): string {
  const value = text(input);
  if (value.length === 0 || value.length > SETTING_TRACE_LIMITS.filePathCharsMax) {
    throw new Error('A file is a short project path');
  }
  if (value.startsWith('/') || value.includes('\\') || value.includes('\0')) {
    throw new Error('A file is a path inside the project');
  }
  if (value.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    throw new Error('A file is a path inside the project');
  }
  return value;
}

/** A value a literal can be changed to: bounded text on one line, a finite number, or true or false. */
export function parseTraceLiteral(input: unknown): TraceLiteral {
  if (typeof input === 'boolean') {
    return input;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('A number is finite');
    }
    return input;
  }
  const value = text(input);
  if (value.length > SETTING_TRACE_LIMITS.valueCharsMax) {
    throw new Error('A value is too long');
  }
  if (/[\r\n\u2028\u2029]/.test(value)) {
    throw new Error('A value is one line');
  }
  return value;
}

export function parseLiteralSite(input: unknown): LiteralSite {
  const value = record(input);
  const start = count(value['start']);
  const end = count(value['end']);
  if (end <= start) {
    throw new Error('A literal spans at least one character');
  }
  const original = text(value['original']);
  if (original.length !== end - start) {
    throw new Error('A literal is as long as its span');
  }
  if (original.length > SETTING_TRACE_LIMITS.literalCharsMax) {
    throw new Error('A literal is bounded');
  }
  return { file: traceFile(value['file']), revision: digest(value['revision']), start, end, original };
}

// ---------------------------------------------------------------------------
// Request parsers
// ---------------------------------------------------------------------------

export function parseTraceRequest(input: unknown): TraceRequest {
  const value = record(input);
  return { path: parseTracePath(value['path']) };
}

export function parseLiteralEditRequest(input: unknown): LiteralEditRequest {
  const value = record(input);
  return { site: parseLiteralSite(value['site']), value: parseTraceLiteral(value['value']) };
}

export function parseTraceRevertRequest(input: unknown): TraceRevertRequest {
  const value = record(input);
  const token = text(value['token']);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(token)) {
    throw new Error('Unknown undo step');
  }
  const direction = value['direction'];
  if (direction !== 'undo' && direction !== 'redo') {
    throw new Error('An undo step runs back or forward');
  }
  return { token, direction };
}

/** Whether an environment variable's name says it holds a secret; its value is then never sent or shown. */
export function secretLooking(name: string): boolean {
  assert(name.length > 0, 'An environment variable has a name');
  return /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|AUTH|API_?KEY|ACCESS_?KEY|_KEY$|^KEY$|SIGNING|SALT|SESSION|COOKIE|DATABASE_URL|DSN|WEBHOOK/i.test(
    name,
  );
}
