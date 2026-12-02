// Goal: a build that emits a served file over the per-asset limit fails at build time, naming the file (issue #113:
// Cloudflare refused the whole deploy for a 25.4 MiB studio.js). Source maps are exempt because .assetsignore keeps them off.
// Method: temporary directories with files just under, at and over a small limit, including a nested chunk.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assertAssetsWithinLimit, findOversizedAssets, STUDIO_ASSET_BYTES_MAX } from '../scripts/assetSizes';

test('the limit stays under what Cloudflare accepts', () => {
  assert.ok(STUDIO_ASSET_BYTES_MAX < 25 * 1024 * 1024);
});

test('files at the limit pass; a file over it, nested or not, is named', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-asset-sizes-'));
  try {
    await mkdir(path.join(root, 'chunks'));
    await writeFile(path.join(root, 'studio.js'), Buffer.alloc(100));
    await writeFile(path.join(root, 'chunks/a-AAAA.js'), Buffer.alloc(101));
    await writeFile(path.join(root, 'studio.js.map'), Buffer.alloc(1000));
    assert.deepEqual(await findOversizedAssets(root, 101), []);
    await assertAssetsWithinLimit(root, 101);
    assert.deepEqual(await findOversizedAssets(root, 100), [{ file: 'chunks/a-AAAA.js', bytes: 101 }]);
    await assert.rejects(assertAssetsWithinLimit(root, 99), (error: unknown) => {
      const message = String(error);
      return message.includes('studio.js: 100 bytes') && message.includes('chunks/a-AAAA.js: 101 bytes');
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('invalid limits and relative directories are programmer errors', async () => {
  await assert.rejects(findOversizedAssets('relative', 10), /absolute/);
  await assert.rejects(findOversizedAssets(tmpdir(), 0), /positive integer/);
});
