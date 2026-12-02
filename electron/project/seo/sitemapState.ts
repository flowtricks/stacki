// How a project makes its sitemap, worked out from its files. A generated one (an integration writes after the
// build copies `public/`, replacing a file of the same name) comes first, then static XML in the public folder
// (which wins over a route with the same name), then endpoints in `src/pages`, then routes an integration adds.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import type { IntegrationView, LastBuild, SeoNote, SeoSetup, SeoSource, SitemapHiding, SitemapView } from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { EMPTY_SITEMAP_SETTINGS, parseSitemapSettings, type SitemapSettings } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { parseSitemapFile } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { effectiveProperty } from '../astroConfig/configAst';
import { projectText } from './seoFiles';
import { importedSettingsFile, SETTINGS_FILE_NAME } from './sitemapManaged';
import { readSitemapOptions, SITEMAP_PACKAGE, sitemapIntegration, type SitemapIntegration, type SitemapOptions } from './sitemapOptions';
import { findHideList, type HideList } from './sitemapHideList';
import { previewSitemap } from './sitemapPreview';
import { builtFile, makerFiles, outsideSources, servedPath, siteUrl, type SiteModel } from './siteModel';

export interface SitemapDescription {
  readonly view: SitemapView;
  readonly sources: readonly SeoSource[];
  readonly notes: readonly SeoNote[];
  readonly setups: readonly SeoSetup[];
  readonly codeFiles: readonly string[];
  /** The data files a visual change may write: static sitemaps and Stacki's settings file. */
  readonly dataFiles: readonly string[];
  /** Where the managed settings are, when the site uses them. */
  readonly settingsFile: string | undefined;
  /** The list of paths the site's own filter reads, when it is one Stacki recognises (sitemapHideList.ts). */
  readonly hideList: HideList | undefined;
  readonly integration: SitemapIntegration | undefined;
  readonly options: SitemapOptions | undefined;
  readonly lastBuild: LastBuild | undefined;
  /** The sitemap files the site serves, by name, for robots.txt to link. */
  readonly served: readonly string[];
}

const ENDPOINT = /(?:^|\/)(?:[^/]*sitemap[^/]*\.xml|sitemap\/[^/]+\.xml)\.(?:ts|js|mts|mjs|astro)$/i;
const DYNAMIC_XML = /\[[^\]/]+\]\.xml\.(?:ts|js|mts|mjs)$/i;
const SITEMAP_PACKAGE_NAME = /sitemap/i;
const KEEPS_LIST: ReadonlySet<string> = new Set(['lastmod', 'entryLimit', 'customSitemaps', 'chunks']);
const PREFERRED = ['sitemap-index.xml', 'sitemap_index.xml', 'sitemap.xml'];

function staticSitemaps(model: SiteModel): readonly string[] {
  const candidates = model.publicFiles.filter((file) => file.toLowerCase().endsWith('.xml')).slice(0, 200);
  const found = candidates.filter((file) => {
    const head = projectText(model.root, file);
    return head === undefined ? /sitemap/i.test(file) : /<(?:\w+:)?(urlset|sitemapindex)[\s/>]/.test(head);
  });
  const rank = (file: string): number => {
    const at = PREFERRED.indexOf(file.slice(model.publicDirectory.length + 1));
    return at < 0 ? PREFERRED.length : at;
  };
  return found.sort((first, second) => rank(first) - rank(second) || first.localeCompare(second)).slice(0, SEO_LIMITS.sourcesMax - 10);
}

function endpoints(model: SiteModel): readonly string[] {
  return model.pageFiles
    .filter((file) => ENDPOINT.test(file) || (DYNAMIC_XML.test(file) && /urlset|sitemapindex/.test(projectText(model.root, file) ?? '')))
    .slice(0, 8);
}

// The addresses of the last build's sitemap, following its index. What it lists is exact, for that build.
export function readLastBuild(model: SiteModel, served: readonly string[]): LastBuild | undefined {
  const urls: string[] = [];
  const queue = [...served];
  const seen = new Set<string>();
  let found = false;
  for (let index = 0; index < queue.length && index < 60; index += 1) {
    const name = queue[index];
    if (name === undefined || seen.has(name)) {
      continue;
    }
    seen.add(name);
    const text = builtFile(model, name);
    if (text === undefined) {
      continue;
    }
    try {
      const file = parseSitemapFile(text);
      found = true;
      if (file.kind === 'urlset') {
        urls.push(...file.entries.map((entry) => entry.url));
      } else {
        queue.push(...file.entries.map((entry) => entry.url.slice(entry.url.lastIndexOf('/') + 1)));
      }
    } catch {
      continue;
    }
  }
  return found ? { urls: urls.slice(0, SEO_LIMITS.entriesShownMax), total: urls.length } : undefined;
}

function staticView(model: SiteModel, file: string, files: readonly string[]): SitemapView {
  const text = projectText(model.root, file);
  if (text === undefined) {
    return { kind: 'unreadable', file };
  }
  try {
    const parsed = parseSitemapFile(text);
    const entries = parsed.entries.slice(0, SEO_LIMITS.entriesShownMax).map((entry) => ({
      url: entry.url,
      lastmod: entry.values.lastmod,
      changefreq: entry.values.changefreq,
      priority: entry.values.priority,
    }));
    return { kind: 'file', file, root: parsed.kind, entries, total: parsed.entries.length, files };
  } catch {
    return { kind: 'unreadable', file };
  }
}

export function readSettings(model: SiteModel, file: string): SitemapSettings | undefined {
  const text = projectText(model.root, file);
  if (text === undefined) {
    return undefined;
  }
  try {
    return parseSitemapSettings(text);
  } catch {
    return undefined;
  }
}

export function defaultSettingsFile(model: Pick<SiteModel, 'sourceDirectory'>): string {
  return `${model.sourceDirectory}/${SETTINGS_FILE_NAME}`;
}

/** Whether Stacki can add its filter or extra addresses to this config without touching the site's own code. */
export function connectable(integration: SitemapIntegration, options: SitemapOptions): boolean {
  if (integration.via !== SITEMAP_PACKAGE || integration.call === undefined || !integration.call.direct || integration.opaque) {
    return false;
  }
  return options.filter === 'none' || options.customPages.kind === 'unset';
}

function excludeOf(filter: SitemapOptions['filter'], list: HideList | undefined): IntegrationView['exclude'] {
  switch (filter) {
    case 'managed':
      return 'ready';
    case 'none':
      return 'connectable';
    case 'custom':
      return list === undefined ? 'custom' : 'list';
    default: {
      const exhaustive: never = filter;
      return exhaustive;
    }
  }
}

function hidingOf(
  model: SiteModel,
  exclude: IntegrationView['exclude'],
  found: { readonly settings: string | undefined; readonly list: HideList | undefined },
): SitemapHiding {
  switch (exclude) {
    case 'ready':
      return { file: found.settings, list: undefined, readers: [] };
    case 'connectable':
      return { file: model.configFile, list: undefined, readers: [] };
    case 'list':
      assert(found.list !== undefined, 'A list filter has its list');
      return { file: found.list.file, list: found.list.name, readers: found.list.readers };
    case 'custom':
      return { file: undefined, list: undefined, readers: [] };
    default: {
      const exhaustive: never = exclude;
      return exhaustive;
    }
  }
}

/** The list a recognised filter reads: only for a plain, certain `sitemap({ filter })` call. */
function hideListOf(model: SiteModel, integration: SitemapIntegration, options: SitemapOptions): HideList | undefined {
  const tree = model.tree;
  const object = integration.options;
  if (options.filter !== 'custom' || tree === undefined || object === undefined || model.configFile === undefined || integration.call?.direct !== true) {
    return undefined;
  }
  const found = effectiveProperty(tree, object, 'filter');
  if (found.kind !== 'property' || !ts.isPropertyAssignment(found.property)) {
    return undefined;
  }
  return findHideList({ root: model.root, configFile: model.configFile, tree, filter: found.property.initializer, sourceDirectory: model.sourceDirectory });
}

function integrationView(
  model: SiteModel,
  options: SitemapOptions,
  found: { readonly settings: string | undefined; readonly list: HideList | undefined },
): IntegrationView {
  const settingsFile = found.settings;
  const stored = settingsFile === undefined ? undefined : readSettings(model, settingsFile);
  const settings = stored ?? EMPTY_SITEMAP_SETTINGS;
  // A settings file that cannot be read makes the managed parts the site's own until someone repairs it.
  const broken = settingsFile !== undefined && stored === undefined;
  const filter = broken && options.filter === 'managed' ? 'custom' : options.filter;
  const pages = options.customPages;
  const extra = pages.kind === 'managed' ? (broken ? 'code' : 'settings') : pages.kind === 'literal' ? 'config' : pages.kind === 'unset' ? 'none' : 'code';
  const extraUrls = pages.kind === 'literal' ? pages.urls : extra === 'settings' ? settings.extraUrls : [];
  const exclude = excludeOf(filter, found.list);
  const rules = filter === 'managed' ? settings.exclude : (found.list?.entries ?? []);
  const preview = previewSitemap(model, { filter: exclude === 'list' ? 'list' : filter, rules, extraUrls });
  // Options such as `lastmod` change what an entry says, not which addresses are listed.
  const changesList = options.custom.some((name) => !KEEPS_LIST.has(name));
  const addressed = model.site !== undefined && !model.addressesByCode;
  const exact = filter !== 'custom' && extra !== 'code' && !changesList && addressed && preview.every((row) => row.from !== 'dynamic');
  return {
    kind: 'integration',
    exclude,
    rules,
    hiding: hidingOf(model, exclude, found),
    extra,
    extraUrls,
    changefreq: options.changefreq,
    priority: options.priority,
    custom: options.custom,
    address: siteUrl(model.site, servedPath(model, `${options.filenameBase}-index.xml`)),
    preview,
    accuracy: exact ? 'exact' : 'estimate',
  };
}

interface Found {
  readonly integration: SitemapIntegration | undefined;
  readonly statics: readonly string[];
  readonly routes: readonly string[];
  readonly sources: readonly SeoSource[];
}

function findSources(model: SiteModel): Found {
  const integration = sitemapIntegration(model);
  const others = [
    ...new Set(model.integrations.map((each) => each.module).filter((module) => SITEMAP_PACKAGE_NAME.test(module) && module !== integration?.via)),
  ];
  const statics = staticSitemaps(model);
  const routes = endpoints(model);
  const sources: SeoSource[] = [];
  if (integration !== undefined) {
    sources.push({ kind: 'integration', file: model.configFile, name: integration.via });
  }
  sources.push(...others.map((name): SeoSource => ({ kind: 'integration', file: model.configFile, name })));
  sources.push(...statics.map((file): SeoSource => ({ kind: 'public-file', file, name: '' })));
  sources.push(...routes.map((file): SeoSource => ({ kind: 'endpoint', file, name: '' })));
  if (model.integrations.some((each) => each.module === 'emdash/astro') && !routes.some((file) => file.endsWith('pages/sitemap.xml.ts'))) {
    sources.push({ kind: 'emdash', file: undefined, name: 'emdash' });
  }
  sources.push(...outsideSources(model, 'sitemap'));
  return { integration, statics, routes, sources: sources.slice(0, SEO_LIMITS.sourcesMax) };
}

function sitemapNotes(model: SiteModel, found: Found, options: SitemapOptions | undefined): readonly SeoNote[] {
  const notes: SeoNote[] = [];
  const makers = found.sources.filter((source) => source.kind !== 'redirect');
  // An index and the files it names are one sitemap, so several static files alone are not a conflict.
  const kinds = new Set(makers.map((source) => (source.kind === 'public-file' ? 'public' : `${source.kind}:${source.name}:${source.file ?? ''}`)));
  if (kinds.size > 1) {
    notes.push({
      code: 'conflict',
      detail: makers
        .slice(1)
        .map((source) => source.file ?? source.name)
        .join(', '),
    });
  }
  if (found.integration !== undefined && model.site === undefined) {
    notes.push({ code: model.siteSetting === 'code' ? 'site-computed' : 'site-missing', detail: '' });
  }
  if (found.integration !== undefined && found.integration.via === SITEMAP_PACKAGE && !model.dependencies.has(SITEMAP_PACKAGE)) {
    notes.push({ code: 'not-installed', detail: SITEMAP_PACKAGE });
  }
  if (model.dependencies.has(SITEMAP_PACKAGE) && found.integration === undefined && options === undefined) {
    notes.push({ code: 'not-enabled', detail: SITEMAP_PACKAGE });
  }
  if (model.configFile !== undefined && model.tree === undefined) {
    notes.push({ code: 'config-unreadable', detail: model.configFile });
  }
  return notes;
}

function sitemapSetups(model: SiteModel, found: Found, options: SitemapOptions | undefined): readonly SeoSetup[] {
  if (found.integration !== undefined) {
    return options !== undefined && connectable(found.integration, options) ? ['sitemap-connect'] : [];
  }
  const nothing = found.sources.every((source) => source.kind === 'redirect' || source.kind === 'build-script');
  if (!nothing) {
    return [];
  }
  const configEditable = model.configFile === undefined || model.tree?.options !== undefined;
  return configEditable ? ['sitemap-install', 'sitemap-file'] : ['sitemap-file'];
}

export function describeSitemap(model: SiteModel, chosen: string | undefined): SitemapDescription {
  const found = findSources(model);
  const { integration, statics, sources } = found;
  const official = integration !== undefined;
  const options = integration === undefined ? undefined : readSitemapOptions(model, integration);
  const managed = options !== undefined && (options.filter === 'managed' || options.customPages.kind === 'managed');
  const settingsFile = managed && model.tree !== undefined ? importedSettingsFile(model.tree) : undefined;
  const hideList = integration === undefined || options === undefined ? undefined : hideListOf(model, integration, options);
  const served =
    integration !== undefined
      ? [`${options?.filenameBase ?? 'sitemap'}-index.xml`]
      : statics.length > 0
        ? statics.map((file) => file.slice(model.publicDirectory.length + 1))
        : found.routes
            .map((file) => file.slice(`${model.sourceDirectory}/pages/`.length).replace(/\.(ts|js|mts|mjs|astro)$/i, ''))
            .filter((name) => !name.includes('['));
  const chosenStatic = chosen !== undefined && statics.includes(chosen) ? chosen : undefined;
  const active = sources.find((source) => source.kind !== 'redirect' && source.kind !== 'build-script') ?? sources[0];
  let view: SitemapView;
  if (chosenStatic !== undefined) {
    view = staticView(model, chosenStatic, statics);
  } else if (official && options !== undefined) {
    view = integrationView(model, options, { settings: settingsFile, list: hideList });
  } else if (active === undefined) {
    view = { kind: 'none' };
  } else if (active.kind === 'public-file' && active.file !== undefined) {
    view = staticView(model, active.file, statics);
  } else {
    view = { kind: 'generated' };
  }
  const codeFiles = [
    ...(chosenStatic === undefined ? [] : [chosenStatic]),
    ...(view.kind === 'file' || view.kind === 'unreadable' ? [view.file] : []),
    ...(view.kind === 'integration' || view.kind === 'generated' ? makerFiles(sources) : []),
    ...(settingsFile === undefined ? [] : [settingsFile]),
    ...makerFiles(sources),
    // A list the filter reads is what a hide writes, so a change to it must change the revision too.
    ...(hideList === undefined ? [] : [hideList.file, hideList.helperFile]),
  ];
  return {
    view,
    sources,
    notes: sitemapNotes(model, found, options),
    setups: sitemapSetups(model, found, options),
    codeFiles: [...new Set(codeFiles)].slice(0, SEO_LIMITS.sourcesMax),
    dataFiles: [...statics, ...(settingsFile === undefined ? [] : [settingsFile])],
    settingsFile,
    hideList,
    integration,
    options,
    lastBuild: readLastBuild(model, served),
    served,
  };
}
