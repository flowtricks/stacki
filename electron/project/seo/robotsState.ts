// How a project makes its robots.txt, worked out from its files. In order of what wins in a build: an
// integration that writes the file after the build copies `public/` (so it replaces a file there), then a file
// in the public folder (Astro skips a route whose file `public/` already has), then an endpoint in
// `src/pages`, then a route an integration adds (EmDash adds one only when the project has none).
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import {
  SITEMAP_DETECTED_MAX,
  type RobotsReadOnly,
  type RobotsView,
  type SeoNote,
  type SeoSetup,
  type SeoSource,
  type SitemapDetection,
  type SitemapOrigin,
} from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { hasControlCharacter } from '../../../shared/properties/seo/seoValues';
import { literalOf } from '../astroConfig/configAst';
import { readRobotsRoute, routeOutput } from './robotsRoute';
import { builtFile, makerFiles, outsideSources, siteUrl, type SiteModel } from './siteModel';
import { projectText, readProjectFile } from './seoFiles';
import type { SitemapDescription } from './sitemapState';

export interface RobotsDescription {
  readonly view: RobotsView;
  readonly sources: readonly SeoSource[];
  readonly notes: readonly SeoNote[];
  readonly setups: readonly SeoSetup[];
  /** Project files the code view may show, the active source first. */
  readonly codeFiles: readonly string[];
  /** The file a visual change writes: a plain robots.txt, or an endpoint whose code Stacki can edit. */
  readonly dataFile: string | undefined;
  /** The file a visual change writes is code (a recognised endpoint): writing it needs code permission. */
  readonly dataIsCode: boolean;
}

const ENDPOINT = /\/robots\.txt\.(?:ts|js|mts|mjs)$/;
const ROBOTS_PACKAGE = /robots/i;

function strings(value: unknown): readonly string[] {
  if (typeof value === 'string') {
    return [value];
  }
  return Array.isArray(value) ? value.flatMap((item: unknown) => (typeof item === 'string' ? [item] : [])) : [];
}

// What astro-robots-txt 1.x writes for these options (its get-robots-txt-content): used only when every
// option is plain data, so the preview is the file the build makes.
export function astroRobotsTxtContent(options: Readonly<Record<string, unknown>>, siteHref: string, site: string): string {
  const line = (name: string, value: string): string => {
    const written = name === 'Allow' || name === 'Disallow' ? encodeURI(value) : value;
    return `${name}:${written.length > 0 ? ` ${written}` : ''}\n`;
  };
  const policies: readonly unknown[] = Array.isArray(options['policy']) ? options['policy'] : [{ userAgent: '*', allow: '/' }];
  let content = '';
  for (const [index, entry] of policies.entries()) {
    const policy = toRecord(entry) ?? {};
    const rules = (key: string, name: string): string =>
      (typeof policy[key] === 'string' ? [policy[key]] : Array.isArray(policy[key]) ? policy[key] : [])
        .flatMap((each: unknown) => (typeof each === 'string' ? [line(name, each)] : []))
        .join('');
    content += `${index === 0 ? '' : '\n'}${line('User-agent', String(policy['userAgent']))}`;
    content += rules('disallow', 'Disallow') + rules('allow', 'Allow');
    if (typeof policy['crawlDelay'] === 'number' && policy['crawlDelay'] !== 0) {
      content += line('Crawl-delay', String(policy['crawlDelay']));
    }
    content += rules('cleanParam', 'Clean-param');
  }
  const baseName = typeof options['sitemapBaseFileName'] === 'string' ? options['sitemapBaseFileName'] : 'sitemap-index';
  const sitemap = options['sitemap'] ?? true;
  const sitemaps = sitemap === false || sitemap === '' ? [] : sitemap === true ? [`${siteHref.replace(/\/?$/, '/')}${baseName}.xml`] : strings(sitemap);
  content += sitemaps.map((url) => line('Sitemap', url)).join('');
  if (options['host'] === true) {
    content += line('Host', new URL(site).hostname);
  } else if (typeof options['host'] === 'string' && options['host'] !== '') {
    content += line('Host', options['host']);
  }
  return content;
}

function integrationText(model: SiteModel, name: string): string | undefined {
  const call = model.integrations.find((each) => each.module === name);
  if (name !== 'astro-robots-txt' || call === undefined || !call.direct || model.site === undefined) {
    return undefined;
  }
  const [argument] = call.call.arguments;
  const literal = argument === undefined ? { value: {} } : literalOf(argument);
  const options = literal === undefined ? undefined : toRecord(literal.value);
  if (options === undefined) {
    return undefined;
  }
  const text = astroRobotsTxtContent(options, new URL(model.base, model.site).href, model.site);
  return hasControlCharacter(text.replaceAll('\n', '')) ? undefined : text;
}

function readOnlyOf(source: SeoSource): RobotsReadOnly {
  switch (source.kind) {
    case 'endpoint':
      return 'route-code';
    case 'integration':
      return 'integration';
    case 'emdash':
      return 'emdash';
    case 'public-file':
    case 'build-script':
    case 'redirect':
      return 'other';
    default: {
      const exhaustive: never = source.kind;
      return exhaustive;
    }
  }
}

function generated(model: SiteModel, text: string | undefined, readOnly: RobotsReadOnly): RobotsView {
  if (text !== undefined) {
    return { kind: 'generated', text, from: 'config', readOnly };
  }
  const built = builtFile(model, 'robots.txt');
  return { kind: 'generated', text: built, from: built === undefined ? 'none' : 'last-build', readOnly };
}

// An endpoint in the recognised shape is edited in place; its view is exactly what it serves.
function routeView(model: SiteModel, file: string): RobotsView | undefined {
  const source = projectText(model.root, file);
  const route = source === undefined ? undefined : readRobotsRoute(source);
  if (route === undefined) {
    return undefined;
  }
  const text = routeOutput(route, model.site);
  assert(text.length <= SEO_LIMITS.fileCharsMax, 'A route serves a bounded file');
  return { kind: 'file', file, text, editing: 'route', line: route.line };
}

function environmentFiles(model: SiteModel, endpoint: string | undefined): readonly string[] {
  const variant = /(^|\/)robots[.-](?!txt$)[\w-]+(\.txt)?$/i;
  const files = model.publicFiles.filter((file) => variant.test(file));
  const source = endpoint === undefined ? undefined : projectText(model.root, endpoint);
  return source !== undefined && /import\.meta\.env|process\.env/.test(source) && endpoint !== undefined ? [...files, endpoint] : files;
}

function robotsNotes(model: SiteModel, sources: readonly SeoSource[], endpoint: string | undefined): readonly SeoNote[] {
  const notes: SeoNote[] = [];
  const [active, ...rest] = sources;
  const rivals = rest.filter((source) => source.kind !== 'redirect' || active !== undefined);
  if (active !== undefined && rivals.length > 0) {
    notes.push({ code: 'conflict', detail: rivals.map((source) => source.file ?? source.name).join(', ') });
  }
  if (model.base !== '/') {
    notes.push({ code: 'base-path', detail: model.base });
  }
  const cloudflare =
    model.dependencies.has('@astrojs/cloudflare') ||
    ['wrangler.jsonc', 'wrangler.json', 'wrangler.toml'].some((file) => readProjectFile(model.root, file).kind !== 'missing');
  if (cloudflare) {
    notes.push({ code: 'cloudflare', detail: '' });
  }
  const environments = environmentFiles(model, endpoint);
  if (environments.length > 0) {
    notes.push({ code: 'environments', detail: environments.slice(0, 5).join(', ') });
  }
  if (model.configFile !== undefined && model.tree === undefined) {
    notes.push({ code: 'config-unreadable', detail: model.configFile });
  }
  return notes;
}

export function describeRobots(model: SiteModel): RobotsDescription {
  const publicFile = `${model.publicDirectory}/robots.txt`;
  const hasPublic = model.publicFiles.includes(publicFile);
  const endpoint = model.pageFiles.find((file) => ENDPOINT.test(file) && file === `${model.sourceDirectory}/pages/${file.split('/').pop() ?? ''}`);
  const integrations = [...new Set(model.integrations.map((each) => each.module).filter((module) => ROBOTS_PACKAGE.test(module)))];
  const sources: SeoSource[] = integrations.map((name) => ({ kind: 'integration', file: model.configFile, name }));
  if (hasPublic) {
    sources.push({ kind: 'public-file', file: publicFile, name: '' });
  }
  if (endpoint !== undefined) {
    sources.push({ kind: 'endpoint', file: endpoint, name: '' });
  }
  if (model.integrations.some((each) => each.module === 'emdash/astro') && endpoint === undefined) {
    sources.push({ kind: 'emdash', file: undefined, name: 'emdash' });
  }
  sources.push(...outsideSources(model, 'robots'));
  const notes = [...robotsNotes(model, sources, endpoint)];
  for (const name of model.dependencies) {
    if (ROBOTS_PACKAGE.test(name) && !integrations.includes(name)) {
      notes.push({ code: 'not-enabled', detail: name });
    }
  }
  const codeFiles = makerFiles(sources);
  const base = { sources, notes, codeFiles };
  const active = sources[0];
  if (active === undefined) {
    return { ...base, view: { kind: 'none' }, setups: ['robots-file'], dataFile: undefined, dataIsCode: false };
  }
  if (active.kind === 'public-file') {
    const read = readProjectFile(model.root, publicFile);
    const view: RobotsView =
      read.kind === 'text' ? { kind: 'file', file: publicFile, text: read.text, editing: 'plain', line: undefined } : { kind: 'unreadable', file: publicFile };
    return { ...base, view, setups: [], dataFile: read.kind === 'text' ? publicFile : undefined, dataIsCode: false };
  }
  const route = active.kind === 'endpoint' && active.file !== undefined ? routeView(model, active.file) : undefined;
  if (route !== undefined && active.file !== undefined) {
    return { ...base, view: route, setups: [], dataFile: active.file, dataIsCode: true };
  }
  const text = active.kind === 'integration' ? integrationText(model, active.name) : undefined;
  return { ...base, view: generated(model, text, readOnlyOf(active)), setups: [], dataFile: undefined, dataIsCode: false };
}

/**
 * The site's own sitemap as robots.txt's Sitemap section offers it: what makes it (the sitemap integration first,
 * then a file in public/, then an endpoint under src/pages), the files it serves at the base, and their full
 * addresses when astro.config sets `site` (none without it, which the editor explains).
 */
export function sitemapDetection(model: SiteModel, sitemap: Pick<SitemapDescription, 'integration' | 'dataFiles' | 'served' | 'sources'>): SitemapDetection {
  const files = sitemap.served.slice(0, SITEMAP_DETECTED_MAX);
  if (files.length === 0) {
    return { kind: 'none' };
  }
  const origin: SitemapOrigin =
    sitemap.integration !== undefined ? 'integration' : sitemap.sources.some((source) => source.kind === 'public-file') ? 'file' : 'endpoint';
  const addresses = files.flatMap((file) => siteUrl(model.site, `${model.base === '/' ? '' : model.base}/${file}`) ?? []);
  assert(addresses.length === 0 || addresses.length === files.length, 'sitemapDetection: an address for every file, or none');
  return { kind: 'found', origin, files, addresses };
}
