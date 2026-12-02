// What each package is found doing in a project, read from its files and never by running them (plan 4.1, "Where
// used"): the integrations and adapter astro.config switches on, the imports of astro.config and the other config
// files, the imports of the site's code and the @import of its styles, and package.json scripts that run a
// package's command. Bounded: a few thousand source files, each read up to a limit. Finding nothing never means
// a package is unused, and a search cut short by its bound says so (`complete`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { PackageUse } from '../../../shared/properties/packages/packagesContract';
import { packageOfSpecifier } from '../../../shared/properties/packages/packageNames';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { integrationCalls, type ConfigTree } from '../astroConfig/configAst';
import { projectPath, walkProject } from '../seo/seoFiles';
import { adapterOf } from '../siteSettings/siteSettingsState';

export interface PackageUses {
  readonly uses: ReadonlyMap<string, ReadonlySet<PackageUse>>;
  /** Project-relative files a package is found in, in the order found. */
  readonly files: ReadonlyMap<string, readonly string[]>;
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

class Found {
  readonly uses = new Map<string, Set<PackageUse>>();
  readonly files = new Map<string, string[]>();
  private whole = true;

  constructor(private readonly names: ReadonlySet<string>) {}

  /** The search stopped at a bound somewhere: what it found may not be all. */
  cutShort(): void {
    this.whole = false;
  }

  get complete(): boolean {
    return this.whole;
  }

  note(name: string | undefined, use: PackageUse, file: string | undefined): void {
    if (name === undefined || !this.names.has(name)) {
      return;
    }
    const uses = this.uses.get(name) ?? new Set<PackageUse>();
    uses.add(use);
    this.uses.set(name, uses);
    if (file !== undefined) {
      const files = this.files.get(name) ?? [];
      if (!files.includes(file) && files.length <= PACKAGES_LIMITS.useFilesMax) {
        files.push(file);
      }
      this.files.set(name, files);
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

function specifiers(text: string, pattern: RegExp): readonly string[] {
  const found: string[] = [];
  for (const match of text.matchAll(pattern)) {
    const specifier = match[1];
    if (specifier !== undefined) {
      found.push(specifier);
    }
  }
  return found;
}

function scanConfig(found: Found, tree: ConfigTree | undefined, configFile: string | undefined): void {
  if (tree === undefined) {
    return;
  }
  const integrations = new Set(integrationCalls(tree).map((call) => call.module));
  const adapter = adapterOf(tree);
  for (const imported of tree.imports) {
    const name = packageOfSpecifier(imported.module);
    if (adapter.kind === 'value' && adapter.value === imported.module) {
      found.note(name, 'adapter', configFile);
    } else if (integrations.has(imported.module)) {
      found.note(name, 'integration', configFile);
    } else {
      found.note(name, 'config', configFile);
    }
  }
}

function scanFiles(found: Found, root: string): void {
  const walk = walkProject(root, 'src');
  if (walk.truncated || walk.files.length > PACKAGES_LIMITS.sourceFilesScannedMax) {
    found.cutShort();
  }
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
    if (code) {
      for (const specifier of specifiers(text, CODE_IMPORTS)) {
        found.note(packageOfSpecifier(specifier), 'code', file);
      }
    }
    // An .astro or .vue file's <style> imports styles too; a stylesheet imports only styles.
    for (const specifier of specifiers(text, STYLE_IMPORTS)) {
      found.note(packageOfSpecifier(specifier), 'styles', file);
    }
  }
  for (const file of CONFIG_FILES) {
    const text = readSource(root, file);
    if (text === undefined) {
      continue;
    }
    for (const specifier of [...specifiers(text, CODE_IMPORTS), ...specifiers(text, QUOTED_NAMES)]) {
      found.note(packageOfSpecifier(specifier), 'config', file);
    }
  }
}

function scanScripts(found: Found, scripts: ReadonlyMap<string, string>, bins: ReadonlyMap<string, readonly string[]>): void {
  const owners = new Map<string, string>();
  for (const [name, commands] of bins) {
    for (const command of commands) {
      owners.set(command, name);
    }
  }
  for (const command of scripts.values()) {
    for (const word of command.split(/[\s;&|()]+/)) {
      found.note(owners.get(word), 'scripts', 'package.json');
    }
  }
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
  scanConfig(found, input.config.tree, input.config.file);
  scanFiles(found, input.root);
  scanScripts(found, input.scripts, input.bins);
  return { uses: found.uses, files: found.files, complete: found.complete };
}
