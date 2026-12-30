// The config files above a site that its own tsconfig builds on.
//
// In a workspace a site's tsconfig.json often extends one at the root, which holds the import aliases. A copy of the
// site made without it cannot resolve those imports (Design mode's sandbox, Studio's CMS stage). TypeScript's own parser follows `extends`, so the
// files found are the ones it would read, and no other: not `references`, `include`, `files` or `paths`.
//
// What a config names is not trusted. A file is read, and copied, only when it is JSON by name, holds no secret by
// name, and is really in the workspace once every link is followed. The chain ends at a file that is not.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { isPathWithin } from './platform';
import { isSecretFile } from './secretFiles';

const CONFIG_NAMES = ['tsconfig.json', 'jsconfig.json'] as const;

export interface ExtendedConfig {
  /** Where the chain names it: its place in a copy. */
  readonly named: string;
  /** The file itself, every link followed. */
  readonly real: string;
}

/** The files of the workspace, outside the site and its packages, that the site's tsconfig or jsconfig extends. Both folders are real paths. */
export function extendedConfigs(realRoot: string, workspaceRoot: string): readonly ExtendedConfig[] {
  const found = new Map<string, ExtendedConfig>();
  for (const name of CONFIG_NAMES) {
    for (const file of extendedFiles(path.join(realRoot, name), workspaceRoot)) {
      const named = path.resolve(file);
      // The site's own files and its packages are not this answer: a copy has them for other reasons.
      const own = isPathWithin(realRoot, named) || named.split(path.sep).includes('node_modules');
      const real = own ? undefined : readableConfig(named, workspaceRoot);
      if (real !== undefined && isPathWithin(workspaceRoot, named)) {
        found.set(named, { named, real });
      }
    }
  }
  return [...found.values()];
}

/**
 * The import aliases `config` gets from a file it extends, when a target there is written relative to that file: each
 * target as TypeScript reads it, from the file's own folder, then from the folder of `config`. Whole paths, with
 * forward slashes. Undefined when the aliases are the config's own, or are the same read either way.
 */
export function inheritedPaths(config: string, workspaceRoot: string): Readonly<Record<string, readonly string[]>> | undefined {
  const options = parsedConfig(config, workspaceRoot)?.options;
  // TypeScript notes the folder of the file that wrote `paths`. With a `baseUrl` they are read from that instead.
  const written = options?.['pathsBasePath'];
  if (options?.paths === undefined || options.baseUrl !== undefined || typeof written !== 'string') {
    return undefined;
  }
  const folder = path.dirname(config);
  const targets = Object.values(options.paths).flat();
  if (path.resolve(written) === folder || targets.every((target) => path.isAbsolute(target))) {
    return undefined;
  }
  const from = (base: string, target: string): string => path.resolve(base, target).split(path.sep).join('/');
  return Object.fromEntries(
    Object.entries(options.paths).map(([alias, values]) => {
      const both = [...values.map((target) => from(written, target)), ...values.map((target) => from(folder, target))];
      return [alias, [...new Set(both)]];
    }),
  );
}

function extendedFiles(config: string, workspaceRoot: string): readonly string[] {
  return parsedConfig(config, workspaceRoot)?.files ?? [];
}

/** What TypeScript makes of a config and the chain it extends; undefined when the config itself may not be read. */
function parsedConfig(config: string, workspaceRoot: string): { readonly options: ts.CompilerOptions; readonly files: readonly string[] } | undefined {
  const readFile = (file: string): string | undefined => {
    const real = readableConfig(file, workspaceRoot);
    return real === undefined ? undefined : fs.readFileSync(real, 'utf8');
  };
  if (readableConfig(config, workspaceRoot) === undefined) {
    return undefined;
  }
  const source = ts.readJsonConfigFile(config, readFile);
  const host: ts.ParseConfigHost = {
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
    fileExists: (file) => readableConfig(file, workspaceRoot) !== undefined,
    readFile,
    readDirectory: () => [],
  };
  const { options } = ts.parseJsonSourceFileConfigFileContent(source, host, path.dirname(config), undefined, config);
  return { options, files: source.extendedSourceFiles ?? [] };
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
