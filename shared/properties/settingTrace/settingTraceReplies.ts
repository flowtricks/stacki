// Parsers for what the host sends about a setting's source: every reply is checked here before a screen uses it,
// with the same bounds the host keeps, so a broken or hostile reply fails loudly at the door. A masked environment
// value that arrives anyway is refused: the host never sends one.
import { boolean, count, list, optional, record, text } from '../../core/boundary';
import { parseChangePreview } from '../siteSettings/changePreview';
import {
  parseLiteralSite,
  parseTraceLiteral,
  traceFile,
  TRACE_ERROR_CODES,
  TRACE_HOP_KINDS,
  TRACE_REASONS,
  type LiteralChanged,
  type LiteralPlan,
  type SettingTrace,
  type TraceHop,
  type TraceResult,
  type TraceSpan,
  type TraceValue,
} from './settingTraceContract';
import { secretLooking } from './secretNames';
import { SETTING_TRACE_LIMITS } from './settingTraceLimits';

function oneOf<const T extends readonly string[]>(values: T, input: unknown): T[number] {
  const found = values.find((value) => value === input);
  if (found === undefined) {
    throw new Error('Unexpected value');
  }
  return found;
}

function bounded(input: unknown, max: number): string {
  const value = text(input);
  if (value.length > max) {
    throw new Error('A value is too long');
  }
  return value;
}

function parseSpan(input: unknown): TraceSpan {
  const value = record(input);
  const line = count(value['line']);
  const lineLast = count(value['lineLast']);
  if (line < 1) {
    throw new Error('A line is 1-based');
  }
  if (lineLast < line) {
    throw new Error('A span ends on or after its first line');
  }
  return { file: traceFile(value['file']), line, lineLast };
}

function parseHop(input: unknown): TraceHop {
  const value = record(input);
  const label = bounded(value['label'], SETTING_TRACE_LIMITS.labelCharsMax);
  if (label.length === 0) {
    throw new Error('A hop has a label');
  }
  return { kind: oneOf(TRACE_HOP_KINDS, value['kind']), label, span: parseSpan(value['span']) };
}

function parseValue(input: unknown): TraceValue {
  const value = record(input);
  const kind = oneOf(['literal', 'data', 'env', 'unresolved'] as const, value['kind']);
  switch (kind) {
    case 'literal':
      return { kind, value: parseTraceLiteral(value['value']), site: optional(parseLiteralSite)(value['site']) };
    case 'data':
      return { kind, summary: bounded(value['summary'], SETTING_TRACE_LIMITS.summaryCharsMax) };
    case 'env': {
      const name = bounded(value['name'], SETTING_TRACE_LIMITS.labelCharsMax);
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        throw new Error('An environment variable has a plain name');
      }
      const masked = boolean(value['masked']);
      const shown = optional((item) => bounded(item, SETTING_TRACE_LIMITS.valueCharsMax))(value['value']);
      if (shown !== undefined && (masked || secretLooking(name))) {
        throw new Error('A secret value is never sent');
      }
      return { kind, name, set: boolean(value['set']), masked, value: shown };
    }
    case 'unresolved':
      return { kind, reason: oneOf(TRACE_REASONS, value['reason']) };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function parseSettingTrace(input: unknown): SettingTrace {
  const value = record(input);
  const hops = list(parseHop)(value['hops']);
  if (hops.length > SETTING_TRACE_LIMITS.hopsMax + 1) {
    throw new Error('A trace follows a bounded number of names');
  }
  return { file: traceFile(value['file']), span: optional(parseSpan)(value['span']), hops, value: parseValue(value['value']) };
}

export function parseLiteralPlan(input: unknown): LiteralPlan {
  const value = record(input);
  const changes = list((item) => parseChangePreview(item, traceFile))(value['changes']);
  if (changes.length > 1) {
    throw new Error('A literal edit changes one file');
  }
  return { changes };
}

export function parseLiteralChanged(input: unknown): LiteralChanged {
  const value = record(input);
  return { undo: optional((item) => bounded(item, 64))(value['undo']) };
}

export function parseTraceResult<T>(input: unknown, parse: (value: unknown) => T): TraceResult<T> {
  const value = record(input);
  if (boolean(value['ok'])) {
    return { ok: true, value: parse(value['value']) };
  }
  return { ok: false, error: { code: oneOf(TRACE_ERROR_CODES, record(value['error'])['code']) } };
}
