import { ReferencedError } from '../../shared/referencedError';
import { gitDraftHeaders } from '../history/gitWorkspaceStorage';
import { MEDIA_EXT } from '../assets/assetStateTypes';
import { keepLocalUpload, localUploadPath } from './cleanupStore';
import { writeFile, rename, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import { preparePath, walk } from '../project/projectServer';
import { filePath } from '../../shared/validation';

export async function saveAsset(root: string, file: string, bytes: Uint8Array) {
  filePath(file);
  if (bytes.length > 20_000_000) {
    throw new ReferencedError('assets.error.tooBig', { size: 20 });
  }
  const inventory = [...(await walk(root, 'public')), ...(await walk(root, 'src')).filter((file) => MEDIA_EXT.test(file))];
  // Every file still counts toward the allowance. `walk` lists only real files inside the
  // project (it skips links), so a name `safePath` refuses is sized directly, not fatal.
  const sizes = await Promise.all(inventory.filter((item) => item !== file).map(async (item) => (await stat(path.join(root, item))).size));
  if (inventory.length >= 200 || sizes.reduce((total, size) => total + size, bytes.length) > 100_000_000) {
    throw new ReferencedError('assets.error.allowance');
  }
  await storeUpload(root, file, bytes);
}

/** Keeps one upload: in draft storage (or the local upload store), then in the project. */
export async function storeUpload(root: string, file: string, bytes: Uint8Array) {
  filePath(file);
  const destination = await preparePath(root, file);
  const backend = process.env['STUDIO_BACKEND_URL'];
  if (backend) {
    const response = await fetch(backend + '/studio/internal/asset?file=' + encodeURIComponent(file), {
      method: 'PUT',
      headers: await gitDraftHeaders(root),
      body: Buffer.from(bytes),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new ReferencedError('assets.error.storageSaveFailed');
    }
  }
  if (!backend) {
    await keepLocalUpload(root, file, bytes);
  }
  await writeFile(destination + '.studio-tmp', bytes);
  await rename(destination + '.studio-tmp', destination);
}

export async function forgetAsset(root: string, file: string) {
  filePath(file);
  const backend = process.env['STUDIO_BACKEND_URL'];
  if (backend) {
    const response = await fetch(backend + '/studio/internal/asset?file=' + encodeURIComponent(file), {
      method: 'DELETE',
      headers: await gitDraftHeaders(root),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new ReferencedError('assets.error.storageRemoveFailed');
    }
  } else {
    await rm(localUploadPath(root, file), { force: true });
  }
}
