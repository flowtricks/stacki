// The test build that decides whether a package change is kept (owner's addendum: "test build before keeping the
// update"). It runs the project's own Astro (`astro build`) into a fresh temporary folder, so the site's own `dist`
// is never touched, with Astro's telemetry off, bounded in time and cancellable. Building runs the site's code and
// its packages' code, as the preview does; a passing build does not prove the site looks right (plan 4.2), and the
// screen says so.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { installFolders } from '../../lib/installFolders';
import type { CommandRunner } from './packageInstaller';

/** Turns the project's `node_modules/.bin/astro` into the program and arguments that run it (nodeTools.ts). */
export type CliCommand = (bin: string, args: readonly string[]) => readonly [string, readonly string[]];

export interface TestBuild {
  readonly run: CommandRunner;
  readonly cli: CliCommand;
  readonly homePath?: string;
}

/** The astro command the project's packages put in place, the project's own first; undefined when none is. */
export function astroBin(root: string, homePath: string = os.homedir()): string | undefined {
  const name = process.platform === 'win32' ? 'astro.cmd' : 'astro';
  return installFolders(root, homePath)
    .map((folder) => path.join(folder, 'node_modules', '.bin', name))
    .find((candidate) => fs.existsSync(candidate));
}

/** Builds the site into a temporary folder and removes it; rejects when the build fails, stops or runs out of time. */
export async function testBuild(root: string, build: TestBuild, signal: AbortSignal, onLog: (text: string) => void): Promise<void> {
  assert(path.isAbsolute(root), 'A test build starts from an absolute project folder');
  const bin = astroBin(root, build.homePath ?? os.homedir());
  if (bin === undefined) {
    throw new Error('Astro is not installed, so the site cannot be built.');
  }
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-test-build-'));
  try {
    const [program, args] = build.cli(bin, ['build', '--outDir', target]);
    onLog(`\n> astro build\n\n`);
    await build.run(program, args, root, onLog, {
      signal,
      timeoutMs: PACKAGES_LIMITS.buildMsMax,
      env: { ASTRO_TELEMETRY_DISABLED: '1' },
    });
  } finally {
    fs.rmSync(target, { recursive: true, force: true });
  }
}
