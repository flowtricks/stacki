// Goal: every confirm and choice dialog in hosted Studio has a host to open in. `confirmDialog` answers "no" by itself
// when no <ConfirmHost /> is mounted, and the host keeps one module-level slot that an unmounting host clears, so a panel
// that mounts its own leaves the rest of the editor without one (the Marketplace's Install and the Git panel's merge did
// nothing at all). Method: read Studio's own sources and check the host is mounted exactly once, in the app's root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sourceRoot = fileURLToPath(new URL('../src', import.meta.url));

test('Studio mounts one ConfirmHost, in the app root', async () => {
  const mounts: string[] = [];
  for (const entry of await readdir(sourceRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.tsx')) {
      continue;
    }
    const file = path.join(entry.parentPath, entry.name);
    const count = (await readFile(file, 'utf8')).split('<ConfirmHost').length - 1;
    for (let index = 0; index < count; index++) {
      mounts.push(path.relative(sourceRoot, file).split(path.sep).join('/'));
    }
  }
  assert.deepEqual(mounts, ['app/App.tsx']);
});
