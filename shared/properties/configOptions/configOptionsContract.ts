// The Config screen's contract between the screen and whoever holds the project's files (Electron's main process
// on Desktop). The host describes what astro.config says about every option of the catalog (configCatalog.ts);
// the screen sends back only which options to change, by id, and to what. The file written is always the
// project's own astro.config, found by the host, so a request cannot reach any other file. Undo, redo and the
// whole-file `{}` view take the same requests as Site settings (one shape, one parser). Replies are parsed in
// configOptionsReplies.ts.
import { digest, list, record } from '../../core/boundary';
import type { Digest } from '../../core/brand';
import type { Result } from '../../core/result';
import type { ChangePreview } from '../siteSettings/changePreview';
import {
  SITE_ERROR_CODES,
  type EnvNames,
  type ReadOnlySetting,
  type SiteBlock,
  type SiteImpact,
  type SiteIntegration,
} from '../siteSettings/siteSettingsContract';
import { parseConfigOptionId, parseOptionValue } from './configCatalog';
import type { ConfigLiteral } from './optionTypes';

export {
  parseSiteRevertRequest as parseConfigRevertRequest,
  parseSiteSaveRequest as parseConfigSaveRequest,
  type SiteRevertRequest as ConfigRevertRequest,
  type SiteSaveRequest as ConfigSaveRequest,
  type SiteSource as ConfigSource,
} from '../siteSettings/siteSettingsContract';

// What envSchema.ts reads from `env.schema`. Declared here because Studio carries this contract and never reads a
// schema: importing the types from there made its release ship the reader.
export const ENV_FIELD_TYPES = ['string', 'number', 'boolean', 'enum'] as const;
export type EnvFieldType = (typeof ENV_FIELD_TYPES)[number];

export const ENV_CONTEXTS = ['client', 'server'] as const;
export type EnvContext = (typeof ENV_CONTEXTS)[number];

export const ENV_ACCESS = ['public', 'secret'] as const;
export type EnvAccess = (typeof ENV_ACCESS)[number];

export type EnvField =
  | {
      readonly kind: 'field';
      readonly name: string;
      readonly type: EnvFieldType;
      readonly context: EnvContext | undefined;
      readonly access: EnvAccess | undefined;
      readonly optional: boolean;
    }
  | { readonly kind: 'code'; readonly name: string };

export type EnvSchema = { readonly kind: 'none' } | { readonly kind: 'code' } | { readonly kind: 'fields'; readonly fields: readonly EnvField[] };

/** `env.validateSecrets` as written: not set (Astro's default, off), a plain switch, or decided by code. */
export type ValidateSecrets = { readonly kind: 'unset' } | { readonly kind: 'value'; readonly value: boolean } | { readonly kind: 'code' };

/**
 * `unset`: Astro's default applies. `value`: written plainly in a shape this screen edits. `code`: decided by code
 * (computed, imported, spread, changed later), shown as written and never rewritten. `unsupported`: written
 * plainly in a shape the screen does not offer (`server.allowedHosts: true`), shown as written, read-only.
 * `code` holds the option's own text in astro.config (`cssTarget: 'safari15.4'`), cut at the snippet bound.
 */
export type OptionView =
  | { readonly id: string; readonly state: 'unset' }
  | { readonly id: string; readonly state: 'value'; readonly value: ConfigLiteral; readonly code: string }
  | { readonly id: string; readonly state: 'code'; readonly code: string }
  | { readonly id: string; readonly state: 'unsupported'; readonly code: string };

export type PluginList =
  { readonly kind: 'none' } | { readonly kind: 'code'; readonly code: string } | { readonly kind: 'list'; readonly names: readonly string[] };

export interface ConfigOptionsState {
  readonly revision: Digest;
  /** Project-relative; undefined when the project has no astro.config. */
  readonly configFile: string | undefined;
  readonly block: SiteBlock | undefined;
  readonly astroVersion: string | undefined;
  /** One view per option of the catalog that the config sets, or that is set in code; absent ones are unset. */
  readonly options: readonly OptionView[];
  readonly integrations: readonly SiteIntegration[];
  /** `integrations` is built by code: the list may not be all of them. */
  readonly integrationsByCode: boolean;
  /** The hosting mode (`output`), changed by its own row after a review (siteHosting.ts), never by a draft. */
  readonly output: ReadOnlySetting;
  /** The adapter's package, changed like the hosting mode. */
  readonly adapter: ReadOnlySetting;
  /** `vite.plugins`, by the name of each call; never edited here. */
  readonly plugins: PluginList;
  /** Names in `env.schema`; read-only. */
  readonly envNames: EnvNames;
  /** `env.schema` per variable, for the Secrets screen's .env list (its one home, settingHomes.ts). */
  readonly envSchema: EnvSchema;
  /** `env.validateSecrets`, the Secrets screen's "Check secrets on start". */
  readonly validateSecrets: ValidateSecrets;
}

export const CONFIG_ERROR_CODES = [...SITE_ERROR_CODES, 'read-only', 'newer-astro'] as const;
export type ConfigErrorCode = (typeof CONFIG_ERROR_CODES)[number];

export interface ConfigError {
  readonly code: ConfigErrorCode;
}

export type ConfigResult<T> = Result<T, ConfigError>;

export interface ConfigChange {
  readonly id: string;
  /** Undefined takes the option out of the config, so Astro's default applies. */
  readonly value: ConfigLiteral | undefined;
}

export interface ConfigChangeRequest {
  readonly revision: Digest;
  readonly changes: readonly ConfigChange[];
}

export interface ConfigPlan {
  readonly changes: readonly ChangePreview[];
  /** For a change to how addresses are made (web address, base path, ending slash, page files): what it affects. */
  readonly impact: SiteImpact;
}

export interface ConfigChanged {
  readonly state: ConfigOptionsState;
  /** Names the step for undo and redo; undefined when nothing was written. */
  readonly undo: string | undefined;
}

function parseChange(input: unknown): ConfigChange {
  const value = record(input);
  const option = parseConfigOptionId(value['id']);
  return { id: option.id, value: value['value'] === undefined ? undefined : parseOptionValue(option, value['value']) };
}

export function parseConfigChangeRequest(input: unknown): ConfigChangeRequest {
  const value = record(input);
  const changes = list(parseChange)(value['changes']);
  if (changes.length === 0) {
    throw new Error('A request changes at least one option');
  }
  if (new Set(changes.map((change) => change.id)).size !== changes.length) {
    throw new Error('A request names each option once');
  }
  return { revision: digest(value['revision']), changes };
}
