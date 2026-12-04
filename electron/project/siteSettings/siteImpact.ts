// What a change to how the site's addresses are made affects, found by reading files, never by running them:
// a few page addresses before and after, files that write the old site address out in full, files that link
// from `/` and would miss a new base path, and whether a sitemap or robots.txt takes the address from config.
// Links a page builds with code cannot be checked; the screen says so in a tip.
import { assert } from '../../../shared/core/assert';
import type { SiteChange, SiteImpact } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { SITE_SETTINGS_LIMITS } from '../../../shared/properties/siteSettings/siteSettingsLimits';
import { readConfigTree } from '../astroConfig/configAst';
import { addressPath, basePath, readSiteModel, siteUrl, type SiteModel } from '../seo/siteModel';
import { projectText } from '../seo/seoFiles';
import { fieldViews, type SiteConfig } from './siteSettingsState';

interface Addresses {
  readonly site: string | undefined;
  readonly base: string;
  readonly slash: boolean;
}

const ADDRESS_FIELDS: ReadonlySet<SiteChange['field']> = new Set(['site', 'base', 'trailingSlash', 'buildFormat']);
const LINKING_FILE = /\.(astro|md|mdx|html|[cm]?[jt]sx?)$/i;
// `href="/x"` and `src="/x"` written plainly, the links a new base path leaves behind.
const ROOT_LINK = /\b(?:href|src|action)\s*=\s*["']\/(?!\/)/;

function stringValue(views: ReturnType<typeof fieldViews>, field: SiteChange['field']): string | undefined {
  const view = views.find((each) => each.field === field);
  return view?.state === 'value' && typeof view.value === 'string' ? view.value : undefined;
}

// What a set of settings makes of addresses, as Astro 7 builds them: an ending slash under `always`, or under
// `ignore` with directory output.
function addressesOf(views: ReturnType<typeof fieldViews>): Addresses {
  const trailing = stringValue(views, 'trailingSlash') ?? 'ignore';
  const format = stringValue(views, 'buildFormat') ?? 'directory';
  return {
    site: stringValue(views, 'site'),
    base: basePath(stringValue(views, 'base')),
    slash: trailing === 'always' || (trailing === 'ignore' && format === 'directory'),
  };
}

function shown(addresses: Addresses, route: string): string {
  const pathname = addressPath(addresses.base, route, { slash: addresses.slash });
  return siteUrl(addresses.site, pathname) ?? pathname;
}

// A page file's route, for the examples: pages only, not endpoints (`robots.txt.ts`), error pages or dynamic routes.
function routeOf(model: SiteModel, file: string): string | undefined {
  const folder = `${model.sourceDirectory}/pages/`;
  if (!file.startsWith(folder) || !/\.(astro|md|mdx|html)$/i.test(file)) {
    return undefined;
  }
  const bare = file.slice(folder.length).replace(/\.(astro|md|mdx|html)$/i, '');
  const parts = bare.split('/');
  if (bare.includes('[') || bare.includes('.') || parts.some((part) => part.startsWith('_')) || /^(404|500)$/.test(parts.at(-1) ?? '')) {
    return undefined;
  }
  return bare === 'index' ? '' : bare.replace(/\/index$/, '');
}

export function siteImpact(config: SiteConfig, plannedText: string, changes: readonly SiteChange[]): SiteImpact {
  assert(changes.length > 0, 'An impact is of a change');
  if (!changes.some((change) => ADDRESS_FIELDS.has(change.field))) {
    return { examples: [], files: [], filesMore: 0, searchFiles: false };
  }
  const model = readSiteModel(config.root);
  const before = addressesOf(fieldViews(config.tree));
  const after = addressesOf(fieldViews(readConfigTree(plannedText)));
  const routes = [...new Set(model.pageFiles.flatMap((file) => routeOf(model, file) ?? []))].sort((first, second) => first.length - second.length);
  const examples = routes.slice(0, SITE_SETTINGS_LIMITS.examplesMax).map((route) => ({ before: shown(before, route), after: shown(after, route) }));
  const files: { file: string; reason: 'site-address' | 'root-link' }[] = [];
  let filesMore = 0;
  const siteChanged = before.site !== undefined && before.site !== after.site;
  const baseChanged = before.base !== after.base;
  // Every page and public file is read: a project of any size (AGENTS.md rule 11).
  const candidates = [...model.pageFiles, ...model.publicFiles];
  if (siteChanged || baseChanged) {
    const oldHost = before.site?.replace(/\/+$/, '');
    for (const file of candidates) {
      if (!LINKING_FILE.test(file) && !(siteChanged && /\.(txt|xml|json)$/i.test(file))) {
        continue;
      }
      const text = projectText(config.root, file);
      if (text === undefined) {
        continue;
      }
      const reason =
        siteChanged && oldHost !== undefined && text.includes(oldHost) ? 'site-address' : baseChanged && ROOT_LINK.test(text) ? 'root-link' : undefined;
      if (reason === undefined) {
        continue;
      }
      if (files.length < SITE_SETTINGS_LIMITS.affectedFilesMax) {
        files.push({ file, reason });
      } else {
        filesMore += 1;
      }
    }
  }
  const searchFiles =
    (siteChanged || baseChanged || before.site !== after.site) &&
    (model.dependencies.has('@astrojs/sitemap') || model.dependencies.has('astro-robots-txt') || model.publicFiles.some((file) => /\/robots\.txt$/.test(file)));
  return { examples, files, filesMore, searchFiles };
}
