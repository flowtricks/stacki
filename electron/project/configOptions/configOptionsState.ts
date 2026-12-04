// What the Config screen shows, read from the project's astro.config as text in one pass: for every option of the
// catalog, whether it is set plainly (and to what), set by code, or not set, with its own text in the file; the
// Vite plugins by name; the environment variable names. Nothing is run and nothing is written. The config is
// read the way Site settings reads it (one reader, one revision, one rule for when writing is offered).
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { CONFIG_OPTIONS, parseOptionValue, type ConfigOption } from '../../../shared/properties/configOptions/configCatalog';
import type { ConfigOptionsState, OptionView, PluginList } from '../../../shared/properties/configOptions/configOptionsContract';
import { CONFIG_OPTIONS_LIMITS } from '../../../shared/properties/configOptions/configOptionsLimits';
import { effectiveProperty, type ConfigTree } from '../astroConfig/configAst';
import { innermost, settingAt, sourceAt } from '../astroConfig/configPaths';
import { envSchemaOf, validateSecretsOf } from '../siteSettings/envSchemaState';
import { adapterOf, blockOf, envNamesOf, integrationsOf, readOnlyText, siteRevision, type SiteConfig } from '../siteSettings/siteSettingsState';

/** Code as shown: cut at the bound with an ellipsis, so a huge expression never floods a reply. */
export function clippedCode(code: string): string {
  const limit = CONFIG_OPTIONS_LIMITS.snippetCharsMax;
  return code.length > limit ? `${code.slice(0, limit - 1)}…` : code;
}

function viewOf(tree: ConfigTree, option: ConfigOption): OptionView | undefined {
  const setting = settingAt(tree, option.path);
  if (setting.kind === 'unset') {
    return undefined;
  }
  const code = clippedCode(sourceAt(tree, option.path) ?? '');
  if (setting.kind === 'code') {
    return { id: option.id, state: 'code', code };
  }
  try {
    return { id: option.id, state: 'value', value: parseOptionValue(option, setting.value), code };
  } catch {
    // Written plainly, but not in a shape this screen edits (or the option is only shown here).
    return { id: option.id, state: 'unsupported', code };
  }
}

/** Every option the config decides, in catalog order; options it leaves to Astro are absent. */
export function optionViews(tree: ConfigTree | undefined): readonly OptionView[] {
  if (tree?.options === undefined) {
    return [];
  }
  const views = CONFIG_OPTIONS.flatMap((option) => {
    const view = viewOf(tree, option);
    return view === undefined ? [] : [view];
  });
  assert(views.length <= CONFIG_OPTIONS.length, 'Each option is described at most once');
  return views;
}

// `vite.plugins: [tailwindcss(), icons({ … })]`: the name of each call; anything else in the list is code.
export function pluginsOf(tree: ConfigTree | undefined): PluginList {
  const vite = tree?.options === undefined ? undefined : effectiveProperty(tree, tree.options, 'vite');
  if (tree === undefined || vite === undefined) {
    return { kind: 'none' };
  }
  if (vite.kind !== 'property') {
    return vite.kind === 'unset' ? { kind: 'none' } : { kind: 'code', code: clippedCode(sourceAt(tree, ['vite']) ?? '') };
  }
  const setting = sourceAt(tree, ['vite', 'plugins']);
  const object = ts.isPropertyAssignment(vite.property) ? innermost(vite.property.initializer) : undefined;
  if (object === undefined || !ts.isObjectLiteralExpression(object)) {
    return { kind: 'code', code: clippedCode(vite.property.getText(tree.source)) };
  }
  const found = effectiveProperty(tree, object, 'plugins');
  if (found.kind === 'unset') {
    return { kind: 'none' };
  }
  const array = found.kind === 'property' && ts.isPropertyAssignment(found.property) ? innermost(found.property.initializer) : undefined;
  if (array === undefined || !ts.isArrayLiteralExpression(array)) {
    return { kind: 'code', code: clippedCode(setting ?? '') };
  }
  const names: string[] = [];
  for (const element of array.elements.slice(0, CONFIG_OPTIONS_LIMITS.pluginsMax)) {
    if (!ts.isCallExpression(element)) {
      return { kind: 'code', code: clippedCode(setting ?? '') };
    }
    names.push(element.expression.getText(tree.source).slice(0, CONFIG_OPTIONS_LIMITS.valueCharsMax));
  }
  return { kind: 'list', names };
}

export function describeConfig(config: SiteConfig): ConfigOptionsState {
  const integrations = integrationsOf(config.tree);
  const state: ConfigOptionsState = {
    revision: siteRevision(config),
    configFile: config.configFile,
    block: blockOf(config),
    astroVersion: config.astroVersion,
    // Without a config every option is Astro's own default.
    options: config.configFile === undefined ? [] : optionViews(config.tree),
    integrations: integrations.integrations,
    integrationsByCode: integrations.byCode,
    output: readOnlyText(config.tree, 'output'),
    adapter: adapterOf(config.tree),
    plugins: pluginsOf(config.tree),
    envNames: envNamesOf(config.tree),
    envSchema: envSchemaOf(config.tree),
    validateSecrets: validateSecretsOf(config.tree),
  };
  assert(state.block !== undefined || state.configFile !== undefined, 'A screen that may write has a config to write');
  assert(state.options.length <= CONFIG_OPTIONS.length, 'The views are bounded by the catalog');
  return state;
}
