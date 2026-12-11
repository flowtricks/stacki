// Parsers for what the host answers the Fonts screen (fontsContract.ts): every reply is checked before the screen
// draws it. The lists are the person's own project, so none has a most (AGENTS.md rule 11).
import { assert } from '../../core/assert';
import { boolean, count, digest, list, optional, record, text } from '../../core/boundary';
import { parseFontAdvancedView } from './fontAdvanced';
import {
  FONT_CHANGE_KINDS,
  FONT_ERROR_CODES,
  FONT_NOTE_KINDS,
  FONT_PROBLEM_CODES,
  FONT_PROVIDERS,
  FONT_REFUSALS,
  FONT_STYLES,
  FONT_USE_KINDS,
  FONTS_BLOCKS,
  FONTS_CONFIG,
  FONTS_SUPPORT,
  oneOf,
  parseProviderDetail,
  OTHER_SETUP_KINDS,
  ROLE_PURPOSES,
  parseFontFormat,
  projectFile,
  type FontAxis,
  type FontChangeView,
  type FontFaceView,
  type FontFamilyView,
  type FontFileInspection,
  type FontInspection,
  type FontNote,
  type FontRoleView,
  type WeightUse,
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
const values = optional(list(text));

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
    detail: parseProviderDetail(value['detail']),
    weights: values(value['weights']),
    styles: values(value['styles']),
    subsets: values(value['subsets']),
    fallbacks: values(value['fallbacks']),
    faces: list(parseFace)(value['faces']),
    uses: list(parseUse)(value['uses']),
    roles: list(text)(value['roles']),
    advanced: parseFontAdvancedView(value['advanced']),
    code: maybeText(value['code']),
  };
}

function parseOther(input: unknown): OtherSetup {
  const value = record(input);
  return {
    kind: oneOf(OTHER_SETUP_KINDS)(value['kind']),
    family: maybeText(value['family']),
    file: projectFile(value['file']),
    movable: boolean(value['movable']),
    code: maybeText(value['code']),
    bytes: maybeCount(value['bytes']),
  };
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

function parseRole(input: unknown): FontRoleView {
  const value = record(input);
  return {
    variable: text(value['variable']),
    purpose: oneOf(ROLE_PURPOSES)(value['purpose']),
    file: optional(projectFile)(value['file']),
    line: maybeCount(value['line']),
    target: maybeText(value['target']),
    editable: boolean(value['editable']),
  };
}

function parseWeightUse(input: unknown): WeightUse {
  const value = record(input);
  const weight = count(value['weight']);
  if (weight < 1 || weight > 1000) {
    throw new Error('A used weight is 1 to 1000');
  }
  return { weight, uses: count(value['uses']) };
}

export function parseFontsState(input: unknown): FontsState {
  const value = record(input);
  const support = record(value['support']);
  const config = record(value['config']);
  const state: FontsState = {
    revision: digest(value['revision']),
    support: { kind: oneOf(FONTS_SUPPORT)(support['kind']), version: maybeText(support['version']) },
    config: { kind: oneOf(FONTS_CONFIG)(config['kind']), file: optional(projectFile)(config['file']) },
    families: list(parseFamily)(value['families']),
    other: list(parseOther)(value['other']),
    heads: list(parseHead)(value['heads']),
    problems: list(parseProblem)(value['problems']),
    folder: projectFile(value['folder']),
    block: optional(oneOf(FONTS_BLOCKS))(value['block']),
    roles: list(parseRole)(value['roles']),
    weightUses: list(parseWeightUse)(value['weightUses']),
    italicUses: count(value['italicUses']),
    unfinished: optional(list(projectFile))(value['unfinished']),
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
  return {
    kind,
    token: digest(value['token']),
    name: text(value['name']),
    format: parseFontFormat(value['format']),
    bytes,
    family: maybeText(value['family']),
    weight: maybeCount(value['weight']),
    style: oneOf(FONT_STYLES)(value['style']),
    axes: list(parseAxis)(value['axes']),
    license: maybeText(value['license']),
    existing: optional(projectFile)(value['existing']),
  };
}

export function parseFontInspection(input: unknown): FontInspection {
  return { files: list(parseInspected)(record(input)['files']) };
}

function parseChange(input: unknown): FontChangeView {
  const value = record(input);
  return {
    kind: oneOf(FONT_CHANGE_KINDS)(value['kind']),
    file: projectFile(value['file']),
    added: maybeText(value['added']),
    removed: maybeText(value['removed']),
  };
}

function parseNote(input: unknown): FontNote {
  const value = record(input);
  return {
    kind: oneOf(FONT_NOTE_KINDS)(value['kind']),
    subject: text(value['subject']),
    file: optional(projectFile)(value['file']),
    line: maybeCount(value['line']),
    count: count(value['count']),
  };
}

export function parseFontPlan(input: unknown): FontPlan {
  const value = record(input);
  return {
    changes: list(parseChange)(value['changes']),
    notes: list(parseNote)(value['notes']),
  };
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
