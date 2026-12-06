// The options of a lint audit as friendly fields, for the shapes whose meaning the contract makes plain; any other rule's
// options are edited as code (JSON), checked before they are applied. Recognised:
//
// - a Lighthouse assertion's `minScore` (0 to 1), shown as a percentage, and its `maxNumericValue`, shown as a number;
// - a rule whose first option is a number (Stylelint's `max-nesting-depth: 3`): a number;
// - a rule whose first option is a list of words (Stylelint's `unit-allowed-list: ["rem", "%"]`): the words, comma-separated.
//
// Every other option the rule has is kept exactly as it is. Pure, so the fields' round trip is tested on its own.
// A record built from options that were data is data; `data` re-reads it so the type says so without an assertion.
import { data, type Data } from '../../../../shared/core/boundary';
import { toArray, toRecord } from '../../../../shared/core/record';
import type { LintAudit } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { namesOf } from './lintCustomRule';

export type OptionField =
  | { readonly kind: 'min-score'; readonly percent: number }
  | { readonly kind: 'max-value'; readonly value: number }
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'words'; readonly words: readonly string[] };

/** The friendly field for an audit's options, or undefined when they are edited as code. */
export function optionField(audit: Pick<LintAudit, 'tool' | 'options'>): OptionField | undefined {
  const first = audit.options[0];
  if (audit.tool === 'lighthouse') {
    const options = toRecord(first);
    const minScore = options?.['minScore'];
    if (typeof minScore === 'number') {
      return { kind: 'min-score', percent: Math.round(minScore * 100) };
    }
    const maxValue = options?.['maxNumericValue'];
    return typeof maxValue === 'number' ? { kind: 'max-value', value: maxValue } : undefined;
  }
  if (typeof first === 'number') {
    return { kind: 'number', value: first };
  }
  const list = toArray(first);
  if (list !== undefined && list.length > 0 && list.every((item) => typeof item === 'string')) {
    return { kind: 'words', words: list.filter((item): item is string => typeof item === 'string') };
  }
  return undefined;
}

/** The field's value as the text its input shows. */
export function fieldText(field: OptionField): string {
  switch (field.kind) {
    case 'min-score':
      return String(field.percent);
    case 'max-value':
    case 'number':
      return String(field.value);
    case 'words':
      return field.words.join(', ');
    default: {
      const exhaustive: never = field;
      return exhaustive;
    }
  }
}

/** The audit's options with the field set to `text`; undefined when the text is not a value the field takes. */
export function optionsWithField(audit: Pick<LintAudit, 'options'>, field: OptionField, text: string): readonly Data[] | undefined {
  const rest = audit.options.slice(1);
  const trimmed = text.trim();
  switch (field.kind) {
    case 'min-score': {
      const percent = Number(trimmed);
      if (trimmed.length === 0 || !Number.isFinite(percent) || percent < 0 || percent > 100) {
        return undefined;
      }
      return [{ ...(toRecord(audit.options[0]) ?? {}), minScore: Math.round(percent) / 100 }, ...rest].map(data);
    }
    case 'max-value': {
      const value = Number(trimmed);
      if (trimmed.length === 0 || !Number.isFinite(value) || value < 0) {
        return undefined;
      }
      return [{ ...(toRecord(audit.options[0]) ?? {}), maxNumericValue: value }, ...rest].map(data);
    }
    case 'number': {
      const value = Number(trimmed);
      return trimmed.length === 0 || !Number.isSafeInteger(value) || value < 0 ? undefined : [value, ...rest];
    }
    case 'words': {
      const words = namesOf(trimmed);
      return words.length === 0 ? undefined : [[...words], ...rest];
    }
    default: {
      const exhaustive: never = field;
      return exhaustive;
    }
  }
}

/** The options as the code editor shows them: a JSON list, two-space indented. */
export function optionsText(options: readonly Data[]): string {
  return JSON.stringify(options, undefined, 2);
}
