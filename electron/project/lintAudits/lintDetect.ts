// Which of ESLint, Oxlint, Stylelint and Lighthouse CI a project has (docs/lint-audits.md, "Setup states"): the package
// installed where the project's package manager put it (installFolders: the project up to its workspace root, never
// above), the config file each tool would read, in the tool's own order, and Stacki's include file beside it. A config
// written as data is read here; a config written as code is never parsed: its rules come from the tool itself. The one
// exception is a Vite+ `lint` block, read only as far as it is plain values (oxlintLiteralConfig.ts), so it can be edited.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as YAML from 'yaml';
import { toRecord } from '../../../shared/core/record';
import type { LintDataFormat, LintReadOnlyReason, LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { LINT_TOOL_PACKAGE, VITE_PLUS_PACKAGE } from '../../../shared/properties/lintAudits/lintRecommended';
import { LINT_MANAGED_FILES, lintIncludeFile, packageJsonKey, type LintConfigFile } from '../../../shared/properties/lintAudits/lintRulePlan';
import { installFolders } from '../../lib/installFolders';
import { isPathWithin } from '../../lib/platform';
import { readOxlintLiteral } from './oxlintLiteralConfig';

/** A tool's package as installed for the project. */
export interface InstalledTool {
  readonly version: string;
  /** The absolute path of the package's bin script, run under Node. */
  readonly entry: string;
}

/** The config a tool reads, found in its own lookup order, with its text when it is data. */
export type FoundConfig = LintConfigFile & { readonly text?: string };

export interface ToolDetection {
  readonly tool: LintTool;
  readonly installed: InstalledTool | undefined;
  readonly config: FoundConfig | undefined;
  /** ESLint: which config system the found config belongs to. */
  readonly eslintSystem: 'flat' | 'eslintrc';
  /** Stacki's include file, when it exists, and whether the project's config names it. */
  readonly managed: { readonly file: string; readonly text: string; readonly referenced: boolean } | undefined;
  /** Oxlint only (absent for the other tools): how it runs in this project, and whether the panel offers it. */
  readonly oxlint?: OxlintDetection;
}

/**
 * How Oxlint stands in a project. `vitePlus`: Vite+ runs it (`vp lint`, the `lint` block of vite.config). `offered`:
 * a Vite project (owner's decision: Oxlint is offered only there), or one that already has Oxlint installed or
 * configured, whose audits are never hidden. `vitePlusConfig`: the plain vite.config a first `lint` block may go in.
 * `readOnly`: why a config Stacki would edit is only read.
 */
export interface OxlintDetection {
  readonly vitePlus: boolean;
  readonly offered: boolean;
  readonly vitePlusConfig: string | undefined;
  readonly readOnly: LintReadOnlyReason | undefined;
}

const BIN_NAME: Readonly<Record<LintTool, string>> = { eslint: 'eslint', oxlint: 'oxlint', stylelint: 'stylelint', lighthouse: 'lhci' };

/** Vite's own lookup order for its config (and so Vite+'s, whose `lint` block Oxlint reads through `vp lint`). */
export const VITE_CONFIG_FILES = ['vite.config.js', 'vite.config.mjs', 'vite.config.ts', 'vite.config.cjs', 'vite.config.mts', 'vite.config.cts'] as const;

/** Oxlint's own lookup order for a config of its own (its binary's list, checked in 1.97.0). */
const OXLINT_CONFIG_FILES: readonly { readonly name: string; readonly form: 'code' | 'jsonc' }[] = [
  { name: '.oxlintrc.json', form: 'jsonc' },
  { name: '.oxlintrc.jsonc', form: 'jsonc' },
  { name: 'oxlint.config.ts', form: 'code' },
  { name: 'oxlint.config.mts', form: 'code' },
];

/** Config files in each tool's own lookup order: what the tool reads first wins. */
const CONFIG_FILES: Readonly<Record<LintTool, readonly { readonly name: string; readonly form: 'code' | LintDataFormat | 'json-or-yaml' }[]>> = {
  eslint: [
    { name: 'eslint.config.js', form: 'code' },
    { name: 'eslint.config.mjs', form: 'code' },
    { name: 'eslint.config.cjs', form: 'code' },
    { name: 'eslint.config.ts', form: 'code' },
    { name: 'eslint.config.mts', form: 'code' },
    { name: 'eslint.config.cts', form: 'code' },
    // The legacy system, read by ESLint 8 and by ESLint 9 with ESLINT_USE_FLAT_CONFIG=false; ESLint 10 removed it.
    { name: '.eslintrc.js', form: 'code' },
    { name: '.eslintrc.cjs', form: 'code' },
    { name: '.eslintrc.yaml', form: 'yaml' },
    { name: '.eslintrc.yml', form: 'yaml' },
    { name: '.eslintrc.json', form: 'json' },
    { name: '.eslintrc', form: 'json-or-yaml' },
    { name: 'package.json', form: 'package-json' },
  ],
  stylelint: [
    { name: 'package.json', form: 'package-json' },
    { name: '.stylelintrc', form: 'json-or-yaml' },
    { name: '.stylelintrc.json', form: 'json' },
    { name: '.stylelintrc.yaml', form: 'yaml' },
    { name: '.stylelintrc.yml', form: 'yaml' },
    { name: '.stylelintrc.js', form: 'code' },
    { name: '.stylelintrc.mjs', form: 'code' },
    { name: '.stylelintrc.cjs', form: 'code' },
    { name: 'stylelint.config.js', form: 'code' },
    { name: 'stylelint.config.mjs', form: 'code' },
    { name: 'stylelint.config.cjs', form: 'code' },
    { name: 'stylelint.config.ts', form: 'code' },
    { name: 'stylelint.config.mts', form: 'code' },
    { name: 'stylelint.config.cts', form: 'code' },
  ],
  // Oxlint's configs are found by findOxlintConfig: a Vite+ `lint` block comes first.
  oxlint: [],
  lighthouse: [
    { name: '.lighthouserc.cjs', form: 'code' },
    { name: 'lighthouserc.cjs', form: 'code' },
    { name: '.lighthouserc.mjs', form: 'code' },
    { name: 'lighthouserc.mjs', form: 'code' },
    { name: '.lighthouserc.js', form: 'code' },
    { name: 'lighthouserc.js', form: 'code' },
    { name: '.lighthouserc.json', form: 'json' },
    { name: 'lighthouserc.json', form: 'json' },
    { name: '.lighthouserc.yml', form: 'yaml' },
    { name: 'lighthouserc.yml', form: 'yaml' },
    { name: '.lighthouserc.yaml', form: 'yaml' },
    { name: 'lighthouserc.yaml', form: 'yaml' },
  ],
};

/** The parsed text of a data config: JSON, or YAML (which also reads JSON); undefined when it does not parse. */
export function parseConfigText(text: string, format: LintDataFormat): unknown {
  try {
    if (format === 'yaml') {
      const parsed: unknown = YAML.parse(text);
      return parsed;
    }
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

function readText(file: string): string | undefined {
  try {
    if (!fs.statSync(file).isFile()) {
      return undefined;
    }
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

function findConfig(root: string, tool: LintTool): FoundConfig | undefined {
  for (const candidate of CONFIG_FILES[tool]) {
    const text = readText(path.join(root, candidate.name));
    if (text === undefined) {
      continue;
    }
    if (candidate.form === 'code') {
      return { form: 'code', file: candidate.name };
    }
    if (candidate.form === 'package-json') {
      // package.json counts only when it holds the tool's key.
      const key = packageJsonKey(tool);
      const data = parseConfigText(text, 'json');
      if (key === undefined || toRecord(data)?.[key] === undefined) {
        continue;
      }
      return { form: 'data', file: candidate.name, format: 'package-json', data, text };
    }
    // `.eslintrc` / `.stylelintrc` without an extension may hold JSON or YAML; JSON is tried first, as the tools do.
    const format: LintDataFormat = candidate.form === 'json-or-yaml' ? (parseConfigText(text, 'json') === undefined ? 'yaml' : 'json') : candidate.form;
    return { form: 'data', file: candidate.name, format, data: parseConfigText(text, format), text };
  }
  return undefined;
}

/** A tool's package in the nearest install folder that has it, with its bin script (for Vite+, vite-plus's `vp`). */
export function installedTool(root: string, tool: LintTool, homePath: string = os.homedir(), runner: 'tool' | 'vite-plus' = 'tool'): InstalledTool | undefined {
  const packageName = runner === 'vite-plus' ? VITE_PLUS_PACKAGE : LINT_TOOL_PACKAGE[tool];
  const binName = runner === 'vite-plus' ? 'vp' : BIN_NAME[tool];
  for (const folder of installFolders(root, homePath)) {
    const directory = path.join(folder, 'node_modules', ...packageName.split('/'));
    const manifestText = readText(path.join(directory, 'package.json'));
    if (manifestText === undefined) {
      continue;
    }
    const manifest = toRecord(parseConfigText(manifestText, 'json'));
    const version = manifest?.['version'];
    const bin = manifest?.['bin'];
    const relative = typeof bin === 'string' ? bin : toRecord(bin)?.[binName];
    if (typeof version !== 'string' || typeof relative !== 'string') {
      return undefined;
    }
    const entry = path.resolve(directory, relative);
    // A bin that names a file outside its own package is not run.
    if (!isPathWithin(directory, entry) || readText(entry) === undefined) {
      return undefined;
    }
    return { version, entry };
  }
  return undefined;
}

/** Any package's version as installed for the project, or undefined. */
export function installedVersion(root: string, packageName: string, homePath: string = os.homedir()): string | undefined {
  for (const folder of installFolders(root, homePath)) {
    const manifestText = readText(path.join(folder, 'node_modules', ...packageName.split('/'), 'package.json'));
    if (manifestText !== undefined) {
      const version = toRecord(parseConfigText(manifestText, 'json'))?.['version'];
      return typeof version === 'string' ? version : undefined;
    }
  }
  return undefined;
}

export function detectTool(root: string, tool: LintTool, homePath: string = os.homedir()): ToolDetection {
  if (tool === 'oxlint') {
    return detectOxlint(root, homePath);
  }
  const config = findConfig(root, tool);
  const eslintSystem = config !== undefined && (config.file.startsWith('.eslintrc') || config.file === 'package.json') ? 'eslintrc' : 'flat';
  const includeName = lintIncludeFile(tool);
  const includeText = includeName === undefined ? undefined : readText(path.join(root, includeName));
  // The config reads the include when it names it: `import … from './eslint.stacki.mjs'`, an `extends` entry, a require.
  const referenceName = tool === 'eslint' ? LINT_MANAGED_FILES.eslint.loader : includeName;
  const configText = config === undefined ? undefined : (config.text ?? readText(path.join(root, config.file)));
  const managed =
    includeText === undefined || includeName === undefined || referenceName === undefined
      ? undefined
      : { file: includeName, text: includeText, referenced: configText?.includes(referenceName) ?? false };
  return { tool, installed: installedTool(root, tool, homePath), config, eslintSystem, managed };
}

// ----- Oxlint -----

/**
 * Oxlint in a project (docs/lint-audits.md, "Oxlint"). A Vite+ project (vite-plus declared or installed, or a vite.config
 * with a `lint` block) runs it as `vp lint`, which reads that block; when the block and `.oxlintrc.json` both exist, the
 * block wins, as Vite+ advises against a second config. Otherwise Oxlint's own config is found in its own order.
 */
function detectOxlint(root: string, homePath: string): ToolDetection {
  const viteConfig = firstViteConfig(root);
  const vite = viteConfig === undefined ? undefined : { file: viteConfig.file, reading: readOxlintLiteral(viteConfig.text, 'vite-lint', viteConfig.file) };
  const hasLintBlock = vite !== undefined && vite.reading.kind !== 'no-lint' && hasLintKey(vite.reading, viteConfig?.text ?? '');
  const vitePlus = declaresPackage(root, VITE_PLUS_PACKAGE, homePath) || installedVersion(root, VITE_PLUS_PACKAGE, homePath) !== undefined || hasLintBlock;
  let config: FoundConfig | undefined;
  let readOnly: LintReadOnlyReason | undefined;
  if (vitePlus && vite !== undefined && hasLintBlock) {
    if (vite.reading.kind === 'data') {
      config = { form: 'data', file: vite.file, format: 'vite-lint', data: vite.reading.value, text: viteConfig?.text ?? '' };
    } else {
      config = { form: 'code', file: vite.file };
      readOnly = 'vite-lint-code';
    }
  }
  config ??= findOxlintConfig(root);
  const vitePlusConfig = vitePlus && config === undefined && vite?.reading.kind === 'no-lint' && vite.reading.editable ? vite.file : undefined;
  const installed = installedTool(root, 'oxlint', homePath, vitePlus ? 'vite-plus' : 'tool');
  const offered = installed !== undefined || config !== undefined || vitePlus || isViteProject(root, homePath);
  return {
    tool: 'oxlint',
    installed,
    config,
    eslintSystem: 'flat',
    managed: undefined,
    oxlint: { vitePlus, offered, vitePlusConfig, readOnly },
  };
}

// A vite.config read as code still has a `lint` block when its text names one at the top level of its export; the literal
// reader says `code` for both "a lint block built with code" and "an export Stacki cannot read", so the text decides.
function hasLintKey(reading: ReturnType<typeof readOxlintLiteral>, text: string): boolean {
  if (reading.kind === 'data') {
    return true;
  }
  return /(^|[\s,{])['"]?lint['"]?\s*:/m.test(text);
}

function firstViteConfig(root: string): { readonly file: string; readonly text: string } | undefined {
  for (const file of VITE_CONFIG_FILES) {
    const text = readText(path.join(root, file));
    if (text !== undefined) {
      return { file, text };
    }
  }
  return undefined;
}

function findOxlintConfig(root: string): FoundConfig | undefined {
  for (const candidate of OXLINT_CONFIG_FILES) {
    const text = readText(path.join(root, candidate.name));
    if (text === undefined) {
      continue;
    }
    if (candidate.form === 'code') {
      return { form: 'code', file: candidate.name };
    }
    const reading = readOxlintLiteral(text, 'jsonc', candidate.name);
    // A file that does not read as JSON is still Oxlint's config: Oxlint itself says what is wrong (config-error).
    return { form: 'data', file: candidate.name, format: 'jsonc', data: reading.kind === 'data' ? reading.value : undefined, text };
  }
  return undefined;
}

/**
 * A Vite project (owner's decision, 2026-12-07: Oxlint is offered only there): `vite` or `vite-plus` in the
 * dependencies or devDependencies of the project's package.json or its workspace root's (installFolders), or a
 * vite.config.* in the project.
 */
export function isViteProject(root: string, homePath: string = os.homedir()): boolean {
  if (firstViteConfig(root) !== undefined) {
    return true;
  }
  return declaresPackage(root, 'vite', homePath) || declaresPackage(root, VITE_PLUS_PACKAGE, homePath);
}

/** Whether a package.json from the project up to its workspace root declares the package as a dependency. */
function declaresPackage(root: string, name: string, homePath: string): boolean {
  for (const folder of installFolders(root, homePath)) {
    const manifest = toRecord(parseConfigText(readText(path.join(folder, 'package.json')) ?? '', 'json'));
    for (const section of ['dependencies', 'devDependencies']) {
      if (toRecord(manifest?.[section])?.[name] !== undefined) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Whether Lighthouse CI could find a Chrome, in its own order (its docs, "chromePath"): CHROME_PATH, then the usual
 * install places. Only looks for the file; nothing is launched.
 */
export function chromeInstalled(environment: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): boolean {
  const declared = environment['CHROME_PATH'];
  if (declared !== undefined && declared.length > 0) {
    return readText(declared) !== undefined || fs.existsSync(declared);
  }
  return chromeCandidates(environment, platform).some((candidate) => fs.existsSync(candidate));
}

function chromeCandidates(environment: NodeJS.ProcessEnv, platform: NodeJS.Platform): readonly string[] {
  if (platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    ];
  }
  if (platform === 'win32') {
    const folders = [environment['LOCALAPPDATA'], environment['PROGRAMFILES'], environment['PROGRAMFILES(X86)']].filter(
      (folder): folder is string => folder !== undefined,
    );
    return folders.map((folder) => path.join(folder, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'];
}
