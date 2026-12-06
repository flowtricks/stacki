// Goal: a directory is read as sliced work, so a folder of any size never blocks the main process in one call. One
// fs.readdirSync of a 50,000-file public folder blocked it for 1,263 ms on GitHub's Windows runner (run 47647715230).
// Method: build folders under os.tmpdir, drive the generators by hand and count their yields: the reader yields once
// for every entry it reads and returns them all, sorted by name; the assets walk yields for every entry it reads,
// even in a folder that holds only folders (whose old walk yielded only after files, so it never stopped); and a
// missing directory is the reader's error and an empty listing to the walk.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { directoryEntriesSliced } from '#dist/electron/lib/directoryEntries.js';
import { assetTreeSliced } from '#dist/electron/project/assetFiles.js';

const FOLDERS_COUNT = 2_000;

/** Steps a generator to its end and returns its value and how many times it yielded. */
function drain<T>(work: Generator<void, T, void>): { readonly value: T; readonly yields: number } {
  let yields = 0;
  let next = work.next();
  // Bounded by the work itself: every walker here ends once it has read what it was given.
  while (next.done !== true) {
    yields += 1;
    next = work.next();
  }
  return { value: next.value, yields };
}

function temporaryFolder(context: { readonly after: (fn: () => void) => void }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-directory-entries-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

test('the reader yields once per entry and returns every entry, sorted by name', (context) => {
  const root = temporaryFolder(context);
  const names = ['b.svg', 'a.png', 'Z.txt', 'folder', '10.svg', '9.svg', 'é.png'];
  for (const name of names) {
    if (name === 'folder') {
      fs.mkdirSync(path.join(root, name));
    } else {
      fs.writeFileSync(path.join(root, name), 'x');
    }
  }
  const { value, yields } = drain(directoryEntriesSliced(root));
  assert.equal(yields, names.length);
  assert.deepEqual(
    value.map((entry) => entry.name),
    [...names].sort(),
  );
  assert.equal(value.find((entry) => entry.name === 'folder')?.isDirectory(), true);
  assert.equal(value.find((entry) => entry.name === 'a.png')?.isFile(), true);
});

test('an empty directory is read with no yield; a missing one is the reader’s error', (context) => {
  const root = temporaryFolder(context);
  assert.deepEqual(drain(directoryEntriesSliced(root)), { value: [], yields: 0 });
  assert.throws(() => drain(directoryEntriesSliced(path.join(root, 'missing'))), { code: 'ENOENT' });
  assert.deepEqual(drain(assetTreeSliced(path.join(root, 'missing'), 'src/missing', { mediaOnly: true })).value, []);
});

test('the assets walk stops after every entry it reads, even in a folder of folders only', (context) => {
  const root = temporaryFolder(context);
  for (let index = 0; index < FOLDERS_COUNT; index += 1) {
    fs.mkdirSync(path.join(root, `folder-${index}`));
  }
  const { value, yields } = drain(assetTreeSliced(root, 'src/assets', { mediaOnly: true }));
  // Under src/ a folder with no media below it is not an asset folder, so none is listed, but each was read.
  assert.deepEqual(value, []);
  assert.ok(yields >= FOLDERS_COUNT, `the walk yields for each of ${FOLDERS_COUNT} folders (yields=${yields})`);
});

test('the assets walk still lists every file of a folder, in name order', (context) => {
  const root = temporaryFolder(context);
  const names = ['c.svg', 'a.svg', 'b.svg'];
  for (const name of names) {
    fs.writeFileSync(path.join(root, name), '<svg/>');
  }
  const { value, yields } = drain(assetTreeSliced(root, 'public/images', { mediaOnly: false }));
  assert.deepEqual(
    value.map((entry) => entry.rel),
    ['public/images/a.svg', 'public/images/b.svg', 'public/images/c.svg'],
  );
  assert.ok(yields >= names.length * 2, `one yield as each name is read and one after each file's stat (yields=${yields})`);
});
