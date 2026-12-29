import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { imageManagerPackage, siteInstall } from './siteInstall';
import { exists } from './workspace';

/** Read by the Dockerfile: the package that brings the site's own manager into the image. Absent for npm. */
const MANAGER_FILE = '.package-manager';
const COPIED = ['package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'bun.lock', 'bun.lockb', MANAGER_FILE];

// Docker receives only dependency manifests, never local site drafts or credentials.
export async function prepareSiteCache(root = path.resolve(process.env['STUDIO_PROJECT_ROOT'] ?? '..'), destination = '.studio-image/site') {
  await mkdir(destination, { recursive: true });
  // An earlier build may have been for another manager: only this one's files may be there.
  for (const name of COPIED) {
    await rm(path.join(destination, name), { force: true });
  }
  const install = await siteInstall(root);
  const lockfile = install.files[0];
  if (lockfile === undefined || !(await exists(path.join(root, lockfile))) || !(await exists(path.join(root, 'package.json')))) {
    await writeFile(path.join(destination, 'package.json'), '{"private":true}');
    return;
  }
  for (const name of ['package.json', ...install.files]) {
    await copyFile(path.join(root, name), path.join(destination, name));
  }
  if (install.manager !== 'npm') {
    await writeFile(path.join(destination, MANAGER_FILE), await imageManagerPackage(root, install.manager));
  }
}
