// The formatting contract (docs/formatting.md): `format:text` formats one text as a project file at a path with the
// project's own formatter, `format:info` says which formatter that is and the project's code style. Both sides parse:
// main parses the request, the renderer parses the reply. A formatting failure is an expected value, never a throw, so
// a caller (a save) can always go on without it.

import { boolean, count, object, optional, pathText, record, text } from '../core/boundary';
import { err, ok, type Result } from '../core/result';
import type { CodeStyle } from '../properties/formatting/formatterRegistry';
import { FORMATTERS, parseFormatterId, type FormatterId } from '../properties/formatting/formatterRegistry';
import { OTHER_FORMATTERS, type FormatterDetection, type ResolvedFormatter } from '../properties/formatting/formatterDetection';
import { CODE_STYLE_LIMITS } from '../properties/formatting/codeStyle';
import { parseFormatterChoice, type FormattingSetting } from '../properties/formatting/formattingSetting';
import { parseExplorerPath, type ExplorerPath } from './fileExplorer';

export const FORMAT_LIMITS = {
  /** Text sent to a formatter; longer text is refused before a process starts. */
  inputCharsMax: 2 * 1024 * 1024,
  /** What a formatter may print on stdout before it is stopped. */
  outputBytesMax: 4 * 1024 * 1024,
  /** The tail of stderr kept for the message. */
  stderrCharsMax: 16 * 1024,
  /** The part of the formatter's message a toast shows. */
  detailCharsMax: 300,
  timeoutMs: 10_000,
  /** Runs at once per project; another is refused as `busy`. */
  concurrentRunsMax: 2,
  versionCharsMax: 64,
  extensionsMax: 64,
} as const satisfies Record<string, number>;

export const FORMAT_ERROR_CODES = [
  'no-project',
  'no-formatter',
  'not-installed',
  'unsupported',
  'too-large',
  'timeout',
  'output-too-large',
  'output-invalid',
  'failed',
  'busy',
  'node-missing',
  'unavailable',
] as const;
export type FormatErrorCode = (typeof FORMAT_ERROR_CODES)[number];

export interface FormatError {
  readonly code: FormatErrorCode;
  /** The formatter's own first line of complaint (a syntax error), for `failed`. Never a path outside the project. */
  readonly detail?: string;
}

export type FormatTextReply = Result<{ readonly text: string }, FormatError>;

/** What the editors and Settings know about a project's formatting. */
export interface FormatInfo {
  readonly setting: FormattingSetting;
  /** False when `.stacki/formatting.json` exists but is not a file Stacki reads (the defaults are in use). */
  readonly settingReadable: boolean;
  readonly detection: FormatterDetection;
  readonly resolved: ResolvedFormatter;
  readonly style: CodeStyle;
  /** Extensions the resolved formatter formats here (its plugins counted); empty when none runs. */
  readonly extensions: readonly string[];
  /** The formatters the project has installed, in registry order: what Settings can switch to without an install. */
  readonly installed: readonly FormatterId[];
}

const project = { projectPath: pathText };

function formatInput(input: unknown): string {
  const value = text(input);
  if (value.length > FORMAT_LIMITS.inputCharsMax) {
    throw new Error('Format: the text exceeds the bound');
  }
  return value;
}

export const FORMATTING_PAYLOADS = {
  'format:text': object({ ...project, path: parseExplorerPath, text: formatInput }),
  'format:info': object({ ...project }),
} as const;

export interface FormattingResults {
  readonly 'format:text': FormatTextReply;
  readonly 'format:info': FormatInfo;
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
    const formatted = text(record(value['value'])['text']);
    if (formatted.length > FORMAT_LIMITS.outputBytesMax) {
      throw new Error('Format: the reply exceeds the bound');
    }
    return ok({ text: formatted });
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
  };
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
