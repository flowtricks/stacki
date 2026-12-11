// Goal: `.stacki/styles.json` reads locked stylesheets and folders only when
// they are project-relative, bounded and unambiguous, writes them back in a
// stable shape, and answers "is this stylesheet locked?" the same way for a
// file, a folder, a file added under a folder later, and after an unlock.
// Method: parse known-good shapes, then each known-bad shape and each bound
// just past its limit, pinning the error; round-trip through the serializer;
// and query the matchers with paths on both sides of every lock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_KEEP_LIST,
  folderLock,
  parseStyleKeepList,
  serializeStyleKeepList,
  stylesheetLock,
  stylesheetLockMatcher,
} from '#dist/shared/properties/styleKeepList.js';

test('locked stylesheets and folders parse, and a file without the key locks nothing', () => {
  assert.deepEqual(parseStyleKeepList({ version: 1, keep: ['a'] }), { version: 1, keep: ['a'], lockedStylesheets: [] });
  assert.deepEqual(EMPTY_KEEP_LIST.lockedStylesheets, []);
  const parsed = parseStyleKeepList({ version: 1, keep: [], lockedStylesheets: ['src/styles/patterns.css', 'src/styles/lumos/', 'global.css'] });
  assert.deepEqual(parsed.lockedStylesheets, ['src/styles/patterns.css', 'src/styles/lumos/', 'global.css']);
});

test('every malformed locked path is refused with its reason', () => {
  const bad = (lockedStylesheets: unknown) => () => parseStyleKeepList({ version: 1, keep: [], lockedStylesheets });
  assert.throws(bad('src/styles/'), /Expected array/);
  assert.throws(bad([7]), /Expected string/);
  assert.throws(bad(['']), /is a project path/);
  assert.throws(bad(['/src/styles/a.css']), /relative to the project/);
  assert.throws(bad(['src\\styles\\a.css']), /relative to the project/);
  assert.throws(bad(['C:/site/a.css']), /relative to the project/);
  assert.throws(bad(['src/../a.css']), /\.\. step/);
  assert.throws(bad(['./src/a.css']), /\.\. step/);
  assert.throws(bad(['src//a.css']), /empty/);
  assert.throws(bad(['/']), /relative to the project/);
});

test('locked paths and patterns of any number, length and depth are read and written back', () => {
  const many = Array.from({ length: 3_000 }, (_, index) => `src/styles/s${index}.css`);
  const long = `${'a'.repeat(900)}.css`;
  const deep = `${Array.from({ length: 60 }, () => 'd').join('/')}/`;
  const keep = Array.from({ length: 5_000 }, (_, index) => `is-${'x'.repeat(200)}-${index}`);
  const parsed = parseStyleKeepList({ version: 1, keep, lockedStylesheets: [...many, long, deep] });
  assert.equal(parsed.lockedStylesheets.length, 3_002);
  assert.equal(parsed.keep.length, 5_000);
  const reread: unknown = JSON.parse(serializeStyleKeepList(parsed));
  assert.equal(parseStyleKeepList(reread).lockedStylesheets.length, 3_002);
  assert.equal(stylesheetLockMatcher(parsed)('src/styles/s2999.css'), true);
});

test('the file is written sorted and without the key when nothing is locked', () => {
  assert.equal(serializeStyleKeepList({ version: 1, keep: ['b'], lockedStylesheets: [] }), '{\n  "version": 1,\n  "keep": [\n    "b"\n  ]\n}\n');
  const source = serializeStyleKeepList({ version: 1, keep: [], lockedStylesheets: ['src/styles/z.css', 'src/lib/', 'src/styles/z.css'] });
  assert.equal(source, '{\n  "version": 1,\n  "keep": [],\n  "lockedStylesheets": [\n    "src/lib/",\n    "src/styles/z.css"\n  ]\n}\n');
  const reread: unknown = JSON.parse(source);
  assert.deepEqual(parseStyleKeepList(reread).lockedStylesheets, ['src/lib/', 'src/styles/z.css']);
});

test('a folder lock covers files added under it later; a file lock covers only itself', () => {
  const keepList = parseStyleKeepList({ version: 1, keep: [], lockedStylesheets: ['src/styles/patterns.css', 'src/lumos/'] });
  const locked = stylesheetLockMatcher(keepList);
  assert.equal(locked('src/styles/patterns.css'), true);
  assert.equal(locked('src/styles/global.css'), false);
  assert.equal(locked('src/styles/patterns.css.bak'), false, 'a file lock is not a prefix');
  assert.equal(locked('src/lumos/utilities.css'), true);
  assert.equal(locked('src/lumos/added/later.css'), true, 'files added under a locked folder are locked');
  assert.equal(locked('src/lumos-extra/x.css'), false, 'a folder lock stops at its slash');
  assert.equal(stylesheetLock(keepList, 'src/lumos/utilities.css'), 'src/lumos/');
  assert.equal(stylesheetLock(keepList, 'src/styles/patterns.css'), 'src/styles/patterns.css');
  assert.equal(stylesheetLock(keepList, 'src/styles/global.css'), undefined);
  assert.equal(folderLock(keepList, 'src/lumos/inner/'), 'src/lumos/');
  assert.equal(folderLock(keepList, 'src/styles/'), undefined);
  assert.throws(() => folderLock(keepList, 'src/styles'), /ends in \//);
  assert.throws(() => stylesheetLock(keepList, 'src/styles/'), /a stylesheet is a file/);
  // Unlocking is removing the entry: the same paths are free again.
  const unlocked = stylesheetLockMatcher(parseStyleKeepList({ version: 1, keep: [] }));
  assert.equal(unlocked('src/lumos/utilities.css'), false);
  assert.equal(unlocked('src/styles/patterns.css'), false);
});
