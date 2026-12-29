import { createRequire } from 'node:module';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { assert } from '../../shared/core/assert';
import { record, text } from '../../shared/core/boundary';
import { mergeToolPaths, pathEnvironmentValue, setPathEnvironment } from '../lib/platform';
import type { PublishCommand } from '../../shared/properties/publishCommands';
import type { PackageManager } from '../../shared/properties/packageManager';
import { described } from '../../shared/properties/i18n/messageRef';
import { DescribedError } from '../../shared/properties/describedError';
import { appToolsDirectory, checkPinnedTool, pinnedToolRoot, CF_PIN, NETLIFY_PIN, WRANGLER_PIN, type ToolPin } from './publishToolInstall';

export function projectHasWrangler(root: string): boolean {
  const resolver = createRequire(path.join(root, 'package.json'));
  try {
    // Resolution from the site also supports dependencies hoisted by a workspace package manager.
    // Node caches resolved paths for the life of the process, so a Wrangler removed since the
    // last lookup still resolves; only a manifest that exists now counts.
    return existsSync(resolver.resolve('wrangler/package.json'));
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'MODULE_NOT_FOUND') {
      return false;
    }
    throw error;
  }
}

// Each publishing CLI's npm package (its command name is not always the package's), and the pinned copy Stacki can
// install for itself. The package `netlify` is Netlify's API library, not its CLI.
const PUBLISH_TOOLS: Readonly<Record<'wrangler' | 'cf' | 'vercel' | 'netlify', { readonly package: string; readonly pin?: ToolPin }>> = {
  wrangler: { package: 'wrangler', pin: WRANGLER_PIN },
  cf: { package: 'cf', pin: CF_PIN },
  vercel: { package: 'vercel' },
  netlify: { package: 'netlify-cli', pin: NETLIFY_PIN },
};
export type PublishTool = keyof typeof PUBLISH_TOOLS;

function publishTool(executable: string): (typeof PUBLISH_TOOLS)[PublishTool] | undefined {
  if (executable === 'wrangler' || executable === 'cf' || executable === 'vercel' || executable === 'netlify') {
    return PUBLISH_TOOLS[executable];
  }
  return undefined;
}

/**
 * Whether a publishing CLI can run for this site: in the site, beside Desktop or Studio, or on
 * PATH. Call after ensureToolPath(), so a GUI launch searches the person's shell PATH too.
 */
export function publishToolInstalled(root: string, executable: PublishTool): boolean {
  if (existsSync(path.join(root, 'node_modules', '.bin', executable))) {
    return true;
  }
  if (installedPublishTool(root, executable) !== undefined) {
    return true;
  }
  return pathTool(executable, pathEnvironmentValue(process.env)) !== undefined;
}

/**
 * Whether Wrangler can run for this site without looking on PATH: the site's own copy, Stacki's pinned copy, or one
 * shipped beside Desktop or Studio. Sign-in uses this so an unknown global version never stands in for the pinned one.
 */
export function wranglerAvailableWithoutPATH(root: string): boolean {
  if (projectHasWrangler(root)) {
    return true;
  }
  return installedPublishTool(root, 'wrangler') !== undefined;
}

/**
 * Whether Cloudflare's `cf` can run for this site: the site's own copy or Stacki's pinned one. PATH never counts: Cloud
 * Foundry's CLI has the same command name, and running that instead would send it a Cloudflare token.
 */
export function cfAvailable(root: string): boolean {
  return installedPublishTool(root, 'cf') !== undefined;
}

/** The same rule for the Netlify CLI: sign-in uses the site's own copy or the pinned one, never an unknown global one. */
export function netlifyAvailableWithoutPATH(root: string): boolean {
  return installedPublishTool(root, 'netlify') !== undefined;
}

/** Where a global install without sudo puts the Vercel CLI: npm's prefix under ~/.local. */
export function vercelInstallPrefix(home: string): string {
  assert(path.isAbsolute(home), 'The install prefix starts from an absolute home');
  return path.join(home, '.local');
}

/** Adds the directory a fresh global install wrote to, so this process finds the CLI at once. */
export function addPublishToolDirectory(home: string): void {
  const directory = process.platform === 'win32' ? '' : path.join(vercelInstallPrefix(home), 'bin');
  if (directory) {
    setPathEnvironment(process.env, mergeToolPaths(pathEnvironmentValue(process.env), [directory]));
  }
  assert(directory === '' || pathEnvironmentValue(process.env).includes(directory), 'The install directory is on PATH');
}

function pathTool(executable: string, pathValue: string): string | undefined {
  const names = process.platform === 'win32' ? [`${executable}.cmd`, `${executable}.exe`] : [executable];
  const directories = pathValue.split(path.delimiter).filter((directory) => directory.length > 0);
  assert(directories.length <= 4096, 'A PATH is bounded');
  for (const directory of directories) {
    for (const name of names) {
      const candidate = path.join(directory, name);
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

// A publish command, or a package manager installing a publishing tool.
export interface ExecutableCommand extends Omit<PublishCommand, 'executable'> {
  readonly executable: PublishCommand['executable'] | PackageManager;
  /** Variables of this computer the command must not inherit, such as one that would redirect a staging deploy. */
  readonly withheld?: readonly string[];
}

export function resolvePublishExecutable(
  root: string,
  command: ExecutableCommand,
  platform: NodeJS.Platform = process.platform,
): {
  readonly executable: string;
  readonly arguments: readonly string[];
} {
  if (platform === 'win32') {
    if (command.executable === 'bun' || command.executable === 'pnpm') {
      const manager = windowsPackageManager(command.executable);
      if (manager !== undefined) {
        return { executable: manager.executable, arguments: [...manager.arguments, ...command.arguments] };
      }
      if (command.executable === 'bun') {
        // Not where Stacki looks, but Windows may still find it by name.
        return { executable: 'bun.exe', arguments: command.arguments };
      }
    }
  }
  if (command.executable === 'cf') {
    const entry = installedPublishTool(root, 'cf');
    if (entry === undefined) {
      throw new DescribedError(described('publish.command.installTool', { executable: 'cf' }));
    }
    return { executable: platform === 'win32' ? 'node.exe' : 'node', arguments: [entry, ...command.arguments] };
  }
  const local = path.join(root, 'node_modules', '.bin', command.executable);
  if (platform !== 'win32' && existsSync(local)) {
    return { executable: local, arguments: command.arguments };
  }
  const installed = installedPublishTool(root, command.executable);
  if (installed) {
    return {
      executable: platform === 'win32' ? 'node.exe' : 'node',
      arguments: [installed, ...command.arguments],
    };
  }
  if (platform !== 'win32') {
    return {
      executable: existsSync(local) ? local : command.executable,
      arguments: command.arguments,
    };
  }
  // Running the JS entry avoids cmd.exe interpolation of paths, arguments, and credentials.
  const directories = (process.env['PATH'] ?? process.env['Path'] ?? '').split(path.delimiter);
  if (directories.length > 256) {
    throw new Error('Tool search path exceeds 256 directories.');
  }
  const packageName = publishTool(command.executable)?.package ?? command.executable;
  const candidates = [path.join(root, 'node_modules', packageName), ...directories.map((directory) => path.join(directory, 'node_modules', packageName))];
  for (const directory of candidates) {
    const manifest = path.join(directory, 'package.json');
    if (existsSync(manifest)) {
      return { executable: 'node.exe', arguments: [publishEntry(directory, command.executable), ...command.arguments] };
    }
  }
  throw new DescribedError(described('publish.command.installTool', { executable: command.executable }));
}

/** Whether this computer has the package manager, asked before a site's scripts are handed to it. */
export function packageManagerInstalled(root: string, manager: 'pnpm' | 'bun', platform: NodeJS.Platform = process.platform): boolean {
  if (platform === 'win32') {
    return windowsPackageManager(manager) !== undefined;
  }
  if (existsSync(path.join(root, 'node_modules', '.bin', manager))) {
    return true;
  }
  return pathTool(manager, pathEnvironmentValue(process.env)) !== undefined;
}

// The site’s manager (pnpm or Bun) on Windows, started without a shell. The first PATH folder that has it answers; what
// it holds depends on the installer: the manager’s own leaves `pnpm.exe` or `bun.exe`; `npm install -g` leaves a
// `.cmd` shim beside `node_modules`, where pnpm is JavaScript for Node and Bun is a program; Corepack leaves a shim for
// its own JavaScript.
function windowsPackageManager(manager: 'pnpm' | 'bun'): { readonly executable: string; readonly arguments: readonly string[] } | undefined {
  const directories = pathEnvironmentValue(process.env)
    .split(path.delimiter)
    .filter((directory) => directory.length > 0);
  assert(directories.length <= 4096, 'A PATH is bounded');
  for (const directory of directories) {
    if (existsSync(path.join(directory, `${manager}.exe`))) {
      return { executable: `${manager}.exe`, arguments: [] };
    }
    // A shim in a project's own `.bin` sits inside node_modules, not beside it.
    const packages = path.basename(directory) === '.bin' ? path.dirname(directory) : path.join(directory, 'node_modules');
    if (existsSync(path.join(packages, manager, 'package.json'))) {
      const entry = publishEntry(path.join(packages, manager), manager);
      return entry.toLowerCase().endsWith('.exe') ? { executable: entry, arguments: [] } : { executable: 'node.exe', arguments: [entry] };
    }
    const corepack = path.join(packages, 'corepack', 'dist', `${manager}.js`);
    if (existsSync(corepack) && existsSync(path.join(directory, `${manager}.cmd`))) {
      return { executable: 'node.exe', arguments: [corepack] };
    }
  }
  return undefined;
}

function publishEntry(directory: string, executable: string): string {
  const source = readFileSync(path.join(directory, 'package.json'), 'utf8');
  if (source.length > 65_536) {
    throw new Error('CLI package metadata exceeds 64 KiB.');
  }
  const input: unknown = JSON.parse(source);
  const metadata = record(input);
  const bin = metadata['bin'];
  const relative = text(typeof bin === 'string' ? bin : record(bin)[executable]);
  const canonical = realpathSync(directory);
  const entry = realpathSync(path.join(directory, relative));
  const within = path.relative(canonical, entry);
  if (path.isAbsolute(within) || within.startsWith('..')) {
    throw new Error('CLI entry must stay inside its installed package.');
  }
  return entry;
}

function installedPublishTool(root: string, executable: string): string | undefined {
  const tool = publishTool(executable);
  if (tool === undefined) {
    return undefined;
  }
  // Desktop and Studio can share an installed CLI without downloading code during discovery.
  const resolver = createRequire(path.join(process.cwd(), 'package.json'));
  // The site's own copy wins, then the pinned copy Stacki installed for itself (publishToolInstall.ts), then a copy
  // shipped beside Desktop or Studio. Only a whole, pinned app copy counts; a damaged one is reinstalled instead.
  const pin = tool.pin;
  const tools = pin !== undefined && checkPinnedTool(appToolsDirectory(), pin).kind === 'ready' ? [pinnedToolRoot(appToolsDirectory(), pin)] : [];
  const directories = [root, ...tools, process.cwd(), path.join(process.cwd(), 'studio'), path.dirname(process.argv[1] ?? process.cwd())];
  for (const directory of directories) {
    let manifest: string;
    try {
      manifest = resolver.resolve(`${tool.package}/package.json`, { paths: [directory] });
    } catch {
      continue;
    }
    // A cached resolution can outlive a removed package; look further instead.
    if (!existsSync(manifest)) {
      continue;
    }
    return publishEntry(path.dirname(manifest), executable);
  }
  return undefined;
}
