// Everything the Fonts screen rests on, read from every file of a project in one pass: astro.config's font
// list, the `.astro` files (tags, heads, imports, `<style>` blocks), stylesheets, font files and the installed
// Astro. Nothing is run and nothing is written. fontState.ts turns this into what the screen shows.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { ASTRO_CONFIG_FILES, pagesFolderOf, sourceDirectoryFromConfig } from '../../../shared/properties/astroSourceDirectory';
import { formatOfName } from '../../../shared/properties/fonts/fontFormat';
import type { FontsSupport } from '../../../shared/properties/fonts/fontsContract';
import { readConfigTree } from '../astroConfig/configAst';
import { readConfigFonts, type ConfigFonts } from '../astroConfig/configFonts';
import { projectPath, readWholeProjectFile } from '../seo/seoFiles';
import ts from 'typescript';
import { fontTagsOf, pagesReaching, writesHead, type AstroFile, type FontTag, type ImportAliases } from './fontAstro';
import { codeOf, readCssFacts, styleBlocks, type CssFacts, type CssSource } from './fontCss';

export interface FontFileOnDisk {
  readonly file: string;
  readonly bytes: number;
}

export interface FontScan {
  readonly root: string;
  readonly configFile: string | undefined;
  readonly configText: string | undefined;
  /** `missing`: no config; `unreadable`: there is one, but it is not text or does not parse. */
  readonly fonts: ConfigFonts | { readonly kind: 'missing' } | { readonly kind: 'unreadable' };
  readonly tags: readonly FontTag[];
  readonly heads: readonly { readonly file: string; readonly pages: number; readonly hasFontTag: boolean }[];
  readonly css: CssFacts;
  /** Google Fonts links and Fontsource imports outside CSS: in `.astro`, script and HTML files. */
  readonly linked: readonly {
    readonly file: string;
    readonly kind: 'google-link' | 'fontsource-package';
    readonly family: string | undefined;
    /** The `<link>` tag or import line that loads it, for the code view. */
    readonly code: string;
  }[];
  readonly fontFiles: readonly FontFileOnDisk[];
  /** Custom properties set outside stylesheets (`style="--x: …"` in templates): defined, though CSS does not show it. */
  readonly inlineVariables: ReadonlySet<string>;
  /** Weights and italic asked for in templates: Tailwind's `font-bold`, `<strong>` and `<b>`, `italic`. */
  readonly templateWeights: ReadonlyMap<number, number>;
  readonly templateItalic: number;
  /**
   * For each configured font variable, the `.astro` and `.css` files whose text names it at all, in scan order:
   * where a rename of that variable has to look (fontVariableRename.ts).
   */
  readonly variableFiles: ReadonlyMap<string, readonly string[]>;
  /** A Tailwind JavaScript config that sets `fontFamily`: shown, never rewritten. */
  readonly tailwind: readonly { readonly file: string; readonly family: string | undefined }[];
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
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    const version = typeof parsed === 'object' && parsed !== null && 'version' in parsed ? parsed.version : undefined;
    return typeof version === 'string' && /^\d+\.\d+\.\d+[\w.+-]{0,40}$/.test(version) ? version : undefined;
  } catch {
    return undefined;
  }
}

/** The families one Google Fonts link asks for: every `family=` of it, without the weights after `:`. */
export function googleFamilies(url: string): readonly string[] {
  const families: string[] = [];
  for (const match of url.matchAll(/[?&]family=([^&:"'\s)]+)/g)) {
    let name: string;
    try {
      name = decodeURIComponent((match[1] ?? '').replace(/\+/g, ' '));
    } catch {
      continue;
    }
    if (name.length > 0) {
      families.push(name);
    }
  }
  return families;
}

/** The tag (`<link …>`) around a position, else its line: the code that loads a font, as written. */
export function loadingCode(text: string, at: number): string {
  assert(at >= 0, 'A match lies inside its text');
  assert(at <= text.length, 'A match lies inside its text');
  const open = text.lastIndexOf('<', at);
  const close = text.indexOf('>', at);
  const lineStart = text.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = text.indexOf('\n', at);
  const insideTag = open >= 0 && close >= 0 && !text.slice(open, at).includes('>');
  return codeOf(insideTag ? text.slice(open, close + 1) : text.slice(lineStart, lineEnd === -1 ? text.length : lineEnd));
}

function linkedFonts(file: string, text: string): FontScan['linked'] {
  const found: { file: string; kind: 'google-link' | 'fontsource-package'; family: string | undefined; code: string }[] = [];
  for (const match of text.matchAll(/fonts\.googleapis\.com\/css2?\?[^"'`)\s]+/g)) {
    for (const family of googleFamilies(match[0].replaceAll('&amp;', '&'))) {
      found.push({ file, kind: 'google-link', family, code: loadingCode(text, match.index) });
    }
  }
  for (const match of text.matchAll(/['"]@fontsource(?:-variable)?\/([a-z0-9-]+)/g)) {
    const slug = match[1] ?? '';
    found.push({
      file,
      kind: 'fontsource-package',
      family: slug.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
      code: loadingCode(text, match.index),
    });
  }
  return found;
}

function configOf(root: string): Pick<FontScan, 'configFile' | 'configText' | 'fonts'> {
  const configFile = ASTRO_CONFIG_FILES.find((file) => readWholeProjectFile(root, file).kind !== 'missing');
  if (configFile === undefined) {
    return { configFile, configText: undefined, fonts: { kind: 'missing' } };
  }
  const read = readWholeProjectFile(root, configFile);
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
  const walked = [...filesUnder(root, sourceFolder), ...filesUnder(root, 'public')];
  const hash = createHash('sha256').update(config.configText ?? '');
  const astroFiles: AstroFile[] = [];
  const cssSources: CssSource[] = [];
  const linked: FontScan['linked'][number][] = [];
  const fontFiles: FontFileOnDisk[] = [];
  const inlineVariables = new Set<string>();
  const templateWeights = new Map<number, number>();
  const configured = config.fonts.kind === 'list' ? config.fonts.entries.flatMap((entry) => (entry.kind === 'plain' ? [entry.cssVariable] : [])) : [];
  const variableFiles = new Map<string, string[]>(configured.map((variable) => [variable, []]));
  let templateItalic = 0;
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
    const read = readWholeProjectFile(root, file);
    if (read.kind !== 'text') {
      continue;
    }
    hash.update(`\0${file}\0${read.text}`);
    for (const each of linkedFonts(file, read.text)) {
      linked.push(each);
    }
    if (!file.endsWith('.css')) {
      templateItalic += readTemplate(read.text, inlineVariables, templateWeights);
    }
    if (file.endsWith('.astro') || file.endsWith('.css')) {
      noteVariableFiles(variableFiles, file, read.text);
    }
    if (file.endsWith('.astro')) {
      astroFiles.push({ file, text: read.text });
      for (const block of styleBlocks(file, read.text)) {
        cssSources.push(block);
      }
    } else if (file.endsWith('.css')) {
      cssSources.push({ file, css: read.text, lineOffset: 0, offset: 0 });
    }
  }
  const tags = astroFiles.flatMap(fontTagsOf);
  const tagFiles = new Set(tags.map((tag) => tag.file));
  const headFiles = astroFiles.filter((source) => writesHead(source.text)).map((source) => source.file);
  const pages = walked.filter((file) => file.startsWith(`${pagesFolder}/`) && /\.(astro|mdx?)$/.test(file));
  const reaching = pagesReaching(astroFiles, pages, headFiles, importAliases(root));
  // The likeliest place first: where tags already are, then a head component (`BaseHead.astro`) over the layout
  // that holds the whole `<head>`, then the file most pages reach.
  const component = new Set(astroFiles.filter((source) => !/<head[\s>]/i.test(source.text)).map((source) => source.file));
  const heads = headFiles
    .map((file) => ({ file, pages: reaching.get(file) ?? 0, hasFontTag: tagFiles.has(file) }))
    .sort(
      (first, second) =>
        Number(second.hasFontTag) - Number(first.hasFontTag) ||
        Number(component.has(second.file)) - Number(component.has(first.file)) ||
        second.pages - first.pages,
    );
  const support = supportOf(installedAstro(root));
  hash.update(`\0astro\0${support.version ?? ''}`);
  const tailwind = tailwindFonts(root);
  for (const each of tailwind) {
    hash.update(`\0${each.file}\0${each.family ?? ''}`);
  }
  return {
    root,
    ...config,
    tags,
    heads,
    css: readCssFacts(cssSources),
    linked,
    fontFiles,
    inlineVariables,
    variableFiles,
    templateWeights,
    templateItalic,
    tailwind,
    support,
    revision: toDigest(hash.digest('hex')),
  };
}

/** Adds `file` under each configured variable its text names; a plain substring test, so it never misses one. */
function noteVariableFiles(variableFiles: Map<string, string[]>, file: string, text: string): void {
  for (const [variable, files] of variableFiles) {
    if (text.includes(variable)) {
      files.push(file);
    }
  }
}

const TAILWIND_WEIGHTS: ReadonlyMap<string, number> = new Map([
  ['thin', 100],
  ['extralight', 200],
  ['light', 300],
  ['normal', 400],
  ['medium', 500],
  ['semibold', 600],
  ['bold', 700],
  ['extrabold', 800],
  ['black', 900],
]);

/** What a template says about fonts outside CSS; returns how often it asks for italic. */
function readTemplate(text: string, inline: Set<string>, weights: Map<number, number>): number {
  for (const match of text.matchAll(/(--[A-Za-z][A-Za-z0-9_-]*)\s*:/g)) {
    inline.add(match[1] ?? '');
  }
  const add = (weight: number, count: number): void => {
    weights.set(weight, (weights.get(weight) ?? 0) + count);
  };
  for (const match of text.matchAll(/\bfont-(thin|extralight|light|normal|medium|semibold|bold|extrabold|black)\b/g)) {
    add(TAILWIND_WEIGHTS.get(match[1] ?? '') ?? 400, 1);
  }
  add(700, [...text.matchAll(/<(?:strong|b)[\s>]/g)].length);
  return [...text.matchAll(/\bclass(?:Name)?=["'][^"']*\bitalic\b/g)].length;
}

const TAILWIND_CONFIGS = ['tailwind.config.js', 'tailwind.config.cjs', 'tailwind.config.mjs', 'tailwind.config.ts'] as const;

/** A Tailwind JavaScript config's `fontFamily`, read as text: code that is shown, never run or rewritten. */
function tailwindFonts(root: string): FontScan['tailwind'] {
  for (const file of TAILWIND_CONFIGS) {
    const read = readWholeProjectFile(root, file);
    if (read.kind === 'text' && /\bfontFamily\s*:/.test(read.text)) {
      const family = /\bfontFamily\s*:\s*\{[^}]*?:\s*\[\s*['"]([^'"]+)['"]/.exec(read.text)?.[1];
      return [{ file, family }];
    }
  }
  return [];
}

// `"@/*": ["./src/*"]` in tsconfig.json's paths: the prefixes Astro projects commonly import through.
export function importAliases(root: string): ImportAliases {
  const read = readWholeProjectFile(root, 'tsconfig.json');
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
  for (const [pattern, targets] of Object.entries(paths)) {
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

/**
 * Every file under a project folder, sorted, however many and however deep. Hidden names and `node_modules` are
 * skipped, and links are never followed (a Dirent for one is neither a file nor a folder), so the walk ends.
 */
function filesUnder(root: string, folder: string): readonly string[] {
  const files: string[] = [];
  const queue = [folder];
  // The queue grows while it is read: every folder found is visited once.
  for (const next of queue) {
    const absolute = projectPath(root, next);
    let entries: fs.Dirent[] = [];
    try {
      entries = absolute === undefined ? [] : fs.readdirSync(absolute, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') {
        continue;
      }
      if (entry.isDirectory()) {
        queue.push(`${next}/${entry.name}`);
      } else if (entry.isFile()) {
        files.push(`${next}/${entry.name}`);
      }
    }
  }
  return files.sort();
}

function sizeOf(root: string, file: string): number | undefined {
  try {
    const status = fs.lstatSync(path.join(root, ...file.split('/')));
    return status.isFile() ? status.size : undefined;
  } catch {
    return undefined;
  }
}
