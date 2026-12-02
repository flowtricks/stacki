// Setting a file up from nothing, each on an explicit click and following the project's own folders and
// config. Creating a public file is data. Adding the sitemap integration or letting Stacki manage it changes
// astro.config, and installing the package changes package.json and the lockfile: those need code permission,
// are planned in full before anything runs, and are put back if they cannot finish.
import { err, ok, type Result } from '../../../shared/core/result';
import type { SeoError, SeoSetupRequest } from '../../../shared/properties/seo/seoContract';
import { starterRobots } from '../../../shared/properties/seo/robots/robotsEdits';
import { EMPTY_SITEMAP_SETTINGS, parseSitemapSettings, printSitemapSettings } from '../../../shared/properties/seo/sitemap/sitemapRules';
import { starterSitemap } from '../../../shared/properties/seo/sitemap/sitemapXml';
import { addSitemapIntegration, connectSitemap, newSitemapConfig } from './sitemapConfigEdit';
import { defaultSettingsFile } from './sitemapState';
import { SITEMAP_PACKAGE } from './sitemapOptions';
import { siteUrl, type SiteModel } from './siteModel';
import type { SeoFileChange } from './seoFiles';
import type { SeoFilePort } from './seoStore';

export interface SeoSetupPlan {
  readonly changes: readonly SeoFileChange[];
  /** The package the step needs that package.json does not list. */
  readonly install: string | undefined;
}

type Planned = Result<SeoSetupPlan, SeoError>;

const refused = (code: SeoError['code']): Planned => err({ code });

async function created(port: SeoFilePort, file: string, text: string): Promise<Planned> {
  return (await port.read(file)) === undefined ? ok({ changes: [{ file, before: undefined, after: text }], install: undefined }) : refused('exists');
}

// The settings file the managed config imports: made empty, or kept when one is already there and readable.
async function settingsStep(port: SeoFilePort, file: string): Promise<Result<readonly SeoFileChange[], SeoError>> {
  const before = await port.read(file);
  if (before === undefined) {
    return ok([{ file, before, after: printSitemapSettings(undefined, EMPTY_SITEMAP_SETTINGS) }]);
  }
  try {
    parseSitemapSettings(before);
  } catch {
    return err({ code: 'unreadable' });
  }
  return ok([]);
}

const languageOf = (file: string): 'typescript' | 'javascript' => (/\.m?ts$/.test(file) ? 'typescript' : 'javascript');

export async function connectStep(port: SeoFilePort, model: SiteModel, config: string, from: { before: string | undefined; text: string }): Promise<Planned> {
  // A CommonJS config cannot use `import`.
  if (config.endsWith('.cjs')) {
    return refused('unusual-config');
  }
  const settings = defaultSettingsFile(model);
  const after = connectSitemap(from.text, { specifier: `./${settings}`, language: languageOf(config) });
  if (after === undefined || after === from.before) {
    return refused('unusual-config');
  }
  const uses = after.includes('sitemap.settings.json');
  const data = uses ? await settingsStep(port, settings) : ok<readonly SeoFileChange[]>([]);
  if (!data.ok) {
    return data;
  }
  // The settings file first: the config imports it.
  return ok({ changes: [...data.value, { file: config, before: from.before, after }], install: undefined });
}

async function installStep(port: SeoFilePort, model: SiteModel, site: string | undefined): Promise<Planned> {
  const address = model.site ?? site;
  if (address === undefined && model.siteSetting !== 'code') {
    return refused('site-required');
  }
  const install = model.dependencies.has(SITEMAP_PACKAGE) ? undefined : SITEMAP_PACKAGE;
  const config = model.configFile ?? 'astro.config.mjs';
  const before = await port.read(config);
  if (before === undefined && model.configFile !== undefined) {
    return refused('unreadable');
  }
  const added = before === undefined ? newSitemapConfig(address ?? '') : addSitemapIntegration(before, address);
  if (added === undefined) {
    return refused('unusual-config');
  }
  const connected = await connectStep(port, model, config, { before, text: added });
  return connected.ok ? ok({ changes: connected.value.changes, install }) : connected;
}

export async function planSetup(port: SeoFilePort, model: SiteModel, request: SeoSetupRequest, sitemaps: readonly string[]): Promise<Planned> {
  switch (request.setup) {
    case 'robots-file':
      return created(port, `${model.publicDirectory}/robots.txt`, starterRobots(sitemaps[0]));
    case 'sitemap-file': {
      const site = model.site ?? request.site;
      if (site === undefined) {
        return refused('site-required');
      }
      const urls = model.pages.flatMap((page) => (page.kind === 'page' ? (siteUrl(site, page.path) ?? []) : []));
      return created(port, `${model.publicDirectory}/sitemap.xml`, starterSitemap(urls));
    }
    case 'sitemap-install':
      return installStep(port, model, request.site);
    case 'sitemap-connect': {
      const config = model.configFile;
      const before = config === undefined ? undefined : await port.read(config);
      return config === undefined || before === undefined ? refused('not-found') : connectStep(port, model, config, { before, text: before });
    }
    default: {
      const exhaustive: never = request.setup;
      return exhaustive;
    }
  }
}
