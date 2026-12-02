// Parsers for what the host sends the Site settings screen: every reply is checked here before the screen uses
// it, with the same bounds the host keeps, so a broken or hostile reply fails loudly at the door.
import { boolean, count, digest, list, optional, record, text } from '../../core/boundary';
import { projectFile } from '../fonts/fontsContract';
import { parseChangePreview } from './changePreview';
import {
  IMPACT_REASONS,
  parseFieldValue,
  parseSiteFieldId,
  SITE_BLOCKS,
  SITE_ERROR_CODES,
  SITE_FIELD_IDS,
  type ReadOnlySetting,
  type SiteChanged,
  type SiteFieldView,
  type SiteImpact,
  type SitePlan,
  type SiteResult,
  type SiteSettingsState,
  type SiteSource,
} from './siteSettingsContract';
import { SITE_SETTINGS_LIMITS } from './siteSettingsLimits';

function oneOf<const T extends readonly string[]>(values: T, input: unknown): T[number] {
  const found = values.find((value) => value === input);
  if (found === undefined) {
    throw new Error('Unexpected value');
  }
  return found;
}

function bounded<T>(input: unknown, max: number, parse: (input: unknown) => T): readonly T[] {
  const values = list(parse)(input);
  if (values.length > max) {
    throw new Error('A list is too long');
  }
  return values;
}

function shortText(input: unknown): string {
  const value = text(input);
  if (value.length > SITE_SETTINGS_LIMITS.valueCharsMax) {
    throw new Error('A value is too long');
  }
  return value;
}

function parseField(input: unknown): SiteFieldView {
  const value = record(input);
  const field = parseSiteFieldId(value['field']);
  const state = oneOf(['unset', 'value', 'code', 'unsupported'] as const, value['state']);
  switch (state) {
    case 'unset':
    case 'code':
      return { field, state };
    case 'value':
      return { field, state, value: parseFieldValue(field, value['value']) };
    case 'unsupported':
      return { field, state, written: shortText(value['written']) };
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

function parseReadOnly(input: unknown): ReadOnlySetting {
  const value = record(input);
  const kind = oneOf(['unset', 'code', 'value'] as const, value['kind']);
  return kind === 'value' ? { kind, value: shortText(value['value']) } : { kind };
}

function parseEnvNames(input: unknown): SiteSettingsState['envNames'] {
  const value = record(input);
  const kind = oneOf(['none', 'code', 'names'] as const, value['kind']);
  return kind === 'names' ? { kind, names: bounded(value['names'], SITE_SETTINGS_LIMITS.envNamesMax, shortText) } : { kind };
}

export function parseSiteSettingsState(input: unknown): SiteSettingsState {
  const value = record(input);
  const fields = bounded(value['fields'], SITE_FIELD_IDS.length, parseField);
  if (new Set(fields.map((field) => field.field)).size !== fields.length) {
    throw new Error('Each setting is described once');
  }
  const redirects = value['redirectsCount'];
  if (redirects !== undefined && (typeof redirects !== 'number' || !Number.isSafeInteger(redirects) || redirects < -1)) {
    throw new Error('A redirect count is a whole number');
  }
  return {
    revision: digest(value['revision']),
    configFile: optional(projectFile)(value['configFile']),
    block: value['block'] === undefined ? undefined : oneOf(SITE_BLOCKS, value['block']),
    astroVersion: optional(shortText)(value['astroVersion']),
    fields,
    output: parseReadOnly(value['output']),
    adapter: parseReadOnly(value['adapter']),
    integrations: bounded(value['integrations'], SITE_SETTINGS_LIMITS.integrationsMax, (item) => {
      const entry = record(item);
      return { name: shortText(entry['name']), direct: boolean(entry['direct']) };
    }),
    integrationsByCode: boolean(value['integrationsByCode']),
    envNames: parseEnvNames(value['envNames']),
    redirectsCount: redirects,
  };
}

function parseImpact(input: unknown): SiteImpact {
  const value = record(input);
  return {
    examples: bounded(value['examples'], SITE_SETTINGS_LIMITS.examplesMax, (item) => {
      const entry = record(item);
      return { before: shortText(entry['before']), after: shortText(entry['after']) };
    }),
    files: bounded(value['files'], SITE_SETTINGS_LIMITS.affectedFilesMax, (item) => {
      const entry = record(item);
      return { file: projectFile(entry['file']), reason: oneOf(IMPACT_REASONS, entry['reason']) };
    }),
    filesMore: count(value['filesMore']),
    searchFiles: boolean(value['searchFiles']),
  };
}

export function parseSitePlan(input: unknown): SitePlan {
  const value = record(input);
  return { changes: bounded(value['changes'], 1, (item) => parseChangePreview(item, projectFile)), impact: parseImpact(value['impact']) };
}

export function parseSiteChanged(input: unknown): SiteChanged {
  const value = record(input);
  return { state: parseSiteSettingsState(value['state']), undo: optional(shortText)(value['undo']) };
}

export function parseSiteSource(input: unknown): SiteSource {
  const value = record(input);
  const source = value['text'];
  if (typeof source !== 'string' || source.length > SITE_SETTINGS_LIMITS.sourceCharsMax) {
    throw new Error('A source is bounded text');
  }
  return { file: projectFile(value['file']), text: source, revision: digest(value['revision']), writable: boolean(value['writable']) };
}

export function parseSiteResult<T>(input: unknown, parse: (value: unknown) => T): SiteResult<T> {
  const value = record(input);
  if (boolean(value['ok'])) {
    return { ok: true, value: parse(value['value']) };
  }
  return { ok: false, error: { code: oneOf(SITE_ERROR_CODES, record(value['error'])['code']) } };
}
