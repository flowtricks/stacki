// What each package is found doing in a project, read from its files and never by running them (plan 4.1, "Where
// used"): the integrations and adapter astro.config switches on, the imports of astro.config and the other config
// files, the imports of the site's code and the @import of its styles, and package.json scripts that run a
// package's command. Bounded: a few thousand source files, each read up to a limit. Finding nothing never means
// a package is unused, and a search cut short by its bound says so (`complete`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { PackageUse, PartKind, UseFile, UseSpot } from '../../../shared/properties/packages/packagesContract';
import { packageOfSpecifier } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { integrationCalls, type ConfigTree } from '../astroConfig/configAst';
import { projectPath, walkProject } from '../seo/seoFiles';
import { adapterOf } from '../siteSettings/siteSettingsState';
import { importParts, wordOffset, type FoundPart } from './importParts';
import { lineStarts, spotAt } from './textSpots';

/** One part of a package as found: how, in which files and where in them (bounded), and in how many files in all. */
export interface PartUse {
  readonly kind: PartKind;
  readonly files: readonly UseFile[];
  readonly fileCount: number;
}

export interface PackageUses {
  readonly uses: ReadonlyMap<string, ReadonlySet<PackageUse>>;
  /** Project-relative files a package is found in, in the order found (at most useFilesMax), each with its places. */
  readonly files: ReadonlyMap<string, readonly UseFile[]>;
  /** How many files each package is found in, all told. */
  readonly fileCounts: ReadonlyMap<string, number>;
  /** The parts of each package the site's code imports, by part name (importParts.ts). */
  readonly parts: ReadonlyMap<string, ReadonlyMap<string, PartUse>>;
  /** False when the walk or a read stopped at its bound. */
  readonly complete: boolean;
}

const CODE_EXTENSIONS = new Set(['.astro', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.md', '.mdx', '.vue', '.svelte']);
const STYLE_EXTENSIONS = new Set(['.css', '.scss', '.sass', '.less', '.pcss']);
const CONFIG_FILES = [
  'tailwind.config.mjs',
  'tailwind.config.js',
  'tailwind.config.cjs',
  'tailwind.config.ts',
  'postcss.config.mjs',
  'postcss.config.js',
  'postcss.config.cjs',
  'vite.config.mjs',
  'vite.config.ts',
  'vite.config.js',
  'svelte.config.js',
  'svelte.config.mjs',
  'eslint.config.js',
  'eslint.config.mjs',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.mjs',
  '.prettierrc.cjs',
  'prettier.config.mjs',
  'prettier.config.js',
  'markdoc.config.mjs',
  'keystatic.config.ts',
  'tsconfig.json',
] as const;

const CODE_IMPORTS = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|\bexport\s+\*\s+from\s*)['"]([^'"\n]{1,256})['"]/g;
const STYLE_IMPORTS = /@(?:import|plugin|reference|use|forward)\s+(?:url\()?\s*['"]([^'"\n]{1,256})['"]/g;
// A config that names plugins as text: Prettier's `"plugins": ["prettier-plugin-astro"]`, tsconfig's `"types"`.
const QUOTED_NAMES = /['"](@?[a-z0-9][a-z0-9._~/-]{0,213})['"]/g;

/** A file's places, gathered while it is read: by path, in reading order, each list bounded. */
type SpotsByFile = Map<string, UseSpot[]>;

/** Adds `spot` to `file`'s places once, in reading order, within the per-file bound. */
function addSpot(files: SpotsByFile, file: string, spot: UseSpot | undefined): void {
  const spots = files.get(file) ?? [];
  files.set(file, spots);
  if (spot === undefined || spots.length >= PACKAGES_LIMITS.spotsPerFileMax) {
    return;
  }
  if (spots.some((each) => each.line === spot.line && each.column === spot.column)) {
    return;
  }
  spots.push(spot);
  spots.sort((left, right) => left.line - right.line || left.column - right.column);
}

function useFilesOf(files: SpotsByFile): readonly UseFile[] {
  return [...files].map(([path, spots]) => ({ path, spots: [...spots] }));
}

class Found {
  readonly uses = new Map<string, Set<PackageUse>>();
  private readonly fileSpots = new Map<string, SpotsByFile>();
  readonly fileCounts = new Map<string, number>();
  private readonly partSpots = new Map<string, Map<string, { kind: PartKind; files: SpotsByFile; fileCount: number }>>();
  private readonly lastFile = new Map<string, string>();
  private whole = true;

  constructor(private readonly names: ReadonlySet<string>) {}

  /** The search stopped at a bound somewhere: what it found may not be all. */
  cutShort(): void {
    this.whole = false;
  }

  get complete(): boolean {
    return this.whole;
  }

  get files(): ReadonlyMap<string, readonly UseFile[]> {
    return new Map([...this.fileSpots].map(([name, files]) => [name, useFilesOf(files)]));
  }

  get parts(): ReadonlyMap<string, ReadonlyMap<string, PartUse>> {
    return new Map(
      [...this.partSpots].map(([name, parts]) => [
        name,
        new Map([...parts].map(([part, use]) => [part, { kind: use.kind, files: useFilesOf(use.files), fileCount: use.fileCount }])),
      ]),
    );
  }

  note(name: string | undefined, use: PackageUse, file: string | undefined, spot?: UseSpot): void {
    if (name === undefined || !this.names.has(name)) {
      return;
    }
    const uses = this.uses.get(name) ?? new Set<PackageUse>();
    uses.add(use);
    this.uses.set(name, uses);
    if (file === undefined) {
      return;
    }
    const files = this.fileSpots.get(name) ?? new Map<string, UseSpot[]>();
    this.fileSpots.set(name, files);
    if (files.has(file)) {
      addSpot(files, file, spot);
      return;
    }
    // A file is counted once however many times it names the package. Files are read one after another, so past the
    // list's bound (where a file is counted, not listed) a repeat of the last file is the same file.
    if (this.lastFile.get(name) !== file) {
      this.lastFile.set(name, file);
      this.fileCounts.set(name, (this.fileCounts.get(name) ?? 0) + 1);
    }
    if (files.size < PACKAGES_LIMITS.useFilesMax) {
      addSpot(files, file, spot);
    }
  }

  /** A part of a package one file uses; bounded per package and per part. */
  notePart(found: FoundPart, file: string, starts: readonly number[]): void {
    if (!this.names.has(found.packageName)) {
      return;
    }
    const parts = this.partSpots.get(found.packageName) ?? new Map<string, { kind: PartKind; files: SpotsByFile; fileCount: number }>();
    this.partSpots.set(found.packageName, parts);
    let known = parts.get(found.name);
    if (known === undefined) {
      if (parts.size >= PACKAGES_LIMITS.partsMax) {
        return;
      }
      known = { kind: found.kind, files: new Map(), fileCount: 0 };
      parts.set(found.name, known);
    }
    if (known.files.has(file)) {
      return; // importParts reports each part of a file once, with all its places.
    }
    known.fileCount += 1;
    if (known.files.size < PACKAGES_LIMITS.partFilesMax) {
      for (const offset of found.offsets) {
        addSpot(known.files, file, spotAt(starts, offset));
      }
    }
  }
}

function readSource(root: string, file: string): string | undefined {
  const absolute = projectPath(root, file);
  if (absolute === undefined) {
    return undefined;
  }
  try {
    const status = fs.statSync(absolute);
    if (!status.isFile() || status.size > PACKAGES_LIMITS.sourceFileBytesMax) {
      return undefined;
    }
    return fs.readFileSync(absolute, 'utf8');
  } catch {
    return undefined;
  }
}

/** Each quoted specifier `pattern` finds, with the offset of its first character (every pattern ends at its closing quote). */
function specifiers(text: string, pattern: RegExp): readonly { readonly specifier: string; readonly offset: number }[] {
  const found: { readonly specifier: string; readonly offset: number }[] = [];
  for (const match of text.matchAll(pattern)) {
    const specifier = match[1];
    if (specifier !== undefined) {
      const offset = match.index + match[0].length - specifier.length - 1;
      assert(text.startsWith(specifier, offset), 'specifiers: the offset is where the specifier is written');
      found.push({ specifier, offset });
    }
  }
  return found;
}

/** Where `module` is written as a quoted string in `text`, in reading order (bounded). */
function quotedOffsets(text: string, module: string): readonly number[] {
  const offsets: number[] = [];
  for (const quote of ["'", '"']) {
    const needle = `${quote}${module}${quote}`;
    for (let index = text.indexOf(needle); index >= 0 && offsets.length < PACKAGES_LIMITS.spotsPerFileMax; index = text.indexOf(needle, index + 1)) {
      offsets.push(index + 1);
    }
  }
  return offsets.sort((left, right) => left - right);
}

function scanConfig(found: Found, root: string, tree: ConfigTree | undefined, configFile: string | undefined): void {
  if (tree === undefined) {
    return;
  }
  // The tree names modules, not places: the places are where the config's text quotes each module.
  const text = configFile === undefined ? undefined : readSource(root, configFile);
  const starts = text === undefined ? undefined : lineStarts(text);
  const integrations = new Set(integrationCalls(tree).map((call) => call.module));
  const adapter = adapterOf(tree);
  for (const imported of tree.imports) {
    const name = packageOfSpecifier(imported.module);
    const use: PackageUse =
      adapter.kind === 'value' && adapter.value === imported.module ? 'adapter' : integrations.has(imported.module) ? 'integration' : 'config';
    const offsets = text === undefined || starts === undefined ? [] : quotedOffsets(text, imported.module);
    found.note(name, use, configFile);
    for (const offset of offsets) {
      found.note(name, use, configFile, starts === undefined ? undefined : spotAt(starts, offset));
    }
  }
}

function scanFiles(found: Found, root: string): void {
  const walk = walkProject(root, 'src');
  if (walk.truncated || walk.files.length > PACKAGES_LIMITS.sourceFilesScannedMax) {
    found.cutShort();
  }
  let partsRead = 0;
  for (const file of walk.files.slice(0, PACKAGES_LIMITS.sourceFilesScannedMax)) {
    const extension = path.extname(file).toLowerCase();
    const code = CODE_EXTENSIONS.has(extension);
    const style = STYLE_EXTENSIONS.has(extension);
    if (!code && !style) {
      continue;
    }
    const text = readSource(root, file);
    if (text === undefined) {
      found.cutShort();
      continue;
    }
    const starts = lineStarts(text);
    if (code) {
      for (const each of specifiers(text, CODE_IMPORTS)) {
        found.note(packageOfSpecifier(each.specifier), 'code', file, spotAt(starts, each.offset));
      }
      // Parts come from the same text, for the first files only: enough for any real site's components.
      if (partsRead < PACKAGES_LIMITS.partsFilesScannedMax) {
        partsRead += 1;
        for (const each of importParts(text)) {
          found.notePart(each, file, starts);
        }
      }
    }
    // An .astro or .vue file's <style> imports styles too; a stylesheet imports only styles.
    for (const each of specifiers(text, STYLE_IMPORTS)) {
      found.note(packageOfSpecifier(each.specifier), 'styles', file, spotAt(starts, each.offset));
    }
  }
  for (const file of CONFIG_FILES) {
    const text = readSource(root, file);
    if (text === undefined) {
      continue;
    }
    const starts = lineStarts(text);
    for (const each of [...specifiers(text, CODE_IMPORTS), ...specifiers(text, QUOTED_NAMES)]) {
      found.note(packageOfSpecifier(each.specifier), 'config', file, spotAt(starts, each.offset));
    }
  }
}

function scanScripts(found: Found, root: string, scripts: ReadonlyMap<string, string>, bins: ReadonlyMap<string, readonly string[]>): void {
  const owners = new Map<string, string>();
  for (const [name, commands] of bins) {
    for (const command of commands) {
      owners.set(command, name);
    }
  }
  // The place is the command word inside package.json's "scripts", where the person would change it.
  const text = readSource(root, 'package.json');
  const scriptsAt = text === undefined ? -1 : text.indexOf('"scripts"');
  const starts = text === undefined ? undefined : lineStarts(text);
  for (const command of scripts.values()) {
    for (const word of command.split(/[\s;&|()]+/)) {
      const owner = owners.get(word);
      if (owner === undefined) {
        continue;
      }
      const offset = text === undefined || scriptsAt < 0 ? -1 : wordAfter(text, word, scriptsAt);
      found.note(owner, 'scripts', 'package.json', starts === undefined || offset < 0 ? undefined : spotAt(starts, offset));
    }
  }
}

/** Where `word` is first written as a whole word at or after `from`, or -1. */
function wordAfter(text: string, word: string, from: number): number {
  const at = wordOffset(text.slice(from), word);
  return at < 0 ? -1 : from + at;
}

/**
 * Where each of `names` is used. `bins` maps an installed package to the commands it provides; `config` is
 * astro.config as read for site settings.
 */
export function packageUses(input: {
  readonly root: string;
  readonly names: ReadonlySet<string>;
  readonly config: { readonly tree: ConfigTree | undefined; readonly file: string | undefined };
  readonly scripts: ReadonlyMap<string, string>;
  readonly bins: ReadonlyMap<string, readonly string[]>;
}): PackageUses {
  assert(path.isAbsolute(input.root), 'Uses are read from an absolute project folder');
  const found = new Found(input.names);
  found.note('astro', 'astro', input.config.file);
  scanConfig(found, input.root, input.config.tree, input.config.file);
  scanFiles(found, input.root);
  scanScripts(found, input.root, input.scripts, input.bins);
  return { uses: found.uses, files: found.files, fileCounts: found.fileCounts, parts: found.parts, complete: found.complete };
}
