// Design mode (experimental, removable: docs/design-mode/REMOVE.md): the config files above a site that its own
// tsconfig builds on.
//
// In a workspace a site's tsconfig.json often extends one at the root, which holds the import aliases. Without it in
// the copy those imports do not resolve and the page does not load. TypeScript's own parser follows `extends`, so the
// files found are the ones it would read, and no other: not `references`, `include`, `files` or `paths`.
//
// What a config names is not trusted. A file is read, and copied, only when it is JSON by name, holds no secret by
// name, and is really in the workspace once every link is followed. The chain ends at a file that is not.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isPathWithin } from '../../lib/platform';
import { isSecretFile } from './designSecrets';

const CONFIG_NAMES = ['tsconfig.json', 'jsconfig.json'] as const;

export interface ExtendedConfig {
  /** Where the chain names it: its place in the copy. */
  readonly named: string;
  /** The file itself, every link followed. */
  readonly real: string;
}

/** The files of the workspace, outside the site and its packages, that the site's tsconfig or jsconfig extends. */
export function extendedConfigs(realRoot: string, workspaceRoot: string): readonly ExtendedConfig[] {
  const found = new Map<string, ExtendedConfig>();
  for (const name of CONFIG_NAMES) {
    for (const file of extendedFiles(path.join(realRoot, name), workspaceRoot)) {
      const named = path.resolve(file);
      // The site and its packages are copied already.
      const copied = isPathWithin(realRoot, named) || named.split(path.sep).includes('node_modules');
      const real = copied ? undefined : readableConfig(named, workspaceRoot);
      if (real !== undefined && isPathWithin(workspaceRoot, named)) {
        found.set(named, { named, real });
      }
    }
  }
  return [...found.values()];
}

function extendedFiles(config: string, workspaceRoot: string): readonly string[] {
  const readFile = (file: string): string | undefined => {
    const real = readableConfig(file, workspaceRoot);
    return real === undefined ? undefined : fs.readFileSync(real, 'utf8');
  };
  if (readableConfig(config, workspaceRoot) === undefined) {
    return [];
  }
  const source = ts.readJsonConfigFile(config, readFile);
  const host: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    fileExists: (file) => readableConfig(file, workspaceRoot) !== undefined,
    readFile,
    readDirectory: () => [],
  };
  ts.parseJsonSourceFileConfigFileContent(source, host, path.dirname(config), undefined, config);
  return source.extendedSourceFiles ?? [];
}

/** The real file `file` names, when a config chain may read it; undefined for anything else. */
function readableConfig(file: string, workspaceRoot: string): string | undefined {
  try {
    const real = fs.realpathSync.native(file);
    if (!isPathWithin(workspaceRoot, real) || !fs.statSync(real).isFile()) {
      return undefined;
    }
    const names = [path.basename(file), path.basename(real)];
    return names.every((name) => name.endsWith('.json') && !isSecretFile(name)) ? real : undefined;
  } catch {
    return undefined; // Not there, or not readable.
  }
}
