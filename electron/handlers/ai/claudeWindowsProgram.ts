// Finds the program behind Claude Code's Windows shim (`claude.cmd`), for everything that starts Claude without a shell.
//
// Why Claude needs its own lookup: Stacki hands the path to the ACP adapter (CLAUDE_CODE_EXECUTABLE), whose SDK starts
// it with plain `spawn`, and Node refuses a .cmd there (`spawn EINVAL`; flowtricks/stacki#189). Codex's adapter starts
// its CLI through cross-spawn, which runs a shim, so a shim that cannot be read is only fatal for Claude.
//
// What `@anthropic-ai/claude-code` holds (read from the published packages):
// - since 2.1.113: `bin/claude.exe`, a 1 KB text placeholder that the package's install script replaces with the real
//   program from its platform package (`@anthropic-ai/claude-code-win32-x64/claude.exe`, or `-arm64`). npm 12 and pnpm
//   skip install scripts by default, so the placeholder can stay while the real program sits in the platform package.
// - up to 2.1.112: `cli.js`, which needs Node.
//
// Where the package is, by who installed it. The shim's own text answers first:
// - npm (also under nvm-windows and fnm, whose folders are npm's): `node_modules\...` beside the shim;
// - pnpm: a path up and across (`..\global\v11\...`), or a full path when it is on another drive;
// - Yarn: `..\Data\global\node_modules\.bin\claude.cmd`, a second shim whose node_modules holds the package;
// - Volta: `volta run claude`, which names no path, so its known package folder is looked in.
// Whatever a shim names, only a `node_modules\@anthropic-ai\claude-code` folder is ever looked in.
import path from 'node:path';
import { assert } from '../../../shared/core/assert';
import type { CommandFileSystem, ResolveOptions } from './windowsCommand';

/** `native` starts as it is; `script` needs Node. */
export type ClaudeProgram = { readonly kind: 'native' | 'script'; readonly file: string };

const PACKAGE = 'node_modules\\@anthropic-ai\\claude-code';
const PLATFORM_PACKAGE_PREFIX = 'claude-code-win32-';
const SHIM_TARGET = /"(?:%dp0%|%~dp0)\\?([^"%\r\n]+)"|"([A-Za-z]:\\[^"%\r\n]+)"/gi;
const INSIDE_PACKAGE = /^(.*\\node_modules\\@anthropic-ai\\claude-code)(?:\\|$)/i;
const INSIDE_BIN = /^(.*)\\node_modules\\\.bin\\/i;

/** The program the shim at `shim` runs, or undefined when no part of the install can be started. */
export function claudeWindowsProgram(shim: string, options: Pick<ResolveOptions, 'environment' | 'fileSystem'>): ClaudeProgram | undefined {
  assert(path.win32.isAbsolute(shim), 'claudeWindowsProgram: a shim that was found has a full path');
  const { fileSystem } = options;
  for (const folder of packageFolders(shim, options)) {
    const placed = path.win32.join(folder, 'bin', 'claude.exe');
    const native = [placed, ...platformPrograms(folder, fileSystem)].find((file) => fileSystem.isProgram(file));
    if (native !== undefined) {
      return { kind: 'native', file: native };
    }
    const script = path.win32.join(folder, 'cli.js');
    if (fileSystem.fileExists(script)) {
      return { kind: 'script', file: script };
    }
  }
  return undefined;
}

/** The folders the package can be in, the shim's own answer first; as many as the shim names, plus the known places. */
function packageFolders(shim: string, { environment, fileSystem }: Pick<ResolveOptions, 'environment' | 'fileSystem'>): readonly string[] {
  const api = path.win32;
  const directory = api.dirname(shim);
  const folders: string[] = [];
  for (const match of (fileSystem.readText(shim) ?? '').matchAll(SHIM_TARGET)) {
    const target = match[1] === undefined ? api.normalize(match[2] ?? '') : api.join(directory, match[1]);
    const inside = INSIDE_PACKAGE.exec(target)?.[1];
    const binRoot = INSIDE_BIN.exec(target)?.[1];
    if (inside !== undefined) {
      folders.push(inside);
    } else if (binRoot !== undefined) {
      folders.push(api.join(binRoot, PACKAGE));
    }
  }
  folders.push(api.join(directory, PACKAGE));
  const voltaHomes = [api.dirname(directory), environment['VOLTA_HOME']];
  for (const home of voltaHomes) {
    if (home !== undefined && home !== '') {
      folders.push(api.join(home, 'tools', 'image', 'packages', '@anthropic-ai', 'claude-code', PACKAGE));
    }
  }
  return [...new Set(folders)];
}

/** Where the platform package's own program can be: nested in the package (npm) or beside it (pnpm, Yarn). */
function platformPrograms(folder: string, fileSystem: CommandFileSystem): readonly string[] {
  const api = path.win32;
  // The package folder is a link under pnpm: its platform package is beside the real one, not beside the link.
  const scopes = [api.join(folder, 'node_modules', '@anthropic-ai'), api.dirname(folder), api.dirname(fileSystem.realPath(folder) ?? folder)];
  return [...new Set(scopes)].flatMap((scope) =>
    // Sorting in place is safe here: the filter made a new list.
    fileSystem
      .listDirectory(scope)
      .filter((name) => name.toLowerCase().startsWith(PLATFORM_PACKAGE_PREFIX))
      // x64 before arm64 when both are there: Windows on ARM runs x64 programs, never the other way round.
      .sort((left, right) => right.localeCompare(left, 'en-US'))
      .map((name) => api.join(scope, name, 'claude.exe')),
  );
}
