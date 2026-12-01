// Goal: Studio saves a paste's images through its own asset write, only for a role that may add assets, under names
// that take no other file's place, and only when the bytes are a real raster image; it never fetches from this
// computer or its network.
// Method: the server's function runs against a temporary project folder (no network: the one address named is refused
// before any connection), and the route's role rule is read from the table the server enforces.
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { importStudioPasteImages } from '../src/features/assets/pasteImagesServer';
import { routeRule } from '../src/features/roles/serverAccess';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGPU0NBgYGBgYoCCEcQAADBuAGXN3gcKAAAAAElFTkSuQmCC';

test('pasted images are saved beside the project’s assets, never over a file, and only when they are images', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'studio-paste-'));
  try {
    await mkdir(path.join(root, 'src/assets'), { recursive: true });
    await mkdir(path.join(root, 'public'));
    await writeFile(path.join(root, 'src/assets/photo.png'), 'the author’s own');
    const writes: number[] = [];
    const serialize = <T>(write: () => Promise<T>) => (writes.push(1), write());
    const body = (use: string, images: readonly unknown[]) => JSON.stringify({ use, images });
    const answer = await importStudioPasteImages(
      root,
      body('optimized', [
        { token: 'a', name: 'Photo', source: { kind: 'bytes', base64: PNG } },
        { token: 'b', name: 'vector', source: { kind: 'bytes', base64: Buffer.from('<svg onload="x()"/>'.padEnd(80)).toString('base64') } },
        { token: 'c', name: 'inside', source: { kind: 'url', url: 'https://169.254.169.254/latest/meta-data' } },
      ]),
      serialize,
    );
    assert.deepEqual(
      answer.results.map((result) => result.path),
      ['src/assets/photo-1.png', undefined, undefined],
    );
    assert.equal(await readFile(path.join(root, 'src/assets/photo.png'), 'utf8'), 'the author’s own');
    assert.equal(writes.length, 1, 'each file is written with no other write beside it');
    const served = await importStudioPasteImages(root, body('served', [{ token: 'a', name: '', source: { kind: 'bytes', base64: PNG } }]), serialize);
    assert.equal(served.results[0]?.path, 'public/pasted-image.png');
    assert.deepEqual(await readdir(path.join(root, 'public')), ['pasted-image.png']);
    await assert.rejects(
      importStudioPasteImages(root, body('served', [{ token: 'a', name: '', source: { kind: 'url', url: 'file:///etc/passwd' } }]), serialize),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('the route takes the Assets permission, as an upload does', () => {
  assert.deepEqual(routeRule('POST', '/studio/api/paste-images'), routeRule('POST', '/studio/api/upload'));
});
