// Parsers for what the host sends the Config screen: every reply is checked here before the screen uses it, with
// the same bounds the host keeps, so a broken or hostile reply fails loudly at the door. A value the host says is
// written plainly must pass the very check a request does.
import { boolean, digest, list, optional, record, text } from '../../core/boundary';
import { projectFile } from '../fonts/fontsContract';
import { parseChangePreview } from '../siteSettings/changePreview';
import { SITE_BLOCKS } from '../siteSettings/siteSettingsContract';
import { parseEnvNames, parseImpact, parseReadOnly, parseSiteSource } from '../siteSettings/siteSettingsReplies';
import { parseEnvSchema, parseValidateSecrets } from '../envSchema';
import { CONFIG_OPTIONS, parseConfigOptionId, parseOptionValue } from './configCatalog';
import {
  CONFIG_ERROR_CODES,
  type ConfigChanged,
  type ConfigOptionsState,
  type ConfigPlan,
  type ConfigResult,
  type ConfigSource,
  type OptionView,
  type PluginList,
} from './configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from './configOptionsLimits';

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
  if (value.length > CONFIG_OPTIONS_LIMITS.valueCharsMax) {
    throw new Error('A value is too long');
  }
  return value;
}

function snippet(input: unknown): string {
  const value = text(input);
  if (value.length > CONFIG_OPTIONS_LIMITS.snippetCharsMax) {
    throw new Error('A snippet is bounded');
  }
  return value;
}

function parseView(input: unknown): OptionView {
  const value = record(input);
  const option = parseConfigOptionId(value['id']);
  const state = oneOf(['unset', 'value', 'code', 'unsupported'] as const, value['state']);
  switch (state) {
    case 'unset':
      return { id: option.id, state };
    case 'value':
      return { id: option.id, state, value: parseOptionValue(option, value['value']), code: snippet(value['code']) };
    case 'code':
    case 'unsupported':
      return { id: option.id, state, code: snippet(value['code']) };
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

function parsePlugins(input: unknown): PluginList {
  const value = record(input);
  const kind = oneOf(['none', 'code', 'list'] as const, value['kind']);
  switch (kind) {
    case 'none':
      return { kind };
    case 'code':
      return { kind, code: snippet(value['code']) };
    case 'list':
      return { kind, names: bounded(value['names'], CONFIG_OPTIONS_LIMITS.pluginsMax, shortText) };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function parseConfigOptionsState(input: unknown): ConfigOptionsState {
  const value = record(input);
  const options = bounded(value['options'], CONFIG_OPTIONS.length, parseView);
  if (new Set(options.map((option) => option.id)).size !== options.length) {
    throw new Error('Each option is described once');
  }
  return {
    revision: digest(value['revision']),
    configFile: optional(projectFile)(value['configFile']),
    block: value['block'] === undefined ? undefined : oneOf(SITE_BLOCKS, value['block']),
    astroVersion: optional(shortText)(value['astroVersion']),
    options,
    integrations: bounded(value['integrations'], CONFIG_OPTIONS_LIMITS.pluginsMax, (item) => {
      const entry = record(item);
      return { name: shortText(entry['name']), direct: boolean(entry['direct']) };
    }),
    integrationsByCode: boolean(value['integrationsByCode']),
    output: parseReadOnly(value['output']),
    adapter: parseReadOnly(value['adapter']),
    plugins: parsePlugins(value['plugins']),
    envNames: parseEnvNames(value['envNames']),
    envSchema: parseEnvSchema(value['envSchema']),
    validateSecrets: parseValidateSecrets(value['validateSecrets']),
  };
}

export function parseConfigPlan(input: unknown): ConfigPlan {
  const value = record(input);
  return { changes: bounded(value['changes'], 1, (item) => parseChangePreview(item, projectFile)), impact: parseImpact(value['impact']) };
}

export function parseConfigChanged(input: unknown): ConfigChanged {
  const value = record(input);
  return { state: parseConfigOptionsState(value['state']), undo: optional(shortText)(value['undo']) };
}

export function parseConfigSource(input: unknown): ConfigSource {
  return parseSiteSource(input);
}

export function parseConfigResult<T>(input: unknown, parse: (value: unknown) => T): ConfigResult<T> {
  const value = record(input);
  if (boolean(value['ok'])) {
    return { ok: true, value: parse(value['value']) };
  }
  return { ok: false, error: { code: oneOf(CONFIG_ERROR_CODES, record(value['error'])['code']) } };
}
