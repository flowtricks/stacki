// What detection reads from a project, within bounds (docs/formatting.md, "Detection order"): the root's names, its
// package.json, the small config files a formatter or .editorconfig keeps there, and the installed versions of the
// formatter packages. Nothing here runs project code; the decisions are the pure functions in
// shared/properties/formatting/formatterDetection.ts.

import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { installedPackageFolder } from '../../lib/installFolders';
import { FORMATTER_FACT_LIMITS, factFileNames, type FormatterFacts } from '../../../shared/properties/formatting/formatterDetection';
import { FORMATTERS, FORMATTER_IDS } from '../../../shared/properties/formatting/formatterRegistry';
import { FORMATTING_FILE } from '../../../shared/properties/formatting/formattingSetting';

/** Package names whose installed version matters: every runner and every plugin the registry names. */
export function formatterPackages(): readonly string[] {
  const names = new Set<string>();
  for (const id of FORMATTER_IDS) {
    for (const runner of FORMATTERS[id].runners) {
      names.add(runner.packageName);
    }
    for (const plugin of Object.values(FORMATTERS[id].pluginExtensions)) {
      names.add(plugin.packageName);
    }
  }
  return [...names];
}

export function readFormatterFacts(root: string): FormatterFacts {
  assert(path.isAbsolute(root), 'readFormatterFacts: the project root is absolute');
  const rootNames = factFileNames().filter((name) => isFile(path.join(root, name)));
  const configTexts: Record<string, string> = {};
  for (const name of rootNames) {
    const source = smallText(path.join(root, name));
    if (source !== undefined) {
      configTexts[name] = source;
    }
  }
  const manifest = smallText(path.join(root, 'package.json'));
  const installed: Record<string, string> = {};
  for (const name of formatterPackages()) {
    const version = installedVersion(root, name);
    if (version !== undefined) {
      installed[name] = version;
    }
  }
  assert(rootNames.length <= FORMATTER_FACT_LIMITS.rootNamesMax, 'readFormatterFacts: the root listing is bounded');
  return { rootNames, packageJson: manifest === undefined ? undefined : parsedJson(manifest), configTexts, installed };
}

/** `.stacki/formatting.json`'s text, or undefined when it is absent or larger than any setting file. */
export function readFormattingSource(root: string): string | undefined {
  return smallText(path.join(root, ...FORMATTING_FILE.split('/')));
}

/** The installed package's version from its own package.json, or undefined when it is not installed. */
export function installedVersion(root: string, packageName: string): string | undefined {
  // In a workspace a formatter is often a dependency of the root alone, which is where it is installed.
  const folder = installedPackageFolder(root, packageName);
  const manifest = folder === undefined ? undefined : smallText(path.join(folder, 'package.json'));
  const version = toRecord(manifest === undefined ? undefined : parsedJson(manifest))?.['version'];
  return typeof version === 'string' && version.length > 0 && version.length <= 64 ? version : undefined;
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function smallText(file: string): string | undefined {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) {
      return undefined;
    }
    if (stat.size > FORMATTER_FACT_LIMITS.configBytesMax) {
      return undefined;
    }
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
}

function parsedJson(source: string): unknown {
  try {
    const parsed: unknown = JSON.parse(source);
    return parsed;
  } catch {
    return undefined;
  }
}
