// Parsers for what the host answers the Fonts screen (fontsContract.ts): every reply is checked, with its
// lists bounded, before the screen draws it.
import { assert } from '../../core/assert';
import { boolean, count, digest, optional, record, text } from '../../core/boundary';
import { FONT_LIMITS } from './fontLimits';
import {
  bounded,
  FONT_CHANGE_KINDS,
  FONT_ERROR_CODES,
  FONT_PROBLEM_CODES,
  FONT_PROVIDERS,
  FONT_REFUSALS,
  FONT_STYLES,
  FONT_USE_KINDS,
  FONTS_BLOCKS,
  FONTS_CONFIG,
  FONTS_SUPPORT,
  oneOf,
  OTHER_SETUP_KINDS,
  parseFontFormat,
  projectFile,
  type FontAxis,
  type FontChangeView,
  type FontFaceView,
  type FontFamilyView,
  type FontFileInspection,
  type FontInspection,
  type FontPlan,
  type FontProblem,
  type FontsChanged,
  type FontsResult,
  type FontsState,
  type FontUse,
  type HeadView,
  type OtherSetup,
} from './fontsContract';

const maybeText = optional(text);
const maybeCount = optional(count);
const values = (input: unknown): readonly string[] | undefined => (input === undefined ? undefined : bounded(FONT_LIMITS.valuesMax, text)(input));

function parseFace(input: unknown): FontFaceView {
  const value = record(input);
  return { file: text(value['file']), weight: maybeText(value['weight']), style: maybeText(value['style']), bytes: maybeCount(value['bytes']) };
}

function parseUse(input: unknown): FontUse {
  const value = record(input);
  return { kind: oneOf(FONT_USE_KINDS)(value['kind']), file: projectFile(value['file']), line: count(value['line']) };
}

function parseFamily(input: unknown): FontFamilyView {
  const value = record(input);
  const kind = oneOf(['family', 'code'])(value['kind']);
  if (kind === 'code') {
    return { kind, position: count(value['position']) };
  }
  return {
    kind,
    name: text(value['name']),
    cssVariable: text(value['cssVariable']),
    provider: oneOf(FONT_PROVIDERS)(value['provider']),
    weights: values(value['weights']),
    styles: values(value['styles']),
    subsets: values(value['subsets']),
    fallbacks: values(value['fallbacks']),
    faces: bounded(FONT_LIMITS.facesMax, parseFace)(value['faces']),
    uses: bounded(FONT_LIMITS.usesMax, parseUse)(value['uses']),
    roles: bounded(FONT_LIMITS.usesMax, text)(value['roles']),
  };
}

function parseOther(input: unknown): OtherSetup {
  const value = record(input);
  return { kind: oneOf(OTHER_SETUP_KINDS)(value['kind']), family: maybeText(value['family']), file: projectFile(value['file']) };
}

function parseHead(input: unknown): HeadView {
  const value = record(input);
  return { file: projectFile(value['file']), pages: count(value['pages']), hasFontTag: boolean(value['hasFontTag']) };
}

function parseProblem(input: unknown): FontProblem {
  const value = record(input);
  return {
    code: oneOf(FONT_PROBLEM_CODES)(value['code']),
    subject: text(value['subject']),
    file: optional(projectFile)(value['file']),
    line: maybeCount(value['line']),
    suggestion: maybeText(value['suggestion']),
  };
}

export function parseFontsState(input: unknown): FontsState {
  const value = record(input);
  const support = record(value['support']);
  const config = record(value['config']);
  const state: FontsState = {
    revision: digest(value['revision']),
    support: { kind: oneOf(FONTS_SUPPORT)(support['kind']), version: maybeText(support['version']) },
    config: { kind: oneOf(FONTS_CONFIG)(config['kind']), file: optional(projectFile)(config['file']) },
    families: bounded(FONT_LIMITS.familiesMax, parseFamily)(value['families']),
    other: bounded(FONT_LIMITS.usesMax, parseOther)(value['other']),
    heads: bounded(FONT_LIMITS.usesMax, parseHead)(value['heads']),
    problems: bounded(FONT_LIMITS.problemsMax, parseProblem)(value['problems']),
    folder: projectFile(value['folder']),
    block: optional(oneOf(FONTS_BLOCKS))(value['block']),
  };
  assert(state.support.kind === 'supported' || state.block !== undefined, 'An Astro Stacki has not tested is look-only');
  return state;
}

function parseAxis(input: unknown): FontAxis {
  const value = record(input);
  const min = value['min'];
  const max = value['max'];
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isFinite(min) || !Number.isFinite(max)) {
    throw new Error('An axis range is two numbers');
  }
  return { tag: text(value['tag']), min, max };
}

function parseInspected(input: unknown): FontFileInspection {
  const value = record(input);
  const kind = oneOf(['ready', 'refused'])(value['kind']);
  if (kind === 'refused') {
    return { kind, name: text(value['name']), reason: oneOf(FONT_REFUSALS)(value['reason']) };
  }
  const bytes = count(value['bytes']);
  if (bytes > FONT_LIMITS.fileBytesMax) {
    throw new Error('A staged file is within the upload limit');
  }
  return {
    kind,
    token: digest(value['token']),
    name: text(value['name']),
    format: parseFontFormat(value['format']),
    bytes,
    family: maybeText(value['family']),
    weight: maybeCount(value['weight']),
    style: oneOf(FONT_STYLES)(value['style']),
    axes: bounded(FONT_LIMITS.axesMax, parseAxis)(value['axes']),
    license: maybeText(value['license']),
    existing: optional(projectFile)(value['existing']),
  };
}

export function parseFontInspection(input: unknown): FontInspection {
  return { files: bounded(FONT_LIMITS.batchFilesMax * 4, parseInspected)(record(input)['files']) };
}

function parseChange(input: unknown): FontChangeView {
  const value = record(input);
  return { kind: oneOf(FONT_CHANGE_KINDS)(value['kind']), file: projectFile(value['file']), added: maybeText(value['added']) };
}

export function parseFontPlan(input: unknown): FontPlan {
  return { changes: bounded(FONT_LIMITS.batchFilesMax + 4, parseChange)(record(input)['changes']) };
}

export function parseFontsChanged(input: unknown): FontsChanged {
  const value = record(input);
  return { state: parseFontsState(value['state']), undo: maybeText(value['undo']) };
}

export function parseFontsResult<T>(input: unknown, parse: (value: unknown) => T): FontsResult<T> {
  const value = record(input);
  if (boolean(value['ok'])) {
    return { ok: true, value: parse(value['value']) };
  }
  return { ok: false, error: { code: oneOf(FONT_ERROR_CODES)(record(value['error'])['code']) } };
}
