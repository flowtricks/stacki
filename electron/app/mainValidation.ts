// Disk and dev-server data are untrusted, even when a previous app run wrote
// them. Keep bounds and parsing separate from handlers so failures are testable.
import { boolean, count, data, dictionary, list, nullable, object, optional, pathText, record, text } from '../../shared/core/boundary';
import type { Data } from '../../shared/core/boundary';
import type { LocalePreference } from '../../shared/core/i18n/locales';
import { parseAutoCompactPercent } from '../../shared/properties/ai/autoCompact';
import { parseLocalePreferenceValue } from '../../shared/ipc/localeChannel';
import type { ContentCollection } from '../content/contentEntries';
import type { DynamicEntry } from '../lib/mainTypes';

// The generic parsers live in lib, where every area may reach them.
export { parseData, parseRecord, parseString, parseOptionalString } from '../lib/mainHelpers';
export interface AppSettings {
  readonly sound: boolean;
  readonly usageCountsEnabled: boolean;
  readonly usageNoticeVersion: number;
  readonly usageLastAttemptDay?: string;
  /** Apps read the person's id only, never their Git name, email or GitHub account (docs/apps.md, "The person"). */
  readonly appsPersonHidden: boolean;
  /** Ask before AI agents may work in a project opened for the first time; off: opening the panel allows it. */
  readonly aiAskBeforeTrust: boolean;
  /** Snapshot the project before and after each AI turn so the panel can show and undo its changes; on unless turned off. */
  readonly aiTrackChanges: boolean;
  /** Ask the person to Keep each AI change; off (the default): edits apply at once and show "Applied", with Undo. */
  readonly aiReviewChanges: boolean;
  /** The share of the context window at which Claude compacts by itself (30 to 95); absent: the agent's own default. */
  readonly aiAutoCompactPercent?: number;
  /** Draw CSS values in code editors as chips (variables, easings, shadows, gradients, clip-paths); on unless turned off. */
  readonly codeChips: boolean;
  /** Always show the preview's server status dot beside the address; off (the default): it shows only while the server needs a look. */
  readonly showServerStatus: boolean;
  /** Format a file with the project's own Prettier when it is saved from a code editor; on unless turned off. */
  readonly formatOnSave: boolean;
  /** The interface language the renderer last chose (docs/i18n-playbook.md, "Main process"); "system" follows the operating system. */
  readonly localePreference: LocalePreference;
  /** The last one-time HTTP cache cleanup that finished (electron/app/httpCacheCleanup.ts); 0: none. */
  readonly httpCacheCleanupVersion: number;
}

export function parseSettings(input: unknown): AppSettings {
  const value = object({
    sound: boolean,
    usageCountsEnabled: optional(boolean),
    usageNoticeVersion: optional(count),
    usageLastAttemptDay: optional(text),
    appsPersonHidden: optional(boolean),
    aiAskBeforeTrust: optional(boolean),
    // A damaged value of a convenience preference falls back to its default alone, rather than resetting every setting.
    // The privacy and trust fields above stay strict: a damaged file must never quietly turn their protection off.
    // A key this version does not know (an old `canvasScrollbar`) is never read at all.
    aiTrackChanges: defaultWhenInvalid(boolean),
    aiReviewChanges: defaultWhenInvalid(boolean),
    aiAutoCompactPercent: optional(parseAutoCompactPercent), // Strict: the in-app setter relies on it (main.ts withAutoCompactPercent).
    codeChips: defaultWhenInvalid(boolean),
    showServerStatus: defaultWhenInvalid(boolean),
    formatOnSave: defaultWhenInvalid(boolean),
    localePreference: defaultWhenInvalid(parseLocalePreferenceValue),
    // Housekeeping: a damaged value reads as never run, and the cleanup runs again.
    httpCacheCleanupVersion: defaultWhenInvalid(count),
  })(input);
  if (value.usageNoticeVersion !== undefined && value.usageNoticeVersion > 10) {
    throw new Error('Settings: invalid usage notice version');
  }
  if (value.usageLastAttemptDay !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(value.usageLastAttemptDay)) {
    throw new Error('Settings: invalid usage day');
  }
  return {
    sound: value.sound,
    usageCountsEnabled: value.usageCountsEnabled ?? true,
    usageNoticeVersion: value.usageNoticeVersion ?? 0,
    appsPersonHidden: value.appsPersonHidden ?? false,
    aiAskBeforeTrust: value.aiAskBeforeTrust ?? false,
    aiTrackChanges: value.aiTrackChanges ?? true,
    aiReviewChanges: value.aiReviewChanges ?? false,
    codeChips: value.codeChips ?? true,
    showServerStatus: value.showServerStatus ?? false,
    formatOnSave: value.formatOnSave ?? true,
    localePreference: value.localePreference ?? 'system',
    httpCacheCleanupVersion: value.httpCacheCleanupVersion ?? 0,
    ...(value.usageLastAttemptDay === undefined ? {} : { usageLastAttemptDay: value.usageLastAttemptDay }),
    ...(value.aiAutoCompactPercent === undefined ? {} : { aiAutoCompactPercent: value.aiAutoCompactPercent }),
  };
}
// An absent value, or one its parser refuses, reads as absent, so the caller's default applies to that field only.
function defaultWhenInvalid<T>(parse: (input: unknown) => T): (input: unknown) => T | undefined {
  return (input) => {
    if (input === undefined) {
      return undefined;
    }
    try {
      return parse(input);
    } catch {
      return undefined; // A refused value is expected data on disk, not a programmer error.
    }
  };
}

export const parseRecents = list(object({ path: pathText, name: text, openedAt: count }));

export interface Collection extends ContentCollection {
  readonly loader?: NonNullable<ContentCollection['loader']> & { readonly kind: string };
  readonly extensions?: readonly string[];
  readonly hasBody?: boolean;
  readonly idFromFile?: boolean;
  readonly crossFieldChecks?: boolean;
  readonly freeform?: boolean | undefined;
  readonly error?: string | undefined;
}

export interface ContentConfig {
  readonly collections: readonly Collection[];
  readonly missing?: true;
  readonly error?: string;
  readonly configPath?: string;
}

export function parseContentConfig(input: unknown): ContentConfig {
  const source = record(input);
  const collections = list(parseCollection)(source['collections']);
  const configPath = optional(text)(source['configPath']);
  const error = optional(text)(source['error']);
  return {
    collections,
    ...(source['missing'] === true ? { missing: true } : {}),
    ...(configPath === undefined ? {} : { configPath }),
    ...(error === undefined ? {} : { error }),
  };
}

function parseCollection(input: unknown): Collection {
  // Preserve extension metadata after bounding its JSON shape. Known fields
  // receive their own parsers because renderer panels rely on their types.
  const source = record(data(input));
  const metadata = object({
    name: text,
    editable: optional(boolean),
    freeform: optional(boolean),
    error: optional(text),
    extensions: optional(list(text)),
    hasBody: optional(boolean),
    idFromFile: optional(boolean),
    crossFieldChecks: optional(boolean),
    schema: data,
  })(source);
  const loader = source['loader'] === undefined ? undefined : parseLoader(source['loader']);
  return { ...source, ...metadata, ...(loader === undefined ? {} : { loader }) };
}

function parseLoader(input: unknown): NonNullable<Collection['loader']> {
  const source = record(data(input));
  const parsed = object({
    kind: text,
    base: optional(text),
    file: optional(text),
    pattern: optional((value) => (typeof value === 'string' ? text(value) : list(text)(value))),
    generateId: optional(boolean),
    parser: optional(boolean),
    name: optional(nullable(text)),
  })(source);
  return { ...source, ...parsed };
}

export function parseDynamicPaths(input: unknown): {
  readonly entries: readonly DynamicEntry[];
  readonly error: string | undefined;
} {
  const source = record(input);
  // The dev server's JSON writes `null` for no error; absence is `undefined` here.
  return {
    entries: list(parseDynamicEntry)(source['entries'] ?? []),
    error: optional(nullable(text))(source['error']) ?? undefined,
  };
}

function parseDynamicEntry(input: unknown): DynamicEntry {
  const source = record(input);
  // Older marker servers returned bare params. Preserve that supported wire shape.
  return {
    params: dictionary(data)(source['params'] ?? source),
    props: data(source['props']),
  };
}

export function parseSampleEntry(input: unknown): {
  readonly entry: Data;
  readonly error?: string;
} {
  const source = record(input);
  // The dev server's JSON writes `null` for no error; absence is `undefined` here.
  const error = optional(nullable(text))(source['error']) ?? undefined;
  return { entry: data(source['entry']), ...(error === undefined ? {} : { error }) };
}

export function parseSampleValue(input: unknown): {
  readonly value: Data;
  readonly error?: string;
} {
  const source = record(input);
  // The dev server's JSON writes `null` for no error; absence is `undefined` here.
  const error = optional(nullable(text))(source['error']) ?? undefined;
  return { value: data(source['value']), ...(error === undefined ? {} : { error }) };
}

export const parseValidationResult = object({
  issues: list(
    object({
      path: list((input): string | number => (typeof input === 'number' ? count(input) : text(input))),
      message: text,
      code: text,
    }),
  ),
  unchecked: optional(boolean),
  error: optional(text),
});
