import { mkdir, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { astroManifestPath, installFolders } from '../vendor/stacki/electron/lib/installFolders';
import { siteInstall } from './siteInstall';
import { exists } from './workspace';

// A folder link on Windows needs no right as a junction, and does as a symbolic link. Elsewhere the type is ignored.
const FOLDER_LINK = 'junction';

export async function linkImageDependencies(root: string, cached = '/opt/site') {
  try {
    const { files } = await siteInstall(root);
    const digest = async (folder: string, file: string) =>
      createHash('sha256')
        .update(await readFile(path.join(folder, file)))
        .digest('hex');
    for (const file of files) {
      const [site, image] = await Promise.all([digest(root, file), digest(cached, file)]);
      if (site !== image) {
        return false;
      }
    }
    // The image goes without when pnpm or Bun could not install from the manifests alone (a patch file, say).
    const packages = await realpath(path.join(cached, 'node_modules'));
    await symlink(packages, path.join(root, 'node_modules'), FOLDER_LINK);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** The node_modules folders the site's packages are in: its own, and in a workspace those up to the workspace's root. */
export async function installedPackageFolders(source: string): Promise<readonly string[]> {
  if (astroManifestPath(source) === undefined) {
    return [];
  }
  const found: string[] = [];
  for (const folder of installFolders(source)) {
    const packages = path.join(folder, 'node_modules');
    if (await exists(packages)) {
      found.push(await realpath(packages));
    }
  }
  return found;
}

// Marks a node_modules this file made of links, which a later start may therefore take down and make again.
const LINKED_MARKER = '.stacki-linked';

/**
 * Gives a draft, which is a copy of the site without its packages, the packages of the site. One folder is linked
 * whole. A workspace can spread them over several, the root's below the site's own: each package is then linked by
 * itself, the nearest first, as Node would find them from the site.
 */
export async function linkInstalledPackages(folders: readonly string[], workspace: string): Promise<void> {
  const target = path.join(workspace, 'node_modules');
  if (await exists(path.join(target, LINKED_MARKER))) {
    await rm(target, { recursive: true, force: true });
  }
  if (await exists(target)) {
    return;
  }
  const [only, ...others] = folders;
  if (only === undefined) {
    return;
  }
  if (others.length === 0) {
    await symlink(only, target, FOLDER_LINK);
    return;
  }
  await mkdir(target);
  await writeFile(path.join(target, LINKED_MARKER), '');
  for (const folder of folders) {
    await linkEntries(folder, target);
  }
}

async function linkEntries(folder: string, target: string): Promise<void> {
  for (const name of await readdir(folder)) {
    if (name.startsWith('@')) {
      // A scope holds packages, and they too can be spread over the folders.
      await mkdir(path.join(target, name), { recursive: true });
      for (const scoped of await readdir(path.join(folder, name))) {
        await linkOne(path.join(folder, name, scoped), path.join(target, name, scoped));
      }
    } else if (!name.startsWith('.')) {
      await linkOne(path.join(folder, name), path.join(target, name));
    }
  }
  // The programs, for a publish. The managers' own folders and the caches of Astro and Vite stay where they are.
  await linkOne(path.join(folder, '.bin'), path.join(target, '.bin'));
}

async function linkOne(source: string, target: string): Promise<void> {
  const real = await realpath(source).catch(() => undefined);
  if (real !== undefined && !(await exists(target))) {
    await symlink(real, target, FOLDER_LINK);
  }
}
