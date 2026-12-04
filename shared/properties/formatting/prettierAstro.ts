// Astro support for Prettier (docs/formatting.md, "Astro files"): `.astro` is the main file type of every Stacki project,
// and Prettier formats it only through `prettier-plugin-astro`, registered in the project's own Prettier config (the
// plugin's README: `plugins: ['prettier-plugin-astro']` and an `overrides` entry giving `*.astro` the `astro` parser).
// Pure: whether a project has that, and how to add it to the config it keeps, preserving the config's own form.

import { assert } from '../../core/assert';
import { toRecord } from '../../core/record';
import { parseJsonc } from './codeStyle';
import type { FormatterFacts } from './formatterDetection';
import { FORMATTERS } from './formatterRegistry';

export const ASTRO_PLUGIN = 'prettier-plugin-astro';

export type { PrettierAstroState } from './formattingTypes';
import type { PrettierAstroState } from './formattingTypes';

/** The config edit that registers the plugin: a file to write, or lines to show a person when the config is code. */
export type AstroConfigPlan =
  | { readonly kind: 'configured' }
  | { readonly kind: 'write'; readonly file: string; readonly text: string }
  | { readonly kind: 'manual'; readonly file: string; readonly snippet: string; readonly language: 'javascript' | 'yaml' | 'toml' };

const OVERRIDE = { files: '*.astro', options: { parser: 'astro' } } as const;

/** Whether Prettier can format `.astro` in this project, from its facts. */
export function prettierAstroState(facts: FormatterFacts): PrettierAstroState {
  const configured = astroConfigured(facts);
  if (facts.installed[ASTRO_PLUGIN] === undefined) {
    return 'not-installed';
  }
  return configured ? 'ready' : 'not-configured';
}

/** Whether the project's Prettier config names the plugin. A config that is code is read as text; a shared config package is trusted. */
export function astroConfigured(facts: FormatterFacts): boolean {
  const file = FORMATTERS.prettier.configFiles.find((name) => facts.rootNames.includes(name));
  if (file !== undefined) {
    const text = facts.configTexts[file];
    return text !== undefined && text.includes(ASTRO_PLUGIN);
  }
  const key = toRecord(facts.packageJson)?.['prettier'];
  if (typeof key === 'string') {
    return key.length > 0;
  }
  return JSON.stringify(toRecord(key)?.['plugins'] ?? []).includes(ASTRO_PLUGIN);
}

/** How to register the plugin in the config the project keeps: JSON files and the package.json key are edited, code is shown. */
export function planAstroConfig(facts: FormatterFacts, manifestSource: string | undefined): AstroConfigPlan {
  if (astroConfigured(facts)) {
    return { kind: 'configured' };
  }
  const file = FORMATTERS.prettier.configFiles.find((name) => facts.rootNames.includes(name));
  if (file === undefined) {
    const manifest = manifestSource === undefined ? undefined : toRecord(parseJsonc(manifestSource));
    const key = toRecord(manifest?.['prettier']);
    if (manifest !== undefined && key !== undefined && manifestSource !== undefined) {
      const text = jsonText({ ...manifest, prettier: withAstro(key) }, manifestSource);
      return { kind: 'write', file: 'package.json', text };
    }
    // No config at all (Prettier is only in the manifest): the plugin's recommended .prettierrc.
    const created = FORMATTERS.prettier.scaffold.configFile;
    assert(created !== undefined, 'planAstroConfig: Prettier scaffolds a config');
    return { kind: 'write', file: created.name, text: created.text };
  }
  const source = facts.configTexts[file];
  const isJson = file === '.prettierrc' || file.endsWith('.json') || file.endsWith('.json5');
  const parsed = source === undefined || !isJson ? undefined : toRecord(parseStrictJson(source));
  if (parsed !== undefined && source !== undefined) {
    return { kind: 'write', file, text: jsonText(withAstro(parsed), source) };
  }
  return { kind: 'manual', file, ...manualSnippet(file) };
}

function withAstro(config: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  const plugins: readonly unknown[] = Array.isArray(config['plugins']) ? config['plugins'] : [];
  const overrides: readonly unknown[] = Array.isArray(config['overrides']) ? config['overrides'] : [];
  const next = { ...config, plugins: [...plugins, ASTRO_PLUGIN], overrides: [...overrides, OVERRIDE] };
  assert(next.plugins.includes(ASTRO_PLUGIN), 'withAstro: the plugin is registered');
  assert(next.overrides.length === overrides.length + 1, 'withAstro: one override is added');
  return next;
}

// The lines a person adds by hand to a config written as code or YAML/TOML, in that file's own syntax.
function manualSnippet(file: string): { readonly snippet: string; readonly language: 'javascript' | 'yaml' | 'toml' } {
  if (file.endsWith('.yaml') || file.endsWith('.yml') || file === '.prettierrc') {
    // YAML's flow style: valid YAML that reads (and is highlighted) like the JSON a person knows.
    return { language: 'yaml', snippet: `plugins: ["${ASTRO_PLUGIN}"]\noverrides: [{ files: "*.astro", options: { parser: "astro" } }]\n` };
  }
  if (file.endsWith('.toml')) {
    return { language: 'toml', snippet: `plugins = ["${ASTRO_PLUGIN}"]\n\n[[overrides]]\nfiles = "*.astro"\n\n[overrides.options]\nparser = "astro"\n` };
  }
  return {
    language: 'javascript',
    snippet: `plugins: ['${ASTRO_PLUGIN}'],\noverrides: [\n  {\n    files: '*.astro',\n    options: { parser: 'astro' },\n  },\n],\n`,
  };
}

function parseStrictJson(source: string): unknown {
  try {
    return JSON.parse(source) as unknown;
  } catch {
    return undefined;
  }
}

// The value as JSON in the file's own indentation (two spaces when it has none) and its own final line break.
function jsonText(value: unknown, source: string): string {
  const indent = /\n([ \t]+)"/.exec(source)?.[1] ?? 2;
  return `${JSON.stringify(value, undefined, indent)}${source.endsWith('\n') ? '\n' : ''}`;
}
