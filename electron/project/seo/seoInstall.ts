// Adding a package to the project with its own package manager, for the sitemap setup and for the server adapter a
// page built on each visit needs (shared/properties/pageRendering.ts). The command is a fixed
// program and an argument list made here: no shell string, and no value from a screen or from project files.
// package.json and the lockfiles are copied first and put back if the command fails, so a failed install leaves
// the project's own files as they were.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { ADAPTER_PACKAGE_NAMES } from '../../../shared/properties/pageRendering';
import { ancestorsOf, detectPackageManager, PNPM_TOLERATE_IGNORED_BUILDS } from '../packageManager';

export const SEO_INSTALL_LIMITS = {
  runMsMax: 5 * 60_000,
  /** Folders searched upward for a workspace's lockfile. */
  ancestorsMax: 12,
  snapshotBytesMax: 64 * 1024 * 1024,
} as const satisfies Record<string, number>;

const SNAPSHOT_FILES = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'] as const;
const PACKAGES: ReadonlySet<string> = new Set(['@astrojs/sitemap', ...ADAPTER_PACKAGE_NAMES]);

export function addPackageArguments(manager: PackageManager, name: string): readonly string[] {
  assert(PACKAGES.has(name), 'Only the packages the editors set up are installed');
  switch (manager) {
    case 'npm':
      return ['install', name, '--no-audit', '--no-fund'];
    case 'pnpm':
      return ['add', name, PNPM_TOLERATE_IGNORED_BUILDS];
    case 'yarn':
    case 'bun':
      return ['add', name];
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

type Run = (program: string, args: readonly string[], cwd: string, timeoutMs: number) => Promise<unknown>;

// The project's own manifest and lockfiles, and those of the workspace folders above it.
function snapshot(root: string): () => void {
  const kept: { readonly file: string; readonly bytes: Buffer | undefined }[] = [];
  let total = 0;
  for (const [depth, folder] of ancestorsOf(root).slice(0, SEO_INSTALL_LIMITS.ancestorsMax).entries()) {
    for (const name of SNAPSHOT_FILES) {
      const file = path.join(folder, name);
      const exists = fs.existsSync(file);
      // A missing file is only remembered in the project itself: nothing above it is ever removed.
      if (exists || depth === 0) {
        const bytes = exists ? fs.readFileSync(file) : undefined;
        total += bytes?.length ?? 0;
        assert(total <= SEO_INSTALL_LIMITS.snapshotBytesMax, 'Lockfiles stay within the snapshot limit');
        kept.push({ file, bytes });
      }
    }
  }
  return () => {
    for (const { file, bytes } of kept) {
      if (bytes === undefined) {
        fs.rmSync(file, { force: true });
      } else if (!fs.existsSync(file) || !fs.readFileSync(file).equals(bytes)) {
        fs.writeFileSync(file, bytes);
      }
    }
  };
}

export async function installPackage(root: string, name: string, run: Run): Promise<Result<void, string>> {
  const manager = detectPackageManager(root);
  const restore = snapshot(root);
  try {
    await run(manager, addPackageArguments(manager, name), root, SEO_INSTALL_LIMITS.runMsMax);
    return ok(undefined);
  } catch (failure: unknown) {
    restore();
    return err(failure instanceof Error ? failure.message : String(failure));
  }
}
