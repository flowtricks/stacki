import assert from 'node:assert/strict';
import { isStudioLocalPath } from '../../../vendor/stacki/shared/properties/studioLocal';
import { opendir, lstat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { ok, err, type Result } from '../../../vendor/stacki/shared/core/result';
import { STUDIO_PUBLISH_LIMITS as limits } from './publishLimits';
import { publishFailure } from './publishFailure';
import { described } from '../../../vendor/stacki/shared/properties/i18n/messageRef';

export interface PublishInventory {
  readonly files: readonly string[];
  readonly bytes: number;
}

/** Directory handles and file metadata are consumed sequentially; no project bytes enter JS. */
export async function publishInventory(root: string, starts: readonly string[], bytesMax: number): Promise<Result<PublishInventory>> {
  assert(bytesMax > 0, 'Publish byte budget is positive');
  const deadline = Date.now() + limits.commandTimeoutMs;
  const pending = [...starts];
  const files: string[] = [];
  let bytes = 0;
  for (let index = 0; index < pending.length; index++) {
    if (Date.now() > deadline) {
      return err({ code: 'timeout', ...described('publish.studio.error.inspectTimeout') });
    }
    const relative = pending[index];
    assert(relative !== undefined, 'Inventory cursor exists');
    const info = await lstat(path.join(root, relative)).then(ok, publishFailure);
    if (!info.ok) {
      return info;
    }
    if (info.value.isSymbolicLink()) {
      return err({ code: 'link', ...described('publish.studio.error.symbolicLink', { path: relative }) });
    }
    if (info.value.isDirectory()) {
      const entries = await inventoryDirectory(root, relative, deadline).then(ok, publishFailure);
      if (!entries.ok) {
        return entries;
      }
      for (const entry of entries.value) {
        pending.push(entry);
      }
    } else if (info.value.isFile()) {
      bytes += info.value.size;
      files.push(relative);
      if (info.value.size > limits.fileBytesMax || bytes > bytesMax) {
        return err({
          code: 'size',
          ...described('publish.studio.error.sourceLimit'),
        });
      }
    } else {
      return err({ code: 'file', ...described('publish.studio.error.regularFile', { path: relative }) });
    }
  }
  return ok({ files, bytes });
}

async function inventoryDirectory(root: string, relative: string, deadline: number): Promise<readonly string[]> {
  const directory = await opendir(path.join(root, relative));
  const files: string[] = [];
  for await (const entry of directory) {
    if (Date.now() > deadline) {
      throw new Error('Publish inspection exceeded ten minutes.');
    }
    const name = relative === '.' ? entry.name : relative + '/' + entry.name;
    if (excluded(name)) {
      continue;
    }
    if (/^(src|public)\//.test(name) && entry.name.startsWith('.')) {
      continue;
    }
    if (/[\x00-\x1f\\]/.test(name)) {
      throw new Error('Unsupported publish filename.');
    }
    files.push(name);
  }
  return files;
}

function excluded(file: string): boolean {
  return (
    file.split('/').some((part) => ['.git', 'node_modules', '.astro', 'dist', '.studio', '.wrangler', '.cloudflare'].includes(part)) ||
    isStudioLocalPath(file) ||
    ['.stacki/preview', '.stacki/canvas'].includes(file) ||
    /^astro\.studio\.config\.[cm]?[jt]s$/.test(file)
  );
}

export async function publishDisk(root: string, requiredBytes: number): Promise<Result<void>> {
  assert(Number.isSafeInteger(requiredBytes), 'Disk requirement is an integer');
  assert(requiredBytes >= 0, 'Disk requirement is nonnegative');
  const space = await statfs(root).then(ok, publishFailure);
  if (!space.ok) {
    return space;
  }
  return space.value.bavail * space.value.bsize >= requiredBytes + limits.diskReserveBytes
    ? ok(undefined)
    : err({
        code: 'disk',
        ...described('publish.studio.error.diskLowPublishing'),
      });
}
