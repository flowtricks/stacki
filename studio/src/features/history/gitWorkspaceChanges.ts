import assert from 'node:assert/strict';
import { gitWorkspaceTree } from './gitWorkspaceTree';
import { publishGit, type PublishGit } from '../publishing/publishGit';
import { describeFiles, parseNumstat } from '../../../vendor/stacki/electron/git/gitHistory';
import { gitRevision } from './gitWorkspaceContract';
import { GIT_OBJECTS_FETCH, HYDRATE_LIMITS, gitWorkspaceFile, gitWorkspaceRun, type GitWorkspaceRun } from './gitWorkspaceObjects';
import { ReferencedError } from '../../shared/referencedError';

export async function gitWorkspaceChanges(run: GitWorkspaceRun, head: string, tree: string) {
  const output = await run(['diff', '--name-status', '--no-renames', '-z', head, tree]);
  const fields = output.split('\0');
  const files: { readonly status: string; readonly path: string }[] = [];
  for (let index = 0; index < fields.length - 1; index += 2) {
    const status = fields[index];
    const file = fields[index + 1];
    if (!status || !file || !gitWorkspaceFile(file)) {
      throw new Error('Git returned an invalid changed file.');
    }
    files.push({ status, path: file });
  }
  return describeFiles(files).map((file) => ({
    ...file,
    staged: false,
    untracked: file.status === 'A',
  }));
}
export async function gitSelectedTree(git: PublishGit, head: string, draft: string, selection: readonly string[]): Promise<string> {
  if (selection.length === 0) {
    throw new ReferencedError('git.studio.selectFile');
  }
  const run = gitWorkspaceRun(git);
  const changes = await gitWorkspaceChanges(run, head, draft);
  const changed = new Set(changes.map((file) => file.path));
  const files = new Map((await gitWorkspaceTree(run, draft)).map((file) => [file.path, file]));
  const entries = selection.map((file) => {
    if (!changed.has(file)) {
      throw new ReferencedError('git.studio.fileChanged');
    }
    const entry = files.get(file);
    return entry ? `${entry.mode} ${entry.sha}\t${file}\0` : `0 ${'0'.repeat(40)}\t${file}\0`;
  });
  await run(['read-tree', head]);
  await run(['update-index', '-z', '--index-info'], entries.join(''));
  // Inherited entries already came from a validated Git tree. Requiring their blobs
  // here would download unchanged files just to report status or stage a selection.
  return gitRevision(await run(['write-tree', '--missing-ok']));
}

const EMPTY_OBJECT = '0'.repeat(40);

/**
 * Lines added plus deleted between the commit and the draft, as Desktop's main counts them (`changedLines` in git:info,
 * electron/git/gitHistory.ts): a binary file is a change with no lines, and the snapshot holds only editor-managed files,
 * so generated and ignored files never count. Undefined when GitHub cannot send the contents; the reminder then counts
 * time alone, never a wrong number.
 *
 * Why it fetches: the workspace is a blobless partial clone, and counting lines reads both sides of each change. Left to
 * itself, git would fetch each missing content in its own request (issue #104), so the ones missing are named first
 * without fetching and asked for in batches (HYDRATE_LIMITS.batchObjects each). A draft's side was written locally; the
 * commit's side of a file already counted stays local, so a status read after an edit asks GitHub for nothing unless a new
 * file changed.
 */
export async function gitWorkspaceChangedLines(git: PublishGit, head: string, tree: string): Promise<number | undefined> {
  const run = gitWorkspaceRun(git);
  const raw = await run(['diff', '--raw', '-z', '--no-renames', '--no-abbrev', gitRevision(head), gitRevision(tree)]);
  const objects = changedObjects(raw);
  if (objects.length > 0) {
    // A content named directly, not reached through a tree, makes rev-list stop with "bad object" when it is absent,
    // even with --missing=print (Git 2.39, the container's). --ignore-missing skips it instead, so every content not
    // listed back is one to fetch.
    const listed = await run(['rev-list', '--objects', '--missing=print', '--ignore-missing', '--stdin'], objects.map((object) => object + '\n').join(''));
    const present = new Set(
      listed
        .split('\n')
        .filter((line) => line !== '' && !line.startsWith('?'))
        .map((line) => line.slice(0, 40)),
    );
    const missing = objects.filter((object) => !present.has(object)).map((object) => gitRevision(object));
    assert(missing.length <= objects.length, 'Only changed contents are missing');
    for (let start = 0; start < missing.length; start += HYDRATE_LIMITS.batchObjects) {
      const batch = missing.slice(start, start + HYDRATE_LIMITS.batchObjects);
      const fetched = await publishGit(git, GIT_OBJECTS_FETCH, batch.map((object) => object + '\n').join(''));
      if (!fetched.ok) {
        // Offline or refused: the status still reads, and the reminder counts time alone.
        return undefined;
      }
    }
  }
  const lines = parseNumstat(await run(['diff', '--numstat', '-z', '--no-renames', gitRevision(head), gitRevision(tree)]));
  assert(lines >= 0, 'Changed lines are not negative');
  return lines;
}

/**
 * The contents both sides of `git diff --raw -z --no-abbrev` name (`:mode mode before after status NUL path NUL` per file),
 * without the empty side of an added or deleted file.
 */
export function changedObjects(raw: string): readonly string[] {
  const fields = raw.split('\0');
  const objects = new Set<string>();
  let files = 0;
  for (let index = 0; index + 1 < fields.length; index += 2) {
    const match = /^:\d{6} \d{6} ([0-9a-f]{40}) ([0-9a-f]{40}) [A-Z]$/.exec(fields[index] ?? '');
    const before = match?.[1];
    const after = match?.[2];
    if (before === undefined || after === undefined || !fields[index + 1]) {
      throw new Error('Git returned an invalid changed file.');
    }
    files += 1;
    for (const object of [before, after]) {
      if (object !== EMPTY_OBJECT) {
        objects.add(object);
      }
    }
  }
  assert(objects.size <= files * 2, 'Each file names at most two contents');
  return [...objects];
}
