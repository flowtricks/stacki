// What the Site settings screen shows, read from the project's astro.config as text in one pass: each setting
// the screen offers (plain, code, or not set), the read-only facts beside them (hosting mode, adapter, add-ons,
// environment variable names, how many redirects), the installed Astro, and whether this screen may write.
// Nothing is run and nothing is written.
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { ASTRO_CONFIG_FILES } from '../../../shared/properties/astroSourceDirectory';
import {
  parseFieldValue,
  SITE_FIELD_IDS,
  SITE_FIELDS,
  type ReadOnlySetting,
  type SiteBlock,
  type SiteFieldView,
  type SiteIntegration,
  type SiteSettingsState,
} from '../../../shared/properties/siteSettings/siteSettingsContract';
import { SITE_SETTINGS_LIMITS } from '../../../shared/properties/siteSettings/siteSettingsLimits';
import { effectiveProperty, hasSpread, integrationCalls, propertyName, readConfigTree, type ConfigTree, type Literal } from '../astroConfig/configAst';
import { innermost, settingAt } from '../astroConfig/configPaths';
import { readConfigRedirects } from '../astroConfig/configRedirects';
import { installedAstro } from '../fonts/fontScan';
import { readProjectFile } from '../seo/seoFiles';

export interface SiteConfig {
  readonly root: string;
  readonly configFile: string | undefined;
  /** Undefined when there is no config, or it is too large or not text. */
  readonly configText: string | undefined;
  /** Undefined when the text does not parse. */
  readonly tree: ConfigTree | undefined;
  readonly astroVersion: string | undefined;
}

export function readSiteConfig(root: string): SiteConfig {
  assert(path.isAbsolute(root), 'A project root is absolute');
  const configFile = ASTRO_CONFIG_FILES.find((file) => readProjectFile(root, file).kind !== 'missing');
  const read = configFile === undefined ? undefined : readProjectFile(root, configFile);
  const configText = read?.kind === 'text' ? read.text : undefined;
  return { root, configFile, configText, tree: configText === undefined ? undefined : readConfigTree(configText), astroVersion: installedAstro(root) };
}

/** The setting as written, for a value this screen shows but does not edit. */
function writtenText(value: Literal): string {
  const json = JSON.stringify(value);
  return json.length > SITE_SETTINGS_LIMITS.valueCharsMax ? `${json.slice(0, SITE_SETTINGS_LIMITS.valueCharsMax - 1)}…` : json;
}

export function fieldViews(tree: ConfigTree | undefined): readonly SiteFieldView[] {
  return SITE_FIELD_IDS.map((field): SiteFieldView => {
    const setting = settingAt(tree, SITE_FIELDS[field].path);
    if (setting.kind !== 'value') {
      return { field, state: setting.kind };
    }
    try {
      return { field, state: 'value', value: parseFieldValue(field, setting.value) };
    } catch {
      return { field, state: 'unsupported', written: writtenText(setting.value) };
    }
  });
}

function readOnlyText(tree: ConfigTree | undefined, key: string): ReadOnlySetting {
  const setting = settingAt(tree, [key]);
  if (setting.kind !== 'value') {
    return { kind: setting.kind };
  }
  return typeof setting.value === 'string' ? { kind: 'value', value: setting.value.slice(0, SITE_SETTINGS_LIMITS.valueCharsMax) } : { kind: 'code' };
}

// `adapter: cloudflare()`: the package its function is imported from.
export function adapterOf(tree: ConfigTree | undefined): ReadOnlySetting {
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { kind: 'code' };
  }
  const found = effectiveProperty(tree, options, 'adapter');
  if (found.kind !== 'property') {
    return { kind: found.kind };
  }
  const call = ts.isPropertyAssignment(found.property) ? innermost(found.property.initializer) : undefined;
  if (call === undefined || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) {
    return { kind: 'code' };
  }
  const name = call.expression.text;
  const module = tree.imports.find((each) => each.local === name)?.module;
  return module === undefined ? { kind: 'code' } : { kind: 'value', value: module };
}

export function integrationsOf(tree: ConfigTree | undefined): { readonly integrations: readonly SiteIntegration[]; readonly byCode: boolean } {
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { integrations: [], byCode: tree !== undefined };
  }
  const calls = integrationCalls(tree);
  const found = effectiveProperty(tree, options, 'integrations');
  const array = found.kind === 'property' && ts.isPropertyAssignment(found.property) ? innermost(found.property.initializer) : undefined;
  const written = array !== undefined && ts.isArrayLiteralExpression(array) ? array.elements.length : undefined;
  const direct = calls.filter((call) => call.direct).length;
  const byCode = found.kind === 'code' || (found.kind === 'property' && written === undefined) || (written !== undefined && written !== direct);
  const integrations = calls.slice(0, SITE_SETTINGS_LIMITS.integrationsMax).map((call) => ({ name: call.module, direct: call.direct }));
  return { integrations, byCode };
}

export function envNamesOf(tree: ConfigTree | undefined): SiteSettingsState['envNames'] {
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return { kind: 'code' };
  }
  const env = effectiveProperty(tree, options, 'env');
  if (env.kind !== 'property') {
    return { kind: env.kind === 'unset' ? 'none' : 'code' };
  }
  const object = ts.isPropertyAssignment(env.property) ? innermost(env.property.initializer) : undefined;
  if (object === undefined || !ts.isObjectLiteralExpression(object)) {
    return { kind: 'code' };
  }
  const schema = effectiveProperty(tree, object, 'schema');
  if (schema.kind !== 'property') {
    return { kind: schema.kind === 'unset' ? 'none' : 'code' };
  }
  const fields = ts.isPropertyAssignment(schema.property) ? innermost(schema.property.initializer) : undefined;
  if (fields === undefined || !ts.isObjectLiteralExpression(fields) || hasSpread(fields)) {
    return { kind: 'code' };
  }
  // Only the names: each variable's type and access are written as calls, which are never run.
  const names = fields.properties.flatMap((property) => {
    const name = propertyName(property);
    return name === undefined ? [] : [name];
  });
  return { kind: 'names', names: names.slice(0, SITE_SETTINGS_LIMITS.envNamesMax) };
}

function redirectsCountOf(tree: ConfigTree | undefined): number | undefined {
  const redirects = readConfigRedirects(tree);
  switch (redirects.kind) {
    case 'unset':
      return undefined;
    case 'code':
      return -1;
    case 'object':
      return redirects.entries.length === 0 ? undefined : redirects.entries.length;
    default: {
      const exhaustive: never = redirects;
      return exhaustive;
    }
  }
}

/** Why this screen may not write, whatever the person's role; undefined when it may. */
export function blockOf(config: SiteConfig): SiteBlock | undefined {
  if (config.configFile === undefined) {
    return 'config-missing';
  }
  if (config.tree === undefined) {
    return 'config-unreadable';
  }
  if (config.tree.options === undefined) {
    return 'config-code';
  }
  if (config.astroVersion === undefined) {
    return 'astro-missing';
  }
  // The settings were checked against Astro 7's schema (7.4.13): another major may name or take them differently.
  return /^7\./.test(config.astroVersion) ? undefined : 'astro-untested';
}

export function siteRevision(config: Pick<SiteConfig, 'configFile' | 'configText' | 'astroVersion'>): Digest {
  const hash = createHash('sha256');
  hash.update(`${config.configFile ?? ''}\0${config.astroVersion ?? ''}\0${config.configText ?? ''}`);
  return toDigest(hash.digest('hex'));
}

export function describeSite(config: SiteConfig): SiteSettingsState {
  const integrations = integrationsOf(config.tree);
  const state: SiteSettingsState = {
    revision: siteRevision(config),
    configFile: config.configFile,
    block: blockOf(config),
    astroVersion: config.astroVersion,
    // Without a config every setting is Astro's own default.
    fields: config.configFile === undefined ? SITE_FIELD_IDS.map((field) => ({ field, state: 'unset' })) : fieldViews(config.tree),
    output: readOnlyText(config.tree, 'output'),
    adapter: adapterOf(config.tree),
    integrations: integrations.integrations,
    integrationsByCode: integrations.byCode,
    envNames: envNamesOf(config.tree),
    redirectsCount: redirectsCountOf(config.tree),
  };
  assert(state.fields.length === SITE_FIELD_IDS.length, 'Every setting is described');
  assert(state.block !== undefined || state.configFile !== undefined, 'A screen that may write has a config to write');
  return state;
}
