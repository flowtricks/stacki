// The code formatters Stacki can run for a project (docs/formatting.md). This table is the only place a formatter is
// described: detection, the stdin call, the file types, the new-project scaffold, the logo and the defaults all read it,
// so adding one (dprint, deno fmt) is an entry here plus its words and nothing else in Stacki.
//
// Stacki never bundles a formatter: a runner names the package the PROJECT installed, and main runs that package's
// own bin entry with the text on stdin (electron/project/formatting/formatRunner.ts).
// i18n-ignore-file: formatter names, package names, file names and CLI flags, spelled as the tools spell them.

import { assert } from '../../core/assert';

export const FORMATTER_IDS = ['prettier', 'biome', 'vite-plus'] as const;
export type FormatterId = (typeof FORMATTER_IDS)[number];

/** `hidden`: kept in the table but never offered, for an entry whose CLI is not verified yet. */
export type FormatterStatus = 'available' | 'hidden';

/** Indentation and line width: what an editor and a formatter agree on. Absent fields are unknown. */
export interface CodeStyle {
  readonly useTabs?: boolean;
  readonly tabWidth?: number;
  readonly printWidth?: number;
}

/** A package that can run the formatter, and how it reads stdin for a file at `path` (project-relative). */
export interface FormatterRunner {
  readonly packageName: string;
  /** The key of the package's `bin` field. */
  readonly bin: string;
  readonly stdinArguments: (path: string) => readonly string[];
}

export interface FormatterScaffold {
  readonly devDependencies: Readonly<Record<string, string>>;
  /** One config file written only when the project has no configuration for this formatter yet. */
  readonly configFile: { readonly name: string; readonly text: string } | undefined;
}

export interface FormatterEntry {
  readonly id: FormatterId;
  readonly label: string;
  /** A slug of the app's brand marks (src/ui/brandLogos/brandLogoTable.ts); a test holds every entry to one. */
  readonly logo: string;
  readonly status: FormatterStatus;
  readonly runners: readonly FormatterRunner[];
  /** Lower-case extensions with the dot. */
  readonly extensions: readonly string[];
  /**
   * Extensions formatted only through a plugin package, installed and registered in the project's own config (the
   * formatter resolves it there, from the project's node_modules): Prettier's `.astro` (prettierAstro.ts).
   */
  readonly pluginExtensions: Readonly<Record<string, { readonly packageName: string }>>;
  /** Root file names that are this formatter's configuration. */
  readonly configFiles: readonly string[];
  /** A `package.json` key that configures it. */
  readonly packageJsonKey: string | undefined;
  /** Root `vite.config.*` that imports this package configures it (Vite+'s `fmt` block). */
  readonly viteConfigPackage: string | undefined;
  /** Packages whose presence in the manifest means the project uses it. */
  readonly packages: readonly string[];
  readonly defaults: Required<CodeStyle>;
  readonly scaffold: FormatterScaffold;
  /** Package name prefixes that are this formatter's plugins (`prettier-plugin-…`): removed with it when a new site swaps it out. */
  readonly pluginPrefixes: readonly string[];
  /** Its ignore files, removed with it when a new site swaps it out. */
  readonly ignoreFiles: readonly string[];
  /** Its VS Code extension: the `editor.defaultFormatter` id and the extension a project recommends. */
  readonly editor: { readonly formatterId: string; readonly recommendation: string };
  /**
   * Its command in a package.json script: the words a step starts with (`commands`), the flags that make a step a
   * check rather than a write (`checkFlags`), and the scripts a swapped-in formatter writes in their place.
   */
  readonly script: {
    readonly commands: readonly string[];
    readonly checkFlags: readonly string[];
    readonly write: string;
    readonly check: string;
  };
}

const SCRIPT_EXTENSIONS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts'] as const;

// Prettier's recommended setup for Astro (the plugin's README): the plugin, and its parser for `.astro` files.
const PRETTIER_CONFIG_TEXT = `${JSON.stringify(
  { plugins: ['prettier-plugin-astro'], overrides: [{ files: '*.astro', options: { parser: 'astro' } }] },
  undefined,
  2,
)}\n`;

const BIOME_CONFIG_TEXT = `${JSON.stringify({ $schema: './node_modules/@biomejs/biome/configuration_schema.json', formatter: { enabled: true } }, undefined, 2)}\n`;

export const FORMATTERS: Readonly<Record<FormatterId, FormatterEntry>> = {
  prettier: {
    id: 'prettier',
    label: 'Prettier',
    logo: 'prettier',
    status: 'available',
    runners: [{ packageName: 'prettier', bin: 'prettier', stdinArguments: (path) => ['--stdin-filepath', path] }],
    extensions: [...SCRIPT_EXTENSIONS, '.json', '.jsonc', '.json5', '.css', '.scss', '.less', '.md', '.mdx', '.html', '.htm', '.vue', '.yaml', '.yml'],
    pluginExtensions: { '.astro': { packageName: 'prettier-plugin-astro' } },
    configFiles: [
      '.prettierrc',
      '.prettierrc.json',
      '.prettierrc.json5',
      '.prettierrc.yaml',
      '.prettierrc.yml',
      '.prettierrc.toml',
      '.prettierrc.js',
      '.prettierrc.cjs',
      '.prettierrc.mjs',
      '.prettierrc.ts',
      '.prettierrc.cts',
      '.prettierrc.mts',
      'prettier.config.js',
      'prettier.config.cjs',
      'prettier.config.mjs',
      'prettier.config.ts',
      'prettier.config.cts',
      'prettier.config.mts',
    ],
    packageJsonKey: 'prettier',
    viteConfigPackage: undefined,
    packages: ['prettier'],
    defaults: { useTabs: false, tabWidth: 2, printWidth: 80 },
    scaffold: {
      devDependencies: { prettier: '^3.10.2', 'prettier-plugin-astro': '^1.1.2' },
      configFile: { name: '.prettierrc', text: PRETTIER_CONFIG_TEXT },
    },
    pluginPrefixes: ['prettier-plugin-', '@prettier/plugin-'],
    ignoreFiles: ['.prettierignore'],
    editor: { formatterId: 'esbenp.prettier-vscode', recommendation: 'esbenp.prettier-vscode' },
    script: { commands: ['prettier'], checkFlags: ['--check', '-c', '--list-different', '-l'], write: 'prettier --write .', check: 'prettier --check .' },
  },
  biome: {
    id: 'biome',
    label: 'Biome',
    logo: 'biome',
    status: 'available',
    runners: [{ packageName: '@biomejs/biome', bin: 'biome', stdinArguments: (path) => ['format', `--stdin-file-path=${path}`] }],
    // Biome formats an Astro file's frontmatter; its HTML formatting is still experimental, so HTML is left out.
    extensions: [...SCRIPT_EXTENSIONS, '.json', '.jsonc', '.css', '.graphql', '.astro'],
    pluginExtensions: {},
    configFiles: ['biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc'],
    packageJsonKey: undefined,
    viteConfigPackage: undefined,
    packages: ['@biomejs/biome'],
    defaults: { useTabs: true, tabWidth: 2, printWidth: 80 },
    scaffold: {
      devDependencies: { '@biomejs/biome': '^2.6.10' },
      configFile: { name: 'biome.json', text: BIOME_CONFIG_TEXT },
    },
    pluginPrefixes: [],
    ignoreFiles: [],
    editor: { formatterId: 'biomejs.biome', recommendation: 'biomejs.biome' },
    // `biome format` only reports unless told to write (biomejs.dev/reference/cli).
    script: { commands: ['biome format'], checkFlags: [], write: 'biome format --write .', check: 'biome format .' },
  },
  'vite-plus': {
    id: 'vite-plus',
    label: 'Vite+',
    logo: 'vite',
    status: 'available',
    // `vp fmt` is Oxfmt behind Vite+'s config (viteplus.dev/guide/fmt); a project with Oxfmt alone runs it directly.
    runners: [
      { packageName: 'vite-plus', bin: 'vp', stdinArguments: (path) => ['fmt', `--stdin-filepath=${path}`] },
      { packageName: 'oxfmt', bin: 'oxfmt', stdinArguments: (path) => [`--stdin-filepath=${path}`] },
    ],
    // Oxfmt has no Astro support (oxc.rs/docs/guide/usage/formatter).
    extensions: [...SCRIPT_EXTENSIONS, '.json', '.jsonc', '.json5', '.css', '.scss', '.less', '.md', '.mdx', '.html', '.vue', '.yaml', '.yml', '.toml'],
    pluginExtensions: {},
    configFiles: ['.oxfmtrc.json', '.oxfmtrc.jsonc', 'oxfmt.config.ts', 'oxfmt.config.mts'],
    packageJsonKey: undefined,
    viteConfigPackage: 'vite-plus',
    packages: ['vite-plus', 'oxfmt'],
    defaults: { useTabs: false, tabWidth: 2, printWidth: 100 },
    // Formatting only: the bundler, dev server and test runner stay Astro's, so no vite.config is written.
    scaffold: { devDependencies: { 'vite-plus': '^1.9.0' }, configFile: undefined },
    pluginPrefixes: [],
    ignoreFiles: [],
    // viteplus.dev/guide/ide-integration: the extension pack, whose Oxc extension formats.
    editor: { formatterId: 'oxc.oxc-vscode', recommendation: 'VoidZero.vite-plus-extension-pack' },
    // `vp fmt` writes by default; `--check` reports (its help, crates/vp_cli_snapshots command_fmt_help).
    script: { commands: ['vp fmt', 'oxfmt'], checkFlags: ['--check', '--list-different'], write: 'vp fmt', check: 'vp fmt --check' },
  },
};

/** Formatters a person may choose: the entries whose CLI is verified. */
export const OFFERED_FORMATTERS: readonly FormatterId[] = FORMATTER_IDS.filter((id) => FORMATTERS[id].status === 'available');

/** A new project's choice: an offered formatter or none. Prettier is the default, for a designer who does not know the choices. */
export const CREATE_FORMATTERS = [...OFFERED_FORMATTERS, 'none'] as const;
export type CreateFormatter = FormatterId | 'none';
export const CREATE_FORMATTER_DEFAULT: CreateFormatter = 'prettier';

export function parseCreateFormatter(input: unknown): CreateFormatter {
  if (input === 'none') {
    return input;
  }
  const id = OFFERED_FORMATTERS.find((candidate) => candidate === input);
  if (id === undefined) {
    throw new Error(`Formatter: expected one of ${CREATE_FORMATTERS.join(', ')}`);
  }
  return id;
}

export function parseFormatterId(input: unknown): FormatterId {
  const id = FORMATTER_IDS.find((candidate) => candidate === input);
  if (id === undefined) {
    throw new Error(`Formatter: expected one of ${FORMATTER_IDS.join(', ')}`);
  }
  return id;
}

/** The lower-case extension of a path, with the dot, or '' when it has none. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  const extension = dot <= 0 ? '' : name.slice(dot).toLowerCase();
  assert(extension === '' || extension.startsWith('.'), 'extensionOf: an extension starts with a dot');
  assert(!extension.includes('/'), 'extensionOf: an extension is part of the name');
  return extension;
}

/**
 * Whether `entry` formats a file at `path`, given the packages the project installed: an extension of its own, or one
 * its plugin adds when that plugin is installed.
 */
export function formatterSupports(entry: FormatterEntry, path: string, installed: ReadonlySet<string>): boolean {
  const extension = extensionOf(path);
  if (extension === '') {
    return false;
  }
  if (entry.extensions.includes(extension)) {
    return true;
  }
  const plugin = entry.pluginExtensions[extension];
  return plugin !== undefined && installed.has(plugin.packageName);
}
