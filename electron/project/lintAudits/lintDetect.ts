// Which of ESLint, Stylelint and Lighthouse CI a project has (docs/lint-audits.md, "Setup states"): the package
// installed where the project's package manager put it (installFolders: the project up to its workspace root, never
// above), the config file each tool would read, in the tool's own order, and Stacki's include file beside it. A config
// written as data is read here; a config written as code is never parsed: its rules come from the tool itself.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as YAML from 'yaml';
import { toRecord } from '../../../shared/core/record';
import type { LintDataFormat, LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { LINT_TOOL_PACKAGE } from '../../../shared/properties/lintAudits/lintRecommended';
import { LINT_MANAGED_FILES, packageJsonKey, type LintConfigFile } from '../../../shared/properties/lintAudits/lintRulePlan';
import { installFolders } from '../../lib/installFolders';
import { isPathWithin } from '../../lib/platform';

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
}

const BIN_NAME: Readonly<Record<LintTool, string>> = { eslint: 'eslint', stylelint: 'stylelint', lighthouse: 'lhci' };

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

/** A tool's package in the nearest install folder that has it, with its bin script. */
export function installedTool(root: string, tool: LintTool, homePath: string = os.homedir()): InstalledTool | undefined {
  const packageName = LINT_TOOL_PACKAGE[tool];
  for (const folder of installFolders(root, homePath)) {
    const directory = path.join(folder, 'node_modules', ...packageName.split('/'));
    const manifestText = readText(path.join(directory, 'package.json'));
    if (manifestText === undefined) {
      continue;
    }
    const manifest = toRecord(parseConfigText(manifestText, 'json'));
    const version = manifest?.['version'];
    const bin = manifest?.['bin'];
    const relative = typeof bin === 'string' ? bin : toRecord(bin)?.[BIN_NAME[tool]];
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
  const config = findConfig(root, tool);
  const eslintSystem = config !== undefined && (config.file.startsWith('.eslintrc') || config.file === 'package.json') ? 'eslintrc' : 'flat';
  const includeName = LINT_MANAGED_FILES[tool].include;
  const includeText = readText(path.join(root, includeName));
  // The config reads the include when it names it: `import … from './eslint.stacki.mjs'`, an `extends` entry, a require.
  const referenceName = tool === 'eslint' ? LINT_MANAGED_FILES.eslint.loader : includeName;
  const configText = config === undefined ? undefined : (config.text ?? readText(path.join(root, config.file)));
  const managed = includeText === undefined ? undefined : { file: includeName, text: includeText, referenced: configText?.includes(referenceName) ?? false };
  return { tool, installed: installedTool(root, tool, homePath), config, eslintSystem, managed };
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
