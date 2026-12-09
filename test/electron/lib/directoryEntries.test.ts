// Goal: the assets listing never waits on the filesystem on the main thread, so a folder of any size never blocks the
// main process. Slicing the JavaScript work was not enough: a 50,000-file public folder still blocked GitHub's Windows
// runner for 1,263 ms (run 47647715230, one fs.readdirSync) and, read entry by entry with Dir.readSync and yielding
// between entries, for 2,258 ms (run 48083910039), while the same listing's longest block on a Mac was 15 ms. What was
// left on the main thread were the synchronous directory reads and stats, and on Windows one of those can wait seconds.
// Method: build folders under os.tmpdir and list them with the real reader and walk. The regression test replaces the
// synchronous directory and stat calls of `fs` with ones that record each call and then run (the build is CommonJS, so
// it reads them from the same module object), lists a folder of files and folders, and requires none was made: the
// old walk made one opendirSync per folder and one statSync per file. The rest check what the listing gives: every
// entry, sorted by name, a missing directory as the reader's error and an empty listing to the walk, and under src/
// only folders that hold media.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import commonFs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { directoryEntries } from '#dist/electron/lib/directoryEntries.js';
import { listAssetTree } from '#dist/electron/project/assetFiles.js';

const FILES_COUNT = 300;
const FOLDERS_COUNT = 200;

// `commonFs` is the CommonJS module object the build requires; the ESM namespace above cannot be reassigned.
const BLOCKING_CALLS = ['opendirSync', 'readdirSync', 'statSync', 'lstatSync'] as const;

function temporaryFolder(context: { readonly after: (fn: () => void) => void }): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-directory-entries-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** Runs `work` with every blocking directory read and stat recorded; restores them however it ends. */
async function recordingBlockingCalls<T>(work: () => Promise<T>): Promise<{ readonly value: T; readonly calls: readonly string[] }> {
  const calls: string[] = [];
  const originals = new Map<string, unknown>();
  for (const name of BLOCKING_CALLS) {
    const original: unknown = Reflect.get(commonFs, name);
    if (typeof original !== 'function') {
      assert.fail(`fs.${name} exists`);
    }
    originals.set(name, original);
    Reflect.set(commonFs, name, (...args: unknown[]): unknown => {
      calls.push(`${name}(${String(args[0])})`);
      const answer: unknown = Reflect.apply(original, commonFs, args);
      return answer;
    });
  }
  try {
    return { value: await work(), calls };
  } finally {
    for (const [name, original] of originals) {
      Reflect.set(commonFs, name, original);
    }
  }
}

test('the assets listing makes no blocking directory read or stat, however many entries the folder has', async (context) => {
  const root = temporaryFolder(context);
  for (let index = 0; index < FILES_COUNT; index += 1) {
    fs.writeFileSync(path.join(root, `image-${index}.svg`), '<svg/>');
  }
  fs.mkdirSync(path.join(root, 'nested'));
  fs.writeFileSync(path.join(root, 'nested', 'logo.svg'), '<svg/>');
  const { value, calls } = await recordingBlockingCalls(() => listAssetTree(root, 'public/images', { mediaOnly: false }));
  assert.deepEqual(calls, [], 'every directory read and stat runs off the main thread');
  assert.equal(value.filter((entry) => !entry.isDir).length, FILES_COUNT + 1, 'every file is listed');
  assert.ok(
    value.every((entry) => entry.isDir || entry.size === 6),
    'each file carries its size from its stat',
  );
});

test('the reader returns every entry, sorted by name', async (context) => {
  const root = temporaryFolder(context);
  const names = ['b.svg', 'a.png', 'Z.txt', 'folder', '10.svg', '9.svg', 'é.png'];
  for (const name of names) {
    if (name === 'folder') {
      fs.mkdirSync(path.join(root, name));
    } else {
      fs.writeFileSync(path.join(root, name), 'x');
    }
  }
  const entries = await directoryEntries(root);
  assert.deepEqual(
    entries.map((entry) => entry.name),
    [...names].sort(),
  );
  assert.equal(entries.find((entry) => entry.name === 'folder')?.isDirectory(), true);
  assert.equal(entries.find((entry) => entry.name === 'a.png')?.isFile(), true);
});

test('an empty directory reads as nothing; a missing one is the reader’s error and an empty walk', async (context) => {
  const root = temporaryFolder(context);
  assert.deepEqual(await directoryEntries(root), []);
  await assert.rejects(() => directoryEntries(path.join(root, 'missing')), { code: 'ENOENT' });
  assert.deepEqual(await listAssetTree(path.join(root, 'missing'), 'src/missing', { mediaOnly: true }), []);
});

test('under src/ a folder of folders with no media lists nothing, though each folder is read', async (context) => {
  const root = temporaryFolder(context);
  for (let index = 0; index < FOLDERS_COUNT; index += 1) {
    fs.mkdirSync(path.join(root, `folder-${index}`));
  }
  fs.mkdirSync(path.join(root, 'folder-7', 'deep'));
  fs.writeFileSync(path.join(root, 'folder-7', 'deep', 'hero.png'), 'x');
  fs.writeFileSync(path.join(root, 'folder-7', 'Card.astro'), '---\n---\n');
  assert.deepEqual(
    (await listAssetTree(root, 'src/assets', { mediaOnly: true })).map((entry) => entry.rel),
    ['src/assets/folder-7', 'src/assets/folder-7/deep', 'src/assets/folder-7/deep/hero.png'],
  );
});

test('the walk lists every file of a folder in name order, folders before what they hold', async (context) => {
  const root = temporaryFolder(context);
  for (const name of ['c.svg', 'a.svg', 'b.svg']) {
    fs.writeFileSync(path.join(root, name), '<svg/>');
  }
  fs.mkdirSync(path.join(root, 'b-folder'));
  fs.writeFileSync(path.join(root, 'b-folder', 'inner.svg'), '<svg/>');
  assert.deepEqual(
    (await listAssetTree(root, 'public/images', { mediaOnly: false })).map((entry) => entry.rel),
    ['public/images/a.svg', 'public/images/b-folder', 'public/images/b-folder/inner.svg', 'public/images/b.svg', 'public/images/c.svg'],
  );
});
