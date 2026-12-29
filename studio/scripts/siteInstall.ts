// Installing a site's packages for Studio, with the manager the site uses.
//
// Two places do it: the hosted container (in its image, and again at a start whose lockfile changed) and a local
// draft of a site that has nothing installed. Both install exactly what the lockfile says and never rewrite it.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { detectPackageManager } from '../vendor/stacki/electron/project/packageManager';
import { record } from '../src/shared/validation';
import { exists } from './workspace';

const LOCKFILES = {
  npm: ['package-lock.json'],
  pnpm: ['pnpm-lock.yaml'],
  bun: ['bun.lock', 'bun.lockb'],
} as const;

// The version the image gets when the site's package.json names none: the current major, which reads the lockfiles
// of the ones before it.
const IMAGE_MANAGERS = { pnpm: 'pnpm@11', bun: 'bun@1' } as const;

export interface SiteInstall {
  readonly manager: 'npm' | 'pnpm' | 'bun';
  /** What decides the installed packages, relative to the site: its lockfile, and pnpm's settings beside it. */
  readonly files: readonly string[];
}

/** How the site at `root` is installed. npm for everything that has no pnpm or Bun lockfile, as it always was. */
export async function siteInstall(root: string): Promise<SiteInstall> {
  const manager = detectPackageManager(root);
  if (manager === 'pnpm' || manager === 'bun') {
    for (const lockfile of LOCKFILES[manager]) {
      if (await exists(path.join(root, lockfile))) {
        // Overrides, catalogs and allowed build scripts: pnpm refuses a lockfile that does not match them.
        const settings = manager === 'pnpm' && (await exists(path.join(root, 'pnpm-workspace.yaml'))) ? ['pnpm-workspace.yaml'] : [];
        return { manager, files: [lockfile, ...settings] };
      }
    }
  }
  return { manager: 'npm', files: LOCKFILES.npm };
}

/** The arguments that install the lockfile and nothing else. `ownWorkspace`: the folder has a pnpm-workspace.yaml. */
export function frozenInstallArguments(manager: SiteInstall['manager'], options: { readonly ownWorkspace: boolean }): readonly string[] {
  switch (manager) {
    case 'npm':
      return ['ci'];
    case 'pnpm':
      return [
        'install',
        '--frozen-lockfile',
        // pnpm 11 fails an install over a build script nobody approved. The packages are in place all the same, and
        // the person decided about those scripts when they installed the site themselves.
        '--config.strict-dep-builds=false',
        // A draft is a copy inside the site's own folder: without this pnpm installs the workspace around it instead.
        ...(options.ownWorkspace ? [] : ['--ignore-workspace']),
      ];
    case 'bun':
      return ['install', '--frozen-lockfile'];
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

/** The npm package that puts the site's manager into the image: the exact version package.json names, when it does. */
export async function imageManagerPackage(root: string, manager: 'pnpm' | 'bun'): Promise<string> {
  const manifest = record(JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')) as unknown);
  const field = manifest['packageManager'];
  // `pnpm@11.2.0+sha512.…`: the checksum is Corepack's, and npm does not take it.
  const version = typeof field === 'string' ? /^(pnpm|bun)@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\+.*)?$/.exec(field) : null;
  return version?.[1] === manager ? `${manager}@${version[2]}` : IMAGE_MANAGERS[manager];
}
