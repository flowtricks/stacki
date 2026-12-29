// What the editors need to know about an Astro project, gathered once per request from its files: where its
// folders are, what its config says about addresses, which integrations it switches on, and its pages. The
// folder rules are the app's own (shared/properties/astroSourceDirectory.ts), so the editors look where the
// rest of the app looks. Nothing here runs project code.
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { ASTRO_CONFIG_FILES, projectFolderOfLiteral } from '../../../shared/properties/astroSourceDirectory';
import type { SeoPage, SeoSource } from '../../../shared/properties/seo/seoContract';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { webAddress } from '../../../shared/properties/seo/seoValues';
import {
  effectiveProperty,
  integrationCalls,
  readConfigTree,
  settingOf,
  stringSetting,
  writtenProperty,
  type ConfigTree,
  type IntegrationCall,
  type Setting,
} from '../astroConfig/configAst';
import { builtDirectory } from '../cloudflare/siteVersion';
import { projectText, readProjectFile, walkProject } from './seoFiles';

export interface SiteModel {
  readonly root: string;
  readonly configFile: string | undefined;
  readonly configText: string | undefined;
  /** Undefined when there is no config, or it cannot be read as code. */
  readonly tree: ConfigTree | undefined;
  readonly integrations: readonly IntegrationCall[];
  readonly dependencies: ReadonlySet<string>;
  readonly scripts: readonly (readonly [string, string])[];
  readonly sourceDirectory: string;
  readonly publicDirectory: string;
  readonly outputDirectory: string;
  /** The folder the last build's files are in: `outputDirectory`, or the one a newer Cloudflare adapter writes instead. */
  readonly builtDirectory: string;
  /** The site's address as astro.config writes it plainly. */
  readonly site: string | undefined;
  readonly siteSetting: Setting['kind'];
  /** Always starts with `/`, and ends with one only when it is `/`. */
  readonly base: string;
  /** `base`, `trailingSlash` or `build` is decided by code, so page addresses are a best guess. */
  readonly addressesByCode: boolean;
  /** Whether the built page addresses end in a slash. */
  readonly slash: boolean;
  readonly pages: readonly SeoPage[];
  readonly pageFiles: readonly string[];
  readonly publicFiles: readonly string[];
}

const PAGE_FILE = /\.(astro|md|mdx|mdoc|markdown|html)$/i;

function folderSetting(tree: ConfigTree | undefined, key: string, fallback: string): string {
  const literal = stringSetting(tree, key);
  return (literal === undefined ? undefined : projectFolderOfLiteral(literal)) ?? fallback;
}

export function basePath(value: string | undefined): string {
  const trimmed = (value ?? '/').replace(/^\/+|\/+$/g, '');
  return trimmed.length === 0 ? '/' : `/${trimmed}`;
}

function siteAddress(tree: ConfigTree | undefined): string | undefined {
  const written = stringSetting(tree, 'site');
  if (written === undefined) {
    return undefined;
  }
  try {
    return webAddress(written);
  } catch {
    return undefined;
  }
}

function slashedAddresses(tree: ConfigTree | undefined): boolean {
  const trailing = stringSetting(tree, 'trailingSlash') ?? 'ignore';
  const found = tree?.options === undefined ? undefined : effectiveProperty(tree, tree.options, 'build');
  const build = found?.kind === 'property' ? found.property : undefined;
  const format = build !== undefined && /\bformat\s*:\s*['"`](file|preserve)['"`]/.test(build.getText(tree?.source)) ? 'file' : 'directory';
  return trailing === 'always' || (trailing === 'ignore' && format === 'directory');
}

function addressesByCode(tree: ConfigTree | undefined): boolean {
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return false;
  }
  const build = effectiveProperty(tree, options, 'build').kind === 'code';
  return build || ['base', 'trailingSlash'].some((key) => settingOf(tree, options, key).kind === 'code');
}

/** The address path of a page route (`''` is the homepage), as the build writes it. */
export function addressPath(base: string, route: string, ending: { readonly slash: boolean }): string {
  assert(base.startsWith('/'), 'A base starts with a slash');
  const joined = `${base === '/' ? '' : base}${route === '' ? '' : `/${route}`}`;
  if (joined === '') {
    return '/';
  }
  return ending.slash ? `${joined}/` : joined;
}

// A page file's route, or undefined for a file that makes no page of its own in a sitemap.
function pageRoute(relative: string): string | undefined {
  if (!PAGE_FILE.test(relative) || relative.split('/').some((segment) => segment.startsWith('_'))) {
    return undefined;
  }
  const bare = relative.replace(PAGE_FILE, '');
  // `robots.txt.astro` and the error pages are not listed.
  if (/\.[a-z0-9]+$/i.test(bare) || /^(404|500)$/.test(bare) || /\/(404|500)$/.test(bare)) {
    return undefined;
  }
  return bare === 'index' ? '' : bare.replace(/\/index$/, '');
}

function readPages(pagesFolder: string, files: readonly string[], addresses: { readonly base: string; readonly slash: boolean }): readonly SeoPage[] {
  const pages: SeoPage[] = [];
  for (const file of files) {
    const route = pageRoute(file.slice(pagesFolder.length + 1));
    if (route !== undefined && pages.length < SEO_LIMITS.pagesMax) {
      pages.push({ path: addressPath(addresses.base, route, addresses), file, kind: route.includes('[') ? 'dynamic' : 'page' });
    }
  }
  return pages.sort((first, second) => first.path.localeCompare(second.path, 'en', { numeric: true }));
}

function manifest(root: string): { readonly dependencies: ReadonlySet<string>; readonly scripts: readonly (readonly [string, string])[] } {
  const source = projectText(root, 'package.json');
  let parsed: unknown;
  try {
    parsed = source === undefined ? undefined : JSON.parse(source);
  } catch {
    parsed = undefined;
  }
  const value = toRecord(parsed) ?? {};
  const dependencies = new Set([...Object.keys(toRecord(value['dependencies']) ?? {}), ...Object.keys(toRecord(value['devDependencies']) ?? {})]);
  const scripts = Object.entries(toRecord(value['scripts']) ?? {}).flatMap(([name, command]) =>
    typeof command === 'string' ? [[name, command] as const] : [],
  );
  return { dependencies, scripts };
}

export function readSiteModel(root: string): SiteModel {
  assert(path.isAbsolute(root), 'A site model reads an absolute project root');
  const configFile = ASTRO_CONFIG_FILES.find((file) => readProjectFile(root, file).kind !== 'missing');
  const configText = configFile === undefined ? undefined : projectText(root, configFile);
  const tree = configText === undefined ? undefined : readConfigTree(configText);
  const sourceDirectory = folderSetting(tree, 'srcDir', 'src');
  const publicDirectory = folderSetting(tree, 'publicDir', 'public');
  const base = basePath(stringSetting(tree, 'base'));
  const slash = slashedAddresses(tree);
  const outputDirectory = folderSetting(tree, 'outDir', 'dist');
  const pagesFolder = `${sourceDirectory}/pages`;
  const pageFiles = walkProject(root, pagesFolder).files;
  return {
    root,
    configFile,
    configText,
    tree,
    integrations: tree === undefined ? [] : integrationCalls(tree),
    ...manifest(root),
    sourceDirectory,
    publicDirectory,
    outputDirectory,
    builtDirectory: builtDirectory(root, outputDirectory),
    site: siteAddress(tree),
    siteSetting: settingOf(tree, tree?.options, 'site').kind,
    addressesByCode: addressesByCode(tree),
    base,
    slash,
    pages: readPages(pagesFolder, pageFiles, { base, slash }),
    pageFiles,
    publicFiles: walkProject(root, publicDirectory).files,
  };
}

/** The full address of a path on the site, when the site's address is known. */
export function siteUrl(site: string | undefined, pathname: string): string | undefined {
  return site === undefined ? undefined : new URL(pathname, site).href;
}

/** The path of a file the site serves at its base: `/docs/robots.txt`. */
export function servedPath(model: Pick<SiteModel, 'base'>, name: string): string {
  return `${model.base === '/' ? '' : model.base}/${name}`;
}

const WORD = { robots: /robots(\.txt)?/i, sitemap: /sitemap/i } as const;

/** Build scripts and host redirect rules that also touch the file: they can override what the project makes. */
export function outsideSources(model: SiteModel, target: 'robots' | 'sitemap'): readonly SeoSource[] {
  const found: SeoSource[] = [];
  for (const [name, command] of model.scripts) {
    if (WORD[target].test(command)) {
      found.push({ kind: 'build-script', file: 'package.json', name });
    }
  }
  const needle = target === 'robots' ? /robots\.txt/i : /sitemap[\w-]*\.xml/i;
  for (const file of ['netlify.toml', 'vercel.json', `${model.publicDirectory}/_redirects`]) {
    const text = projectText(model.root, file);
    if (text !== undefined && needle.test(text)) {
      found.push({ kind: 'redirect', file, name: '' });
    }
  }
  const redirects = model.tree?.options === undefined ? undefined : writtenProperty(model.tree.options, 'redirects');
  if (redirects !== undefined && needle.test(redirects.getText(model.tree?.source))) {
    found.push({ kind: 'redirect', file: model.configFile, name: '' });
  }
  return found;
}

// Build scripts and host rules are only reported. Their files (package.json, netlify.toml, vercel.json) can
// hold settings and secrets that have nothing to do with these editors, so the code view never opens them.
const MAKERS: ReadonlySet<SeoSource['kind']> = new Set(['public-file', 'endpoint', 'integration']);

/** The project files that make the file: what an editor's code view may show. */
export function makerFiles(sources: readonly SeoSource[]): readonly string[] {
  return [...new Set(sources.flatMap((source) => (MAKERS.has(source.kind) && source.file !== undefined ? [source.file] : [])))];
}

/** Whether the built site can be read, and the text of one of its files. */
export function builtFile(model: Pick<SiteModel, 'root' | 'builtDirectory' | 'base'>, name: string): string | undefined {
  for (const place of builtPlaces(model.base, name)) {
    const text = projectText(model.root, `${model.builtDirectory}/${place}`);
    if (text !== undefined) {
      return text;
    }
  }
  return undefined;
}

/**
 * Where in a built folder a file of the site can be: at its top, in the `client/` a server adapter puts the static part
 * of a build in, and in either under the site's base, which Cloudflare's adapter makes a folder of.
 */
export function builtPlaces(base: string, name: string): readonly string[] {
  const based = base === '/' ? name : `${base.slice(1)}/${name}`;
  return [...new Set([name, `client/${name}`, based, `client/${based}`])];
}
