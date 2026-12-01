// The options of `sitemap({...})` in astro.config, read as far as they are plain data. Anything else is
// reported as the site's own code, which the editor shows read-only and never rewrites.
import ts from 'typescript';
import type { OptionValue } from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { CHANGE_FREQUENCIES, type ChangeFrequency } from '../../../shared/properties/seo/sitemap/sitemapEdits';
import { effectiveProperty, hasSpread, literalOf, propertyName, settingOf, type ConfigTree, type IntegrationCall } from '../astroConfig/configAst';
import { isManagedExtra, isManagedFilter } from './sitemapManaged';
import type { SiteModel } from './siteModel';

export const SITEMAP_PACKAGE = '@astrojs/sitemap';
const STARLIGHT_PACKAGE = '@astrojs/starlight';
const SITEMAP_EXTENSION = '@inox-tools/sitemap-ext';

export interface SitemapIntegration {
  /** The package the config calls, or the one that adds the sitemap itself. */
  readonly via: string;
  /** The `sitemap(...)` call; undefined when another integration adds it (Starlight). */
  readonly call: IntegrationCall | undefined;
  /** Its options object; undefined when there is none or it is built by code. */
  readonly options: ts.ObjectLiteralExpression | undefined;
  /** The whole argument is code (a variable, a call): nothing in it can be read. */
  readonly opaque: boolean;
}

/** The generated sitemap this project switches on, if any. */
export function sitemapIntegration(model: SiteModel): SitemapIntegration | undefined {
  const call = model.integrations.find((each) => each.module === SITEMAP_PACKAGE) ?? model.integrations.find((each) => each.module === SITEMAP_EXTENSION);
  if (call !== undefined) {
    const [argument] = call.call.arguments;
    const options = argument !== undefined && ts.isObjectLiteralExpression(argument) ? argument : undefined;
    return { via: call.module, call, options, opaque: argument !== undefined && options === undefined };
  }
  // Starlight adds @astrojs/sitemap itself when the project does not.
  return model.integrations.some((each) => each.module === STARLIGHT_PACKAGE)
    ? { via: STARLIGHT_PACKAGE, call: undefined, options: undefined, opaque: true }
    : undefined;
}

export interface SitemapOptions {
  /** `none`: no filter is written. `managed`: Stacki's settings file decides. `custom`: the site's code does. */
  readonly filter: 'none' | 'managed' | 'custom';
  readonly customPages:
    { readonly kind: 'unset' } | { readonly kind: 'managed' } | { readonly kind: 'literal'; readonly urls: readonly string[] } | { readonly kind: 'code' };
  readonly changefreq: OptionValue<ChangeFrequency>;
  readonly priority: OptionValue<number>;
  readonly filenameBase: string;
  /** The names of options that change the list or its entries by code, or by rules a build alone applies. */
  readonly custom: readonly string[];
}

// Options whose effect on the list cannot be worked out without building.
const BUILD_ONLY = ['serialize', 'chunks', 'i18n', 'customSitemaps', 'lastmod', 'entryLimit', 'canonicalURL'] as const;

type OptionsOf = { readonly tree: ConfigTree | undefined; readonly options: ts.ObjectLiteralExpression };

function frequencyOption({ tree, options }: OptionsOf): OptionValue<ChangeFrequency> {
  const setting = settingOf(tree, options, 'changefreq');
  if (setting.kind !== 'value') {
    return { kind: setting.kind };
  }
  const found = CHANGE_FREQUENCIES.find((each) => each === setting.value);
  return found === undefined ? { kind: 'code' } : { kind: 'value', value: found };
}

function priorityOption({ tree, options }: OptionsOf): OptionValue<number> {
  const setting = settingOf(tree, options, 'priority');
  if (setting.kind !== 'value') {
    return { kind: setting.kind };
  }
  const value = setting.value;
  return typeof value === 'number' && value >= 0 && value <= 1 ? { kind: 'value', value } : { kind: 'code' };
}

function customPagesOption(model: SiteModel, options: ts.ObjectLiteralExpression): SitemapOptions['customPages'] {
  const found = model.tree === undefined ? { kind: 'code' as const } : effectiveProperty(model.tree, options, 'customPages');
  if (found.kind !== 'property') {
    return { kind: found.kind };
  }
  const property = found.property;
  if (!ts.isPropertyAssignment(property)) {
    return { kind: 'code' };
  }
  if (model.tree !== undefined && isManagedExtra(model.tree, property.initializer)) {
    return { kind: 'managed' };
  }
  const literal = literalOf(property.initializer);
  const values = literal?.value;
  if (!Array.isArray(values) || values.length > SEO_LIMITS.rulesMax) {
    return { kind: 'code' };
  }
  const urls = values.flatMap((value: unknown) => (typeof value === 'string' ? [value] : []));
  return urls.length === values.length ? { kind: 'literal', urls } : { kind: 'code' };
}

export function readSitemapOptions(model: SiteModel, integration: SitemapIntegration): SitemapOptions {
  const { options, opaque, via } = integration;
  if (opaque || (options === undefined && integration.call === undefined)) {
    // Starlight's own settings (its languages) are not written in the config as sitemap options.
    return {
      filter: 'custom',
      customPages: { kind: 'code' },
      changefreq: { kind: 'code' },
      priority: { kind: 'code' },
      filenameBase: 'sitemap',
      custom: [via],
    };
  }
  if (options === undefined) {
    return {
      filter: 'none',
      customPages: { kind: 'unset' },
      changefreq: { kind: 'unset' },
      priority: { kind: 'unset' },
      filenameBase: 'sitemap',
      custom: [],
    };
  }
  const tree = model.tree;
  const found = tree === undefined ? { kind: 'code' as const } : effectiveProperty(tree, options, 'filter');
  // A call behind a condition, or in an array that later code replaces, may not be what runs.
  const certain = integration.call?.direct === true;
  let filter: SitemapOptions['filter'] = found.kind === 'unset' && !hasSpread(options) ? 'none' : 'custom';
  if (found.kind === 'property' && tree !== undefined) {
    const managed = ts.isPropertyAssignment(found.property) && isManagedFilter(tree, found.property.initializer);
    filter = managed ? 'managed' : 'custom';
  }
  const plain: OptionsOf = { tree, options };
  const named = options.properties.map(propertyName);
  const custom = [
    ...BUILD_ONLY.filter((name) => named.includes(name)),
    ...(filter === 'custom' ? ['filter'] : []),
    ...(hasSpread(options) ? ['...'] : []),
    ...(via === SITEMAP_EXTENSION ? [via] : []),
    ...(integration.call?.direct === false ? ['integrations'] : []),
  ];
  const filenameBase = settingOf(tree, options, 'filenameBase');
  return {
    filter: certain ? filter : 'custom',
    customPages: certain ? customPagesOption(model, options) : { kind: 'code' },
    changefreq: certain ? frequencyOption(plain) : { kind: 'code' },
    priority: certain ? priorityOption(plain) : { kind: 'code' },
    filenameBase:
      filenameBase.kind === 'value' && typeof filenameBase.value === 'string' && /^[\w-]+$/.test(filenameBase.value) ? filenameBase.value : 'sitemap',
    custom,
  };
}
