// The formatting channels (docs/formatting.md): what each carries and answers, with no parser of a reply. ipcPayloads.ts
// and ipcResults.ts read only this file, so Studio, which vendors those and never formats, carries no more of the
// formatting contract than this; the reply parsers and the run bounds are in formatting.ts, which re-exports this.

import { object, pathText, text } from '../core/boundary';
import type { Result } from '../core/result';
import type { CodeStyle, FormatterId } from '../properties/formatting/formatterRegistry';
import type { FormattingSetting } from '../properties/formatting/formattingSetting';
import type { FormatterDetection, PrettierAstroState, ResolvedFormatter } from '../properties/formatting/formattingTypes';
import { parseExplorerPath } from './fileExplorer';

export const FORMAT_ERROR_CODES = [
  'no-project',
  'no-formatter',
  'not-installed',
  'unsupported',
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
  /** With Prettier: whether it can format `.astro` (prettierAstro.ts); absent for any other formatter. */
  readonly prettierAstro?: PrettierAstroState;
}

const project = { projectPath: pathText };

export const FORMATTING_PAYLOADS = {
  'format:text': object({ ...project, path: parseExplorerPath, text }),
  'format:info': object({ ...project }),
  'format:addAstroSupport': object({ ...project }),
} as const;

/** "Add Astro support to Prettier": done (with the file changed, if any), or the lines to add by hand to a config written as code. */
export type AstroSupportReply = Result<
  | { readonly kind: 'done'; readonly file: string | undefined }
  | { readonly kind: 'manual'; readonly file: string; readonly snippet: string; readonly language: 'javascript' | 'yaml' | 'toml' },
  { readonly code: 'not-prettier' | 'install-failed' | 'no-project'; readonly detail?: string }
>;

export interface FormattingResults {
  readonly 'format:text': FormatTextReply;
  readonly 'format:info': FormatInfo;
  readonly 'format:addAstroSupport': AstroSupportReply;
}
