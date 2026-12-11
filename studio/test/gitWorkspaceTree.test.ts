/** Check metadata-only tree parsing with valid modes and adversarial Git output.
 * No blob contents should be requested while preparing status or commit selection. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gitWorkspaceTree } from '../src/features/history/gitWorkspaceTree';

const revision = 'a'.repeat(40);
test('workspace tree reads metadata and excludes links and submodules', async () => {
  const files = await gitWorkspaceTree(async (args) => {
    assert.deepEqual(args, ['ls-tree', '-r', '-z', revision]);
    return [
      `100644 blob ${revision}\tsrc/pages/index.astro`,
      `100755 blob ${revision}\tscript`,
      `120000 blob ${revision}\tlink`,
      `160000 commit ${revision}\tsubmodule`,
      '',
    ].join('\0');
  }, revision);
  assert.deepEqual(
    files.map((file) => file.path),
    ['src/pages/index.astro', 'script'],
  );
});

test('workspace tree rejects malformed, unsafe and duplicate metadata', async () => {
  const entry = `100644 blob ${revision}\tfile\0`;
  for (const output of ['invalid\0', `100644 blob ${revision}\t../outside\0`, `100600 blob ${revision}\tfile\0`, entry + entry]) {
    await assert.rejects(gitWorkspaceTree(async () => output, revision));
  }
});

test('workspace tree lists every file of a very large and very deep project', async () => {
  const deep = `src/${'folder/'.repeat(80)}${'name'.repeat(150)}.astro`;
  const paths = [...Array.from({ length: 120_000 }, (_, index) => `src/pages/page-${index}.astro`), deep];
  const files = await gitWorkspaceTree(async () => paths.map((file) => `100644 blob ${revision}\t${file}\0`).join(''), revision);
  assert.equal(files.length, paths.length);
  assert.equal(files.at(-1)?.path, deep);
});
