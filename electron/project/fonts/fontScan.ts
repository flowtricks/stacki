// Everything the Fonts screen rests on, read from a project's files in one bounded pass: astro.config's font
// list, the `.astro` files (tags, heads, imports, `<style>` blocks), stylesheets, font files and the installed
// Astro. Nothing is run and nothing is written. fontState.ts turns this into what the screen shows.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { ASTRO_CONFIG_FILES, pagesFolderOf, sourceDirectoryFromConfig } from '../../../shared/properties/astroSourceDirectory';
import { formatOfName } from '../../../shared/properties/fonts/fontFormat';
import { FONT_LIMITS } from '../../../shared/properties/fonts/fontLimits';
import type { FontsSupport } from '../../../shared/properties/fonts/fontsContract';
import { readConfigTree } from '../astroConfig/configAst';
import { readConfigFonts, type ConfigFonts } from '../astroConfig/configFonts';
import { readProjectFile, walkProject } from '../seo/seoFiles';
import ts from 'typescript';
import { fontTagsOf, pagesReaching, writesHead, type AstroFile, type FontTag, type ImportAliases } from './fontAstro';
import { readCssFacts, styleBlocks, type CssFacts, type CssSource } from './fontCss';

export interface FontFileOnDisk {
  readonly file: string;
  readonly bytes: number;
}

export interface FontScan {
  readonly root: string;
  readonly configFile: string | undefined;
  readonly configText: string | undefined;
  /** `missing`: no config; `unreadable`: there is one, but it is too large, not text or does not parse. */
  readonly fonts: ConfigFonts | { readonly kind: 'missing' } | { readonly kind: 'unreadable' };
  readonly tags: readonly FontTag[];
  readonly heads: readonly { readonly file: string; readonly pages: number; readonly hasFontTag: boolean }[];
  readonly css: CssFacts;
  /** Google Fonts links and Fontsource imports outside CSS: in `.astro`, script and HTML files. */
  readonly linked: readonly { readonly file: string; readonly kind: 'google-link' | 'fontsource-package'; readonly family: string | undefined }[];
  readonly fontFiles: readonly FontFileOnDisk[];
  readonly support: FontsSupport;
  readonly revision: Digest;
}

// The versions the Fonts API was checked with (docs/fonts.md): 7.3.8 and 7.4.13. Writes are offered for 7.3 and
// later sevens only; anything else is look-only until it is tested with a real project.
function supportOf(version: string | undefined): FontsSupport {
  if (version === undefined) {
    return { kind: 'missing', version };
  }
  const match = /^(\d+)\.(\d+)\.\d+/.exec(version);
  const major = Number(match?.[1]);
  const minor = Number(match?.[2]);
  return { kind: major === 7 && minor >= 3 ? 'supported' : 'untested', version };
}

/** The installed Astro's version, read from its package file; a linked install is read where it lives. */
export function installedAstro(root: string): string | undefined {
  try {
    const file = fs.realpathSync(path.join(root, 'node_modules', 'astro', 'package.json'));
    if (fs.statSync(file).size > 256 * 1024) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    const version = typeof parsed === 'object' && parsed !== null && 'version' in parsed ? parsed.version : undefined;
    return typeof version === 'string' && /^\d+\.\d+\.\d+[\w.+-]{0,40}$/.test(version) ? version : undefined;
  } catch {
    return undefined;
  }
}

function linkedFonts(file: string, text: string): FontScan['linked'] {
  const found: { file: string; kind: 'google-link' | 'fontsource-package'; family: string | undefined }[] = [];
  for (const match of text.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&:;)\s]+)/g)) {
    found.push({ file, kind: 'google-link', family: decodeURIComponent((match[1] ?? '').replace(/\+/g, ' ')).slice(0, FONT_LIMITS.nameCharsMax) });
  }
  for (const match of text.matchAll(/['"]@fontsource(?:-variable)?\/([a-z0-9-]+)/g)) {
    const slug = match[1] ?? '';
    found.push({ file, kind: 'fontsource-package', family: slug.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) });
  }
  return found.slice(0, 32);
}

function configOf(root: string): Pick<FontScan, 'configFile' | 'configText' | 'fonts'> {
  const configFile = ASTRO_CONFIG_FILES.find((file) => readProjectFile(root, file).kind !== 'missing');
  if (configFile === undefined) {
    return { configFile, configText: undefined, fonts: { kind: 'missing' } };
  }
  const read = readProjectFile(root, configFile);
  if (read.kind !== 'text') {
    return { configFile, configText: undefined, fonts: { kind: 'unreadable' } };
  }
  const tree = readConfigTree(read.text);
  return { configFile, configText: read.text, fonts: tree === undefined ? { kind: 'unreadable' } : readConfigFonts(tree) };
}

export function scanFonts(root: string): FontScan {
  assert(path.isAbsolute(root), 'A project root is absolute');
  const config = configOf(root);
  const sourceFolder = (config.configText === undefined ? undefined : sourceDirectoryFromConfig(config.configText)) ?? 'src';
  const pagesFolder = pagesFolderOf(sourceFolder);
  const walked = [...walkProject(root, sourceFolder).files, ...walkProject(root, 'public').files].slice(0, FONT_LIMITS.filesScannedMax);
  const hash = createHash('sha256').update(config.configText ?? '');
  const astroFiles: AstroFile[] = [];
  const cssSources: CssSource[] = [];
  const linked: FontScan['linked'][number][] = [];
  const fontFiles: FontFileOnDisk[] = [];
  for (const file of walked) {
    const format = formatOfName(file);
    if (format !== undefined && format !== 'collection') {
      const read = sizeOf(root, file);
      hash.update(`\0${file}\0${read ?? -1}`);
      if (read !== undefined) {
        fontFiles.push({ file, bytes: read });
      }
      continue;
    }
    if (!/\.(astro|css|html|[cm]?[jt]sx?|mdx)$/i.test(file)) {
      continue;
    }
    const read = readProjectFile(root, file);
    if (read.kind !== 'text') {
      continue;
    }
    hash.update(`\0${file}\0${read.text}`);
    linked.push(...linkedFonts(file, read.text));
    if (file.endsWith('.astro')) {
      astroFiles.push({ file, text: read.text });
      cssSources.push(...styleBlocks(file, read.text));
    } else if (file.endsWith('.css')) {
      cssSources.push({ file, css: read.text, lineOffset: 0 });
    }
  }
  const tags = astroFiles.flatMap(fontTagsOf).slice(0, FONT_LIMITS.usesMax);
  const headFiles = astroFiles.filter((source) => writesHead(source.text)).map((source) => source.file);
  const pages = walked.filter((file) => file.startsWith(`${pagesFolder}/`) && /\.(astro|mdx?)$/.test(file));
  const reaching = pagesReaching(astroFiles, pages, headFiles, importAliases(root));
  // The likeliest place first: where tags already are, then a head component (`BaseHead.astro`) over the layout
  // that holds the whole `<head>`, then the file most pages reach.
  const component = new Set(astroFiles.filter((source) => !/<head[\s>]/i.test(source.text)).map((source) => source.file));
  const heads = headFiles
    .map((file) => ({ file, pages: reaching.get(file) ?? 0, hasFontTag: tags.some((tag) => tag.file === file) }))
    .sort(
      (first, second) =>
        Number(second.hasFontTag) - Number(first.hasFontTag) ||
        Number(component.has(second.file)) - Number(component.has(first.file)) ||
        second.pages - first.pages,
    );
  const support = supportOf(installedAstro(root));
  hash.update(`\0astro\0${support.version ?? ''}`);
  return { root, ...config, tags, heads, css: readCssFacts(cssSources), linked, fontFiles, support, revision: toDigest(hash.digest('hex')) };
}

// `"@/*": ["./src/*"]` in tsconfig.json's paths: the prefixes Astro projects commonly import through.
export function importAliases(root: string): ImportAliases {
  const read = readProjectFile(root, 'tsconfig.json');
  const aliases = new Map<string, string>();
  if (read.kind !== 'text') {
    return aliases;
  }
  const parsed: unknown = ts.parseConfigFileTextToJson('tsconfig.json', read.text).config;
  const options = typeof parsed === 'object' && parsed !== null && 'compilerOptions' in parsed ? parsed.compilerOptions : undefined;
  const paths = typeof options === 'object' && options !== null && 'paths' in options ? options.paths : undefined;
  if (typeof paths !== 'object' || paths === null) {
    return aliases;
  }
  for (const [pattern, targets] of Object.entries(paths).slice(0, 32)) {
    const target: unknown = Array.isArray(targets) ? targets[0] : undefined;
    if (pattern.endsWith('/*') && typeof target === 'string' && target.endsWith('/*')) {
      const folder = path.posix.normalize(target.slice(0, -2).replace(/^\.\//, ''));
      if (!folder.startsWith('..') && !folder.startsWith('/')) {
        aliases.set(pattern.slice(0, -1), folder);
      }
    }
  }
  return aliases;
}

function sizeOf(root: string, file: string): number | undefined {
  try {
    const status = fs.lstatSync(path.join(root, ...file.split('/')));
    return status.isFile() ? status.size : undefined;
  } catch {
    return undefined;
  }
}
