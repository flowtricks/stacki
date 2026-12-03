// Parsers for the parts of a Config reply that site settings share (the hosting mode and adapter, the environment
// variable names, what an address change affects, the `{}` view's source): every reply is checked before the screen
// uses it, with the same bounds the host keeps, so a broken or hostile reply fails loudly at the door.
import { boolean, count, digest, list, optional, record, text } from '../../core/boundary';
import { projectFile } from '../fonts/fontsContract';
import { parseChangePreview } from './changePreview';
import { IMPACT_REASONS, type EnvNames, type ReadOnlySetting, type SiteImpact, type SiteSource } from './siteSettingsContract';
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

export function parseReadOnly(input: unknown): ReadOnlySetting {
  const value = record(input);
  const kind = oneOf(['unset', 'code', 'value'] as const, value['kind']);
  return kind === 'value' ? { kind, value: shortText(value['value']) } : { kind };
}

export function parseEnvNames(input: unknown): EnvNames {
  const value = record(input);
  const kind = oneOf(['none', 'code', 'names'] as const, value['kind']);
  return kind === 'names' ? { kind, names: bounded(value['names'], SITE_SETTINGS_LIMITS.envNamesMax, shortText) } : { kind };
}

export function parseImpact(input: unknown): SiteImpact {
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

export function parseSiteSource(input: unknown): SiteSource {
  const value = record(input);
  const source = value['text'];
  if (typeof source !== 'string' || source.length > SITE_SETTINGS_LIMITS.sourceCharsMax) {
    throw new Error('A source is bounded text');
  }
  return { file: projectFile(value['file']), text: source, revision: digest(value['revision']), writable: boolean(value['writable']) };
}
