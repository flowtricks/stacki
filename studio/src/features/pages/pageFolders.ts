import { opendir } from 'node:fs/promises';
import path from 'node:path';
import { assert } from '../../../vendor/stacki/shared/core/assert';

/** Include empty folders so live rename validation agrees with the filesystem. */
export async function projectPageFolders(root: string): Promise<readonly string[]> {
  const folders: string[] = [];
  const pending = [''];
  // Links are never followed (a link's entry is not a directory), so the walk ends with the tree itself.
  for (let index = 0; index < pending.length; index++) {
    const relative = pending[index];
    assert(relative !== undefined, 'Page folder queue has a current entry');
    const directory = await opendir(path.join(root, 'src/pages', relative)).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return undefined;
      }
      throw error;
    });
    if (!directory) {
      continue;
    }
    for await (const entry of directory) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) {
        continue;
      }
      const folder = relative ? relative + '/' + entry.name : entry.name;
      folders.push(folder);
      pending.push(folder);
    }
  }
  return folders;
}
