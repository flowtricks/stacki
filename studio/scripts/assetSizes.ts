// The size limit for every file the build serves, and the check that holds it.
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { assert } from '../vendor/stacki/shared/core/assert';

// Cloudflare Workers refuses a static asset over 25 MiB, and it refuses the whole deploy, not just that file (issue #113:
// dist/studio.js was 25.4 MiB). The build stops at 20 MiB so a regression fails on the developer's machine, with a file
// name, and not in a customer's deploy log. Source maps are left out because `.assetsignore` keeps them off Cloudflare.
export const STUDIO_ASSET_BYTES_MAX = 20 * 1024 * 1024;

const ASSET_FILES_MAX = 4096;
const DIRECTORY_DEPTH_MAX = 8;

export type OversizedAsset = { readonly file: string; readonly bytes: number };

/** Every served file under `directory` larger than `bytesMax`, as paths relative to it. Empty means the build is deployable. */
export async function findOversizedAssets(directory: string, bytesMax: number): Promise<readonly OversizedAsset[]> {
  assert(path.isAbsolute(directory), 'The asset size check reads an absolute directory');
  assert(Number.isSafeInteger(bytesMax) && bytesMax > 0, 'The asset size limit is a positive integer');
  const oversized: OversizedAsset[] = [];
  const counted = { files: 0 };
  await collect(directory, '', bytesMax, oversized, counted);
  return oversized;
}

async function collect(root: string, relative: string, bytesMax: number, oversized: OversizedAsset[], counted: { files: number }): Promise<void> {
  assert(relative.split('/').length <= DIRECTORY_DEPTH_MAX, 'The asset size check stays within its directory depth');
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const file = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) {
      await collect(root, file, bytesMax, oversized, counted);
    } else if (entry.isFile() && !entry.name.endsWith('.map')) {
      counted.files += 1;
      assert(counted.files <= ASSET_FILES_MAX, 'The asset size check stays within its file limit');
      const { size } = await stat(path.join(root, file));
      if (size > bytesMax) {
        oversized.push({ file, bytes: size });
      }
    }
  }
}

/** Throws, naming each file, when a served file is over the limit. */
export async function assertAssetsWithinLimit(directory: string, bytesMax: number = STUDIO_ASSET_BYTES_MAX): Promise<void> {
  const oversized = await findOversizedAssets(directory, bytesMax);
  if (oversized.length > 0) {
    const lines = oversized.map((asset) => `  ${asset.file}: ${asset.bytes} bytes`).join('\n');
    throw new Error(`These files are over the ${bytesMax} byte limit for a served asset (Cloudflare refuses 25 MiB):\n${lines}`);
  }
}
