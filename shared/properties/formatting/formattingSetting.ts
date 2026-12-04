// `.stacki/formatting.json` (metadata kind `formatting`): the project's formatter choice (docs/formatting.md).
// `{ "version": 1, "formatter"?: … }`. Absent means "From this project"; reading never writes, and the first change in
// Settings creates the file. Format on save is the person's app preference (Settings > Editor), not the project's.
// Unknown keys and every other shape are refused, so a hand edit Stacki cannot read is never overwritten by a guess.

import { assert } from '../../core/assert';
import { PLATFORM_LIMITS } from '../../core/limits';
import { err, ok, type Result } from '../../core/result';
import { toRecord } from '../../core/record';
import { FORMATTER_IDS, type FormatterId } from './formatterRegistry';

export const FORMATTING_FILE = '.stacki/formatting.json';

/** `project`: whatever the project itself uses (detection); `none`: never format. */
export type FormatterChoice = 'project' | 'none' | FormatterId;
export const FORMATTER_CHOICES: readonly FormatterChoice[] = ['project', ...FORMATTER_IDS, 'none'];

export interface FormattingSetting {
  readonly formatter: FormatterChoice;
}

export const FORMATTING_SETTING_DEFAULT: FormattingSetting = { formatter: 'project' };

const SOURCE_CHARS_MAX = PLATFORM_LIMITS.stringUnitsMax;
const KEYS = ['version', 'formatter'] as const;

export function parseFormatterChoice(input: unknown): FormatterChoice {
  const choice = FORMATTER_CHOICES.find((candidate) => candidate === input);
  if (choice === undefined) {
    throw new Error(`Formatting: the formatter is one of ${FORMATTER_CHOICES.join(', ')}`);
  }
  return choice;
}

/** The file's text, or undefined for no file, as the setting; refused shapes are an error value. */
export function parseFormattingSource(source: string | undefined): Result<FormattingSetting> {
  if (source === undefined) {
    return ok(FORMATTING_SETTING_DEFAULT);
  }
  if (source.length > SOURCE_CHARS_MAX) {
    return err({ code: 'too-large', message: `${FORMATTING_FILE} is larger than ${SOURCE_CHARS_MAX} characters` });
  }
  let input: unknown;
  try {
    input = JSON.parse(source) as unknown;
  } catch {
    return err({ code: 'invalid-json', message: `${FORMATTING_FILE} is not JSON` });
  }
  const value = toRecord(input);
  if (value === undefined) {
    return err({ code: 'invalid-shape', message: `${FORMATTING_FILE} is not an object` });
  }
  const unknown = Object.keys(value).find((key) => !KEYS.some((known) => known === key));
  if (unknown !== undefined) {
    return err({ code: 'unknown-key', message: `${FORMATTING_FILE} has an unknown key: ${unknown.slice(0, 64)}` });
  }
  if (value['version'] !== 1) {
    return err({ code: 'unsupported-version', message: `${FORMATTING_FILE}: version must be 1` });
  }
  const formatter = value['formatter'] === undefined ? FORMATTING_SETTING_DEFAULT.formatter : FORMATTER_CHOICES.find((choice) => choice === value['formatter']);
  if (formatter === undefined) {
    return err({ code: 'invalid-formatter', message: `${FORMATTING_FILE}: unknown formatter` });
  }
  return ok({ formatter });
}

/** The file's text for a setting: only what differs from the default is written. */
export function serializeFormattingSetting(setting: FormattingSetting): string {
  const source = `${JSON.stringify(
    { version: 1, ...(setting.formatter === FORMATTING_SETTING_DEFAULT.formatter ? {} : { formatter: setting.formatter }) },
    undefined,
    2,
  )}\n`;
  const reread = parseFormattingSource(source);
  assert(reread.ok, 'serializeFormattingSetting: the written file reads back');
  assert(reread.value.formatter === setting.formatter, 'serializeFormattingSetting: the formatter round-trips');
  return source;
}
