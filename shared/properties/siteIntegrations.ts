// Settings > Site's Add-ons rows: astro.config's `integrations` array read statically (parsed, never run) into one
// entry per add-on with its options. An option written as plain data (text, a number, a switch, a list of text) can
// be changed: the edit replaces only that literal, after a review, as one undo step. Anything else (a name, a
// `settings.extraUrls`, a function) is code: shown highlighted and read-only, with its value when the shared setting
// trace (electron/project/settingTrace/) can follow it to plain data, and the way to its lines in the code window. An entry can be taken out of the array; its package is
// kept unless the person asks to remove it too. Installing an add-on stays in Packages.
import { assert } from '../core/assert';
import { boolean, count, digest, list, optional, record, text } from '../core/boundary';
import type { Digest } from '../core/brand';
import { packageName } from './packages/packageNames';

export const SITE_INTEGRATIONS_LIMITS = {
  /** Add-ons listed; a longer array is described by its first ones. */
  entriesMax: 40,
  /** Options listed per add-on (nested ones included). */
  optionsMax: 40,
  /** A nested options object is shown one level deep; deeper is code. */
  depthMax: 2,
  /** Code shown for an option, clipped with an ellipsis. */
  codeCharsMax: 400,
  /** A text option's value, and each item of a list. */
  valueCharsMax: 2_000,
  listItemsMax: 100,
  keyCharsMax: 120,
  /** One side of the config in a review. */
  textCharsMax: 1_000_000,
} as const satisfies Record<string, number>;

/** A value Stacki can write back as the literal it replaces. */
export type OptionValue = string | number | boolean | readonly string[];

export type IntegrationOption =
  | {
      readonly kind: 'value';
      readonly key: string;
      /** Keys from the options object down to this one. */
      readonly path: readonly string[];
      /** 1-based lines in the config, key through value. */
      readonly line: number;
      readonly lineLast: number;
      readonly value: OptionValue;
    }
  | {
      readonly kind: 'code';
      readonly key: string;
      readonly path: readonly string[];
      readonly line: number;
      readonly lineLast: number;
      /** The expression as written (clipped). */
      readonly code: string;
      /** Its value as JSON (clipped), when the setting trace follows it to data without running code; else undefined. */
      readonly resolved: string | undefined;
    }
  | {
      readonly kind: 'group';
      readonly key: string;
      readonly path: readonly string[];
      readonly line: number;
      readonly lineLast: number;
      readonly options: readonly IntegrationOption[];
    };

export interface IntegrationEntry {
  /** Position in the `integrations` array; only a direct entry is changed. */
  readonly index: number;
  /** The package the call is imported from, when it is a valid package name. */
  readonly packageName: string | undefined;
  /** The call's name in the file (`sitemap`). */
  readonly name: string;
  /** A plain item of the array that Astro sees; false behind a condition or in an array built by code. */
  readonly direct: boolean;
  /** 1-based lines of the item in the array. */
  readonly line: number;
  readonly lineLast: number;
  readonly options: readonly IntegrationOption[];
  /** The call's first argument when it is not an options object written out (`sitemap(settings)`). */
  readonly optionsCode: { readonly code: string; readonly line: number; readonly lineLast: number } | undefined;
}

export interface IntegrationsView {
  readonly revision: Digest;
  /** Project-relative; undefined when the project has no astro.config. */
  readonly file: string | undefined;
  readonly entries: readonly IntegrationEntry[];
  /** Entries past `entriesMax`, not listed. */
  readonly more: number;
}

export type IntegrationEdit =
  | { readonly kind: 'set'; readonly index: number; readonly path: readonly string[]; readonly value: OptionValue }
  | { readonly kind: 'remove'; readonly index: number };

export interface IntegrationPlan {
  readonly edit: IntegrationEdit;
  readonly revision: Digest;
  readonly files: readonly { readonly file: string; readonly before: string; readonly after: string }[];
  /** For a removal: the package the entry came from, which the person may also remove (kept by default). */
  readonly removable: string | undefined;
}

export interface IntegrationApplyRequest {
  readonly edit: IntegrationEdit;
  readonly revision: Digest;
  readonly removePackage: boolean;
}

export interface IntegrationApplied {
  readonly undo: string;
  readonly packageRemoved: boolean;
}

// ---------------------------------------------------------------------------
// Parsers
// ---------------------------------------------------------------------------

function key(input: unknown): string {
  const value = text(input);
  if (value.length === 0 || value.length > SITE_INTEGRATIONS_LIMITS.keyCharsMax) {
    throw new Error('Integration option: a key is short text');
  }
  return value;
}

function optionPath(input: unknown): readonly string[] {
  const path = list(key)(input);
  if (path.length === 0 || path.length > SITE_INTEGRATIONS_LIMITS.depthMax) {
    throw new Error('Integration option: a path is one or two keys');
  }
  return path;
}

function index(input: unknown): number {
  const value = count(input);
  if (value >= SITE_INTEGRATIONS_LIMITS.entriesMax) {
    throw new Error('Integration: an index within the listed entries');
  }
  return value;
}

function line(input: unknown): number {
  const value = count(input);
  if (value < 1) {
    throw new Error('Integration: a line is 1-based');
  }
  return value;
}

/** A first and last line, 1-based and inclusive. */
function lines(value: Readonly<Record<string, unknown>>): { readonly line: number; readonly lineLast: number } {
  const first = line(value['line']);
  const last = line(value['lineLast']);
  if (last < first) {
    throw new Error('Integration: lines end on or after the first');
  }
  return { line: first, lineLast: last };
}

function boundedText(input: unknown, max: number): string {
  const value = text(input);
  if (value.length > max) {
    throw new Error('Integration: text exceeds its limit');
  }
  return value;
}

export function parseOptionValue(input: unknown): OptionValue {
  if (typeof input === 'boolean') {
    return input;
  }
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      throw new Error('Integration option: a number is finite');
    }
    return input;
  }
  if (Array.isArray(input)) {
    const items = list((item) => boundedText(item, SITE_INTEGRATIONS_LIMITS.valueCharsMax))(input);
    if (items.length > SITE_INTEGRATIONS_LIMITS.listItemsMax) {
      throw new Error('Integration option: a list is bounded');
    }
    return items;
  }
  return boundedText(input, SITE_INTEGRATIONS_LIMITS.valueCharsMax);
}

function parseOption(input: unknown, depth: number): IntegrationOption {
  assert(depth <= SITE_INTEGRATIONS_LIMITS.depthMax, 'Integration option: nesting is bounded');
  const value = record(input);
  const base = { key: key(value['key']), path: optionPath(value['path']), ...lines(value) };
  switch (value['kind']) {
    case 'value':
      return { kind: 'value', ...base, value: parseOptionValue(value['value']) };
    case 'code':
      return {
        kind: 'code',
        ...base,
        code: boundedText(value['code'], SITE_INTEGRATIONS_LIMITS.codeCharsMax),
        resolved: optional((each) => boundedText(each, SITE_INTEGRATIONS_LIMITS.codeCharsMax))(value['resolved']),
      };
    case 'group': {
      if (depth + 1 >= SITE_INTEGRATIONS_LIMITS.depthMax) {
        throw new Error('Integration option: a group is one level deep');
      }
      return { kind: 'group', ...base, options: parseOptions(value['options'], depth + 1) };
    }
    default:
      throw new Error('Integration option: value, code or group');
  }
}

function parseOptions(input: unknown, depth: number): readonly IntegrationOption[] {
  const options = list((each) => parseOption(each, depth))(input);
  if (options.length > SITE_INTEGRATIONS_LIMITS.optionsMax) {
    throw new Error('Integration: options are bounded');
  }
  return options;
}

function parseEntry(input: unknown): IntegrationEntry {
  const value = record(input);
  const optionsCode = value['optionsCode'];
  return {
    index: index(value['index']),
    packageName: optional(packageName)(value['packageName']),
    name: key(value['name']),
    direct: boolean(value['direct']),
    ...lines(value),
    options: parseOptions(value['options'], 0),
    optionsCode:
      optionsCode === undefined
        ? undefined
        : { code: boundedText(record(optionsCode)['code'], SITE_INTEGRATIONS_LIMITS.codeCharsMax), ...lines(record(optionsCode)) },
  };
}

export function parseIntegrationsView(input: unknown): IntegrationsView {
  const value = record(input);
  const entries = list(parseEntry)(value['entries']);
  if (entries.length > SITE_INTEGRATIONS_LIMITS.entriesMax) {
    throw new Error('Integrations: entries are bounded');
  }
  return { revision: digest(value['revision']), file: optional(text)(value['file']), entries, more: count(value['more']) };
}

export function parseIntegrationEdit(input: unknown): IntegrationEdit {
  const value = record(input);
  switch (value['kind']) {
    case 'set':
      return { kind: 'set', index: index(value['index']), path: optionPath(value['path']), value: parseOptionValue(value['value']) };
    case 'remove':
      return { kind: 'remove', index: index(value['index']) };
    default:
      throw new Error('Integration edit: set or remove');
  }
}

export function parseIntegrationApplyRequest(input: unknown): IntegrationApplyRequest {
  const value = record(input);
  const edit = parseIntegrationEdit(value['edit']);
  const removePackage = boolean(value['removePackage']);
  if (removePackage && edit.kind !== 'remove') {
    throw new Error('Integration edit: only a removal removes a package');
  }
  return { edit, revision: digest(value['revision']), removePackage };
}

export function parseIntegrationPlan(input: unknown): IntegrationPlan {
  const value = record(input);
  const edit = parseIntegrationEdit(value['edit']);
  const files = list((each) => {
    const file = record(each);
    const name = text(file['file']);
    if (name.length === 0 || name.startsWith('/') || name.includes('\\') || name.split('/').includes('..')) {
      throw new Error('Integration plan: a file is project-relative');
    }
    const before = boundedText(file['before'], SITE_INTEGRATIONS_LIMITS.textCharsMax);
    const after = boundedText(file['after'], SITE_INTEGRATIONS_LIMITS.textCharsMax);
    if (before === after) {
      throw new Error('Integration plan: a listed file changes');
    }
    return { file: name, before, after };
  })(value['files']);
  if (files.length !== 1) {
    throw new Error('Integration plan: astro.config changes');
  }
  const removable = optional(packageName)(value['removable']);
  if (removable !== undefined && edit.kind !== 'remove') {
    throw new Error('Integration plan: only a removal frees a package');
  }
  return { edit, revision: digest(value['revision']), files, removable };
}

export function parseIntegrationApplied(input: unknown): IntegrationApplied {
  const value = record(input);
  const undo = text(value['undo']);
  if (!/^[A-Za-z0-9-]{1,64}$/.test(undo)) {
    throw new Error('Integration applied: an undo token');
  }
  return { undo, packageRemoved: boolean(value['packageRemoved']) };
}
