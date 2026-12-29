// The subset of ACP forms used by agent questions: named text fields, single-choice fields, and the
// multi-choice (JSON array) fields OpenCode sends for its question tool.
import type { Brand } from '../../core/brand';
import { boolean, list, object, optional, record, text } from '../../core/boundary';
import { err, ok, type Result } from '../../core/result';
import { AI_LIMITS } from './aiLimits';

const FIELDS_MAX = 32;
const CHOICES_MAX = 64;

export type ElicitationId = Brand<string, 'ElicitationId'>;

export function toElicitationId(value: string): ElicitationId {
  if (!/^e[0-9a-f]{24}$/.test(value)) {
    throw new Error('ElicitationId: expected e<24 hex>');
  }
  return value as ElicitationId;
}

interface ElicitationChoice {
  readonly value: string;
  readonly label: string;
  readonly description?: string;
}

interface ElicitationField {
  readonly id: string;
  readonly label: string;
  readonly description?: string;
  readonly required: boolean;
  readonly choices?: readonly ElicitationChoice[];
  // True for a multi-choice field whose answer is an array of choice values (OpenCode); absent means
  // single-valued, which is also how forms stored before multi-choice existed are read back.
  readonly multiple?: boolean;
}

export interface ElicitationForm {
  readonly message: string;
  readonly fields: readonly ElicitationField[];
}

interface ElicitationRequest {
  readonly sessionId: string;
  readonly form: ElicitationForm;
}

export type ElicitationAnswer =
  { readonly kind: 'submit'; readonly values: Readonly<Record<string, string | readonly string[]>> } | { readonly kind: 'cancel' };

function named(input: unknown, max: number = AI_LIMITS.labelCharsMax): string {
  const value = text(input);
  if (value.trim() === '' || value.length > max) {
    throw new Error('Elicitation: expected non-empty bounded text');
  }
  return value;
}

function fieldId(input: unknown): string {
  return named(input, AI_LIMITS.idCharsMax);
}

function bounded<T>(values: readonly T[], max: number): readonly T[] {
  if (values.length > max) {
    throw new Error('Elicitation: too many entries');
  }
  return values;
}

function choiceList(choices: readonly ElicitationChoice[]): readonly ElicitationChoice[] {
  if (choices.length === 0 || new Set(choices.map((choice) => choice.value)).size !== choices.length) {
    throw new Error('Elicitation: expected unique choices');
  }
  return bounded(choices, CHOICES_MAX);
}

const parseChoice = object({ value: named, label: named, description: optional(named) });
const parseField = object({
  id: fieldId,
  label: named,
  description: optional(named),
  required: boolean,
  choices: optional((input) => choiceList(list(parseChoice)(input))),
  multiple: optional(boolean),
});

export function parseElicitationForm(input: unknown): ElicitationForm {
  const parsed = object({ message: named, fields: list(parseField) })(input);
  if (parsed.fields.length === 0 || new Set(parsed.fields.map((field) => field.id)).size !== parsed.fields.length) {
    throw new Error('Elicitation: expected unique fields');
  }
  if (parsed.fields.some((field) => field.multiple === true && field.choices === undefined)) {
    throw new Error('Elicitation: a multi-choice field needs choices');
  }
  return { message: parsed.message, fields: bounded(parsed.fields, FIELDS_MAX) };
}

function choiceFromAcp(input: unknown): ElicitationChoice {
  const item = record(input);
  const value = named(item['const']);
  return parseChoice({ value, label: item['title'] ?? value, description: item['description'] });
}

/** The choices an ACP choice list carries: titled consts, or plain enum strings. */
function choicesFromList(listed: unknown): readonly ElicitationChoice[] {
  return list(choiceFromAcp)(listed);
}

// OpenCode sends a free-text companion as its own `<key>_custom` field and never marks a field that has
// one as required, so the companion needs no special handling here: the agent merges it into the answer.
function fieldFromAcp(id: string, value: unknown, required: ReadonlySet<string>): ElicitationField {
  const field = record(value);
  if (field['type'] !== 'string' && field['type'] !== 'array') {
    throw new Error('Elicitation: unsupported field type');
  }
  const metadata = optional(record)(field['_meta']);
  const codexMetadata = optional(record)(metadata?.['codex']);
  if (codexMetadata?.['isSecret'] === true) {
    throw new Error('Elicitation: secret answers are unsupported');
  }
  const label = field['title'] ?? id;
  const description = field['description'];
  if (field['type'] === 'array') {
    // A multi-choice field (OpenCode's question tool): choices ride on the items schema.
    const items = record(field['items']);
    const listed = items['anyOf'] ?? items['oneOf'];
    const choices = listed !== undefined ? choicesFromList(listed) : optional(list((input) => ({ value: named(input), label: named(input) })))(items['enum']);
    if (choices === undefined) {
      throw new Error('Elicitation: unsupported field type');
    }
    return parseField({ id, label, description, required: required.has(id), choices, multiple: true });
  }
  const choices =
    field['oneOf'] !== undefined ? choicesFromList(field['oneOf']) : optional(list((input) => ({ value: named(input), label: named(input) })))(field['enum']);
  return parseField({ id, label, description, required: required.has(id), choices });
}

export function parseElicitationRequest(input: unknown): Result<ElicitationRequest, string> {
  try {
    const value = record(input);
    const schema = record(value['requestedSchema']);
    if (value['mode'] !== 'form' || schema['type'] !== 'object') {
      return err('Elicitation: expected a form with an object schema');
    }
    const fields = Object.entries(record(schema['properties']));
    const required = new Set(optional(list(fieldId))(schema['required']));
    const form = parseElicitationForm({
      message: value['message'],
      fields: fields.map(([id, field]) => fieldFromAcp(id, field, required)),
    });
    if ([...required].some((id) => !form.fields.some((field) => field.id === id))) {
      return err('Elicitation: a required field is missing from the schema');
    }
    return ok({ sessionId: fieldId(value['sessionId']), form });
  } catch (error: unknown) {
    return err(error instanceof Error ? error.message : String(error));
  }
}

/** One submitted value: a single string, or the selected strings of a multi-choice field. */
function answerValue(input: unknown): string | readonly string[] {
  if (Array.isArray(input)) {
    return bounded(list((item) => named(item))(input), CHOICES_MAX);
  }
  return named(input);
}

export function parseElicitationAnswer(input: unknown): ElicitationAnswer {
  const value = record(input);
  if (value['kind'] === 'cancel') {
    return { kind: 'cancel' };
  }
  if (value['kind'] !== 'submit') {
    throw new Error('Elicitation: unknown answer kind');
  }
  const entries = bounded(Object.entries(record(value['values'])), FIELDS_MAX);
  return { kind: 'submit', values: Object.fromEntries(entries.map(([id, answer]) => [fieldId(id), answerValue(answer)])) };
}

export function matchesElicitationForm(form: ElicitationForm, values: Readonly<Record<string, string | readonly string[]>>): boolean {
  const answers = new Map(Object.entries(values));
  return (
    [...answers.keys()].every((id) => form.fields.some((field) => field.id === id)) &&
    form.fields.every((field) => {
      const value = answers.get(field.id);
      if (field.multiple === true) {
        return matchesMultiple(field, value);
      }
      if (value === undefined) {
        return !field.required;
      }
      if (typeof value !== 'string') {
        return false;
      }
      if (value.trim() === '') {
        return false;
      }
      return field.choices === undefined || field.choices.some((choice) => choice.value === value);
    })
  );
}

/** A multi-choice answer: an array of distinct offered values; an empty array counts as no answer. */
function matchesMultiple(field: ElicitationField, value: string | readonly string[] | undefined): boolean {
  if (value === undefined) {
    return !field.required;
  }
  if (!Array.isArray(value)) {
    return false;
  }
  const selectedValues: readonly string[] = value;
  if (selectedValues.length === 0) {
    return !field.required;
  }
  if (field.choices === undefined) {
    return false;
  }
  if (new Set(selectedValues).size !== selectedValues.length) {
    return false;
  }
  const choices = field.choices;
  return selectedValues.every((selected) => selected.trim() !== '' && choices.some((choice) => choice.value === selected));
}
