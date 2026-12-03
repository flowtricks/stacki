// The formatting contract (docs/formatting.md): `format:text` formats one text as a project file at a path with the
// project's own formatter, `format:info` says which formatter that is and the project's code style. Both sides parse:
// main parses the request, the renderer parses the reply. A formatting failure is an expected value, never a throw, so
// a caller (a save) can always go on without it.

import { boolean, count, optional, pathText, record, text } from '../core/boundary';
import { assert } from '../core/assert';
import { err, ok } from '../core/result';
import type { CodeStyle } from '../properties/formatting/formatterRegistry';
import { FORMATTERS, parseFormatterId, type FormatterId } from '../properties/formatting/formatterRegistry';
import { OTHER_FORMATTERS, type FormatterDetection, type PrettierAstroState, type ResolvedFormatter } from '../properties/formatting/formattingTypes';
import { CODE_STYLE_LIMITS } from '../properties/formatting/codeStyle';
import { parseFormatterChoice } from '../properties/formatting/formattingSetting';
import type { ExplorerPath } from './fileExplorer';
import { FORMAT_ERROR_CODES, type AstroSupportReply, type FormatErrorCode, type FormatInfo, type FormatTextReply } from './formattingChannels';

export * from './formattingChannels';

// No bound here refuses a person's file for its size (AGENTS.md rule 11: never cap user content). The text sent is
// whatever the editor holds; the bounds below guard against the formatter, an outside process, and grow with the
// text: a run may take longer and print more for a larger file (runBoundsFor).
export const FORMAT_LIMITS = {
  /** The tail of stderr kept for the message. */
  stderrCharsMax: 16 * 1024,
  /** The part of the formatter's message a toast shows. */
  detailCharsMax: 300,
  /** A hung formatter is stopped after this, plus `timeoutMsPerChunk` per `chunkChars` of text. */
  timeoutMs: 10_000,
  timeoutMsPerChunk: 1_000,
  chunkChars: 64 * 1024,
  /** A runaway formatter is stopped past this many bytes on stdout, or `outputBytesPerChar` per character sent. */
  outputBytesMin: 4 * 1024 * 1024,
  outputBytesPerChar: 8,
  /** Runs at once per project; another is refused as `busy`. */
  concurrentRunsMax: 2,
  versionCharsMax: 64,
  extensionsMax: 64,
} as const satisfies Record<string, number>;

/** How long a run for `charCount` characters of text may take and how much it may print: the guard on a hung or runaway process grows with the file. */
export function runBoundsFor(charCount: number): { readonly timeoutMs: number; readonly outputBytesMax: number } {
  assert(Number.isSafeInteger(charCount), 'runBoundsFor: a whole count');
  assert(charCount >= 0, 'runBoundsFor: a count is never negative');
  return {
    timeoutMs: FORMAT_LIMITS.timeoutMs + Math.ceil(charCount / FORMAT_LIMITS.chunkChars) * FORMAT_LIMITS.timeoutMsPerChunk,
    outputBytesMax: Math.max(FORMAT_LIMITS.outputBytesMin, charCount * FORMAT_LIMITS.outputBytesPerChar),
  };
}

const SNIPPET_CHARS_MAX = 2_000;

export function parseAstroSupportReply(input: unknown): AstroSupportReply {
  const value = record(input);
  if (!boolean(value['ok'])) {
    const error = record(value['error']);
    const code = error['code'];
    if (code !== 'not-prettier' && code !== 'install-failed' && code !== 'no-project') {
      throw new Error('Astro support: unknown error code');
    }
    const detail = optional(text)(error['detail']);
    return err({ code, ...(detail === undefined ? {} : { detail: formatDetail(detail) }) });
  }
  const done = record(value['value']);
  if (done['kind'] === 'done') {
    return ok({ kind: 'done', file: optional(pathText)(done['file']) });
  }
  if (done['kind'] !== 'manual') {
    throw new Error('Astro support: unknown reply');
  }
  const snippet = text(done['snippet']);
  if (snippet.length > SNIPPET_CHARS_MAX) {
    throw new Error('Astro support: the snippet exceeds the bound');
  }
  const language = done['language'];
  if (language !== 'javascript' && language !== 'yaml' && language !== 'toml') {
    throw new Error('Astro support: unknown language');
  }
  return ok({ kind: 'manual', file: pathText(done['file']), snippet, language });
}

export function formatErrorCode(input: unknown): FormatErrorCode {
  const code = FORMAT_ERROR_CODES.find((candidate) => candidate === input);
  if (code === undefined) {
    throw new Error('Format: unknown error code');
  }
  return code;
}

/** A detail as a toast may show it: one line, bounded. */
export function formatDetail(raw: string): string {
  const line =
    raw
      .split(/\r?\n/)
      .map((each) => each.trim())
      .find((each) => each.length > 0) ?? '';
  return line.length > FORMAT_LIMITS.detailCharsMax ? `${line.slice(0, FORMAT_LIMITS.detailCharsMax)}…` : line;
}

export function parseFormatTextReply(input: unknown): FormatTextReply {
  const value = record(input);
  if (boolean(value['ok'])) {
    return ok({ text: text(record(value['value'])['text']) });
  }
  const error = record(value['error']);
  const detail = optional(text)(error['detail']);
  if (detail !== undefined && detail.length > FORMAT_LIMITS.detailCharsMax + 1) {
    throw new Error('Format: the detail exceeds the bound');
  }
  return err({ code: formatErrorCode(error['code']), ...(detail === undefined ? {} : { detail }) });
}

export function parseFormatInfo(input: unknown): FormatInfo {
  const value = record(input);
  const settingValue = record(value['setting']);
  const extensions = parseExtensions(value['extensions']);
  return {
    setting: { formatter: parseFormatterChoice(settingValue['formatter']), formatOnSave: boolean(settingValue['formatOnSave']) },
    settingReadable: boolean(value['settingReadable']),
    detection: parseDetection(value['detection']),
    resolved: parseResolved(value['resolved']),
    style: parseStyle(value['style']),
    extensions,
    installed: parseInstalled(value['installed']),
    ...parsePrettierAstro(value['prettierAstro']),
  };
}

function parsePrettierAstro(input: unknown): { readonly prettierAstro?: PrettierAstroState } {
  if (input === undefined) {
    return {};
  }
  if (input !== 'ready' && input !== 'not-installed' && input !== 'not-configured') {
    throw new Error('Format info: unknown Astro support');
  }
  return { prettierAstro: input };
}

function parseInstalled(input: unknown): readonly FormatterId[] {
  if (!Array.isArray(input)) {
    throw new Error('Format info: installed is a list');
  }
  const ids = input.map(parseFormatterId);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Format info: a formatter is listed twice');
  }
  return ids;
}

function parseExtensions(input: unknown): readonly string[] {
  if (!Array.isArray(input)) {
    throw new Error('Format info: extensions is a list');
  }
  if (input.length > FORMAT_LIMITS.extensionsMax) {
    throw new Error('Format info: too many extensions');
  }
  return input.map((each) => {
    const extension = text(each);
    if (!/^\.[a-z0-9]{1,12}$/.test(extension)) {
      throw new Error('Format info: an extension is a dot and a short name');
    }
    return extension;
  });
}

function parseDetection(input: unknown): FormatterDetection {
  const value = record(input);
  switch (value['kind']) {
    case 'formatter': {
      const source = value['source'];
      if (source !== 'config' && source !== 'manifest') {
        throw new Error('Format info: unknown detection source');
      }
      return { kind: 'formatter', id: parseFormatterId(value['id']), source, file: pathText(value['file']) };
    }
    case 'other': {
      const name = OTHER_FORMATTERS.find((candidate) => candidate === value['name']);
      if (name === undefined) {
        throw new Error('Format info: unknown formatter');
      }
      return { kind: 'other', name, file: pathText(value['file']) };
    }
    case 'none':
      return { kind: 'none' };
    default:
      throw new Error('Format info: unknown detection');
  }
}

function parseResolved(input: unknown): ResolvedFormatter {
  const value = record(input);
  if (value['kind'] === 'formatter') {
    const id: FormatterId = parseFormatterId(value['id']);
    const packageName = text(value['packageName']);
    if (!FORMATTERS[id].runners.some((runner) => runner.packageName === packageName)) {
      throw new Error('Format info: the package does not run this formatter');
    }
    const version = text(value['version']);
    if (version.length > FORMAT_LIMITS.versionCharsMax) {
      throw new Error('Format info: the version exceeds the bound');
    }
    return { kind: 'formatter', id, packageName, version };
  }
  if (value['kind'] !== 'none') {
    throw new Error('Format info: unknown resolution');
  }
  const reason = value['reason'];
  if (reason !== 'setting' && reason !== 'other' && reason !== 'nothing' && reason !== 'not-installed') {
    throw new Error('Format info: unknown reason');
  }
  const id = optional(parseFormatterId)(value['id']);
  const other = OTHER_FORMATTERS.find((candidate) => candidate === value['other']);
  return { kind: 'none', reason, ...(id === undefined ? {} : { id }), ...(other === undefined ? {} : { other }) };
}

function parseStyle(input: unknown): CodeStyle {
  const value = record(input);
  const useTabs = optional(boolean)(value['useTabs']);
  const tabWidth = optional(count)(value['tabWidth']);
  const printWidth = optional(count)(value['printWidth']);
  if (tabWidth !== undefined && (tabWidth < CODE_STYLE_LIMITS.tabWidthMin || tabWidth > CODE_STYLE_LIMITS.tabWidthMax)) {
    throw new Error('Format info: the tab width is out of bounds');
  }
  if (printWidth !== undefined && (printWidth < CODE_STYLE_LIMITS.printWidthMin || printWidth > CODE_STYLE_LIMITS.printWidthMax)) {
    throw new Error('Format info: the line width is out of bounds');
  }
  return {
    ...(useTabs === undefined ? {} : { useTabs }),
    ...(tabWidth === undefined ? {} : { tabWidth }),
    ...(printWidth === undefined ? {} : { printWidth }),
  };
}

/** Whether `path`'s type is one the info says its formatter formats. */
export function infoFormats(info: FormatInfo, path: ExplorerPath | string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && info.extensions.includes(name.slice(dot).toLowerCase());
}
