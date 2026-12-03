// Which formatter a project already uses, and which one Stacki runs for it (docs/formatting.md, "Detection order").
// Pure: main gathers the facts (root names, package.json, small config files) within bounds; this decides.

import { assert } from '../../core/assert';
import { toRecord } from '../../core/record';
import { mergedStyle, styleFromBiomeSource, styleFromEditorConfig, styleFromOxfmtSource, styleFromPrettierOptions, styleFromPrettierSource } from './codeStyle';
import { FORMATTERS, FORMATTER_IDS, type CodeStyle, type FormatterId } from './formatterRegistry';
import type { FormatterChoice } from './formattingSetting';

/** What main read from the project root. Absent text means the file is not there, too large, or was not read. */
export interface FormatterFacts {
  /** Which of factFileNames() are files in the project root, at most FORMATTER_FACT_LIMITS.rootNamesMax. */
  readonly rootNames: readonly string[];
  /** `package.json`, parsed; undefined when absent or unreadable. */
  readonly packageJson: unknown;
  /** The text of the small config files that were read, by root name. */
  readonly configTexts: Readonly<Record<string, string>>;
  /** Packages installed in the project's node_modules that matter here, with their versions. */
  readonly installed: Readonly<Record<string, string>>;
}

export const FORMATTER_FACT_LIMITS = {
  rootNamesMax: 256,
  configBytesMax: 65_536,
} as const satisfies Record<string, number>;

/** Formatters Stacki does not run but recognises, so it never reformats their projects with another tool. */
export const OTHER_FORMATTERS = ['dprint', 'deno'] as const;
export type OtherFormatter = (typeof OTHER_FORMATTERS)[number];

export type DetectionSource = 'config' | 'manifest';

export type FormatterDetection =
  | { readonly kind: 'formatter'; readonly id: FormatterId; readonly source: DetectionSource; readonly file: string }
  | { readonly kind: 'other'; readonly name: OtherFormatter; readonly file: string }
  | { readonly kind: 'none' };

/** Why a project formats with nothing, for the tooltip that says so. */
export type NoFormatterReason = 'setting' | 'other' | 'nothing' | 'not-installed';

export type ResolvedFormatter =
  | { readonly kind: 'formatter'; readonly id: FormatterId; readonly packageName: string; readonly version: string }
  | { readonly kind: 'none'; readonly reason: NoFormatterReason; readonly id?: FormatterId; readonly other?: OtherFormatter };

const DPRINT_FILES = ['dprint.json', '.dprint.json', 'dprint.jsonc', '.dprint.jsonc'] as const;
const DENO_FILES = ['deno.json', 'deno.jsonc'] as const;
export const VITE_CONFIG_FILES = ['vite.config.ts', 'vite.config.mts', 'vite.config.js', 'vite.config.mjs', 'vite.config.cts', 'vite.config.cjs'] as const;

/**
 * Every root name detection or style looks at: main checks exactly these, so a root with thousands of entries costs
 * the same as an empty one and no name is missed by a cap.
 */
export function factFileNames(): readonly string[] {
  const names = new Set<string>(['.editorconfig', ...DPRINT_FILES, ...DENO_FILES, ...VITE_CONFIG_FILES]);
  for (const id of FORMATTER_IDS) {
    for (const file of FORMATTERS[id].configFiles) {
      names.add(file);
    }
  }
  assert(names.size <= FORMATTER_FACT_LIMITS.rootNamesMax, 'factFileNames: the names fit the bound');
  assert(!names.has('package.json'), 'factFileNames: the manifest is read on its own');
  return [...names];
}

/** The formatter the project uses, in the documented order: own config, a formatter Stacki does not run, the manifest. */
export function detectFormatter(facts: FormatterFacts): FormatterDetection {
  assert(facts.rootNames.length <= FORMATTER_FACT_LIMITS.rootNamesMax, 'detectFormatter: the root listing is bounded');
  const names = new Set(facts.rootNames);
  const manifest = toRecord(facts.packageJson);
  for (const id of FORMATTER_IDS) {
    const found = configOf(id, names, facts, manifest);
    if (found !== undefined) {
      return { kind: 'formatter', id, source: 'config', file: found };
    }
  }
  const dprint = DPRINT_FILES.find((file) => names.has(file));
  if (dprint !== undefined) {
    return { kind: 'other', name: 'dprint', file: dprint };
  }
  const deno = DENO_FILES.find((file) => names.has(file) && denoFormats(facts.configTexts[file]));
  if (deno !== undefined) {
    return { kind: 'other', name: 'deno', file: deno };
  }
  const dependencies = { ...toRecord(manifest?.['dependencies']), ...toRecord(manifest?.['devDependencies']) };
  for (const id of FORMATTER_IDS) {
    const listed = FORMATTERS[id].packages.find((name) => Object.hasOwn(dependencies, name));
    if (listed !== undefined) {
      return { kind: 'formatter', id, source: 'manifest', file: 'package.json' };
    }
  }
  if (Object.hasOwn(dependencies, 'dprint')) {
    return { kind: 'other', name: 'dprint', file: 'package.json' };
  }
  return { kind: 'none' };
}

/**
 * The formatter Stacki runs: the person's choice, else the project's own, else Prettier when it is installed. A
 * formatter chosen or detected but not installed formats nothing, and says so.
 */
export function resolveFormatter(choice: FormatterChoice, detection: FormatterDetection, installed: Readonly<Record<string, string>>): ResolvedFormatter {
  if (choice === 'none') {
    return { kind: 'none', reason: 'setting' };
  }
  if (choice !== 'project') {
    return installedRunner(choice, installed);
  }
  switch (detection.kind) {
    case 'formatter':
      return installedRunner(detection.id, installed);
    case 'other':
      return { kind: 'none', reason: 'other', other: detection.name };
    case 'none': {
      const prettier = installedRunner('prettier', installed);
      return prettier.kind === 'formatter' ? prettier : { kind: 'none', reason: 'nothing' };
    }
    default: {
      const exhaustive: never = detection;
      return exhaustive;
    }
  }
}

/** The project's style: the formatter's own config, then .editorconfig, then the formatter's defaults. */
export function styleOfProject(facts: FormatterFacts, resolved: ResolvedFormatter): CodeStyle {
  const editorConfig = facts.configTexts['.editorconfig'];
  const fromEditorConfig = editorConfig === undefined ? {} : styleFromEditorConfig(editorConfig);
  if (resolved.kind === 'none') {
    return fromEditorConfig;
  }
  const own = ownStyle(resolved.id, facts);
  const style = mergedStyle(mergedStyle(own, fromEditorConfig), FORMATTERS[resolved.id].defaults);
  assert(style.tabWidth !== undefined, 'styleOfProject: a running formatter always has a tab width');
  return style;
}

function installedRunner(id: FormatterId, installed: Readonly<Record<string, string>>): ResolvedFormatter {
  for (const runner of FORMATTERS[id].runners) {
    const version = installed[runner.packageName];
    if (version !== undefined) {
      return { kind: 'formatter', id, packageName: runner.packageName, version };
    }
  }
  return { kind: 'none', reason: 'not-installed', id };
}

function configOf(
  id: FormatterId,
  names: ReadonlySet<string>,
  facts: FormatterFacts,
  manifest: Readonly<Record<string, unknown>> | undefined,
): string | undefined {
  const entry = FORMATTERS[id];
  const file = entry.configFiles.find((name) => names.has(name));
  if (file !== undefined) {
    return file;
  }
  if (entry.packageJsonKey !== undefined && manifest !== undefined && manifestKeyConfigures(manifest[entry.packageJsonKey])) {
    return 'package.json';
  }
  const viteConfigPackage = entry.viteConfigPackage;
  if (viteConfigPackage !== undefined) {
    return VITE_CONFIG_FILES.find((name) => names.has(name) && importsPackage(facts.configTexts[name], viteConfigPackage));
  }
  return undefined;
}

// package.json's `prettier` is an options object or the name of a shared config.
function manifestKeyConfigures(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.length > 0;
  }
  return toRecord(value) !== undefined;
}

// `from 'vite-plus'` or `require("vite-plus")`, not a mention in a comment's prose.
function importsPackage(source: string | undefined, packageName: string): boolean {
  if (source === undefined) {
    return false;
  }
  return source.includes(`'${packageName}'`) || source.includes(`"${packageName}"`);
}

function denoFormats(source: string | undefined): boolean {
  return source !== undefined && /"fmt"\s*:/.test(source);
}

function ownStyle(id: FormatterId, facts: FormatterFacts): CodeStyle {
  const file = FORMATTERS[id].configFiles.find((name) => facts.configTexts[name] !== undefined);
  const text = file === undefined ? undefined : facts.configTexts[file];
  switch (id) {
    case 'prettier': {
      if (file !== undefined && text !== undefined) {
        return styleFromPrettierSource(text, file);
      }
      return styleFromPrettierOptions(toRecord(facts.packageJson)?.['prettier']);
    }
    case 'biome':
      return text === undefined ? {} : styleFromBiomeSource(text);
    case 'vite-plus':
      return text === undefined ? {} : styleFromOxfmtSource(text);
    default: {
      const exhaustive: never = id;
      return exhaustive;
    }
  }
}
