// Goal: a temporary folder that cannot be removed yet never changes the answer of the work that used it. On Windows the
// folder a process ran in stays held for a moment after the process ends, and the removal is refused with EBUSY.
// Method: the removals of one named temporary are refused (test/helpers/heldFolder.ts) while the real function runs, and
// its answer is compared with what it answers otherwise; once released, the temporary must go by itself.
// sanityStudioTypes.test.js and lintAuditsService.test.ts hold the same for their own processes.
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { commit } from '#dist/electron/git/gitSnapshot.js';
import { installAdapter } from '#dist/electron/handlers/ai/agentInstaller.js';
import { ADAPTERS } from '#dist/electron/handlers/ai/agentRegistry.js';
import { GIT_SNAPSHOTS } from '#dist/electron/handlers/ai/treeSnapshot.js';
import { setToolPathHome } from '#dist/electron/lib/nodeTools.js';
import { holdTemporary, type Held } from '../../helpers/heldFolder.ts';
import { waitFor } from '../../helpers/waitFor.js';

setToolPathHome(os.homedir());

function folder(context: TestContext): string {
  const made = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-held-')));
  context.after(() => fs.rmSync(made, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  return made;
}

function repository(context: TestContext): string {
  const root = folder(context);
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['config', 'user.email', 'test@example.com'],
    ['config', 'user.name', 'Test'],
  ]) {
    execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  }
  return root;
}

const git = (cwd: string, args: readonly string[]): Promise<{ readonly stdout: string; readonly stderr: string }> =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd }, (error, stdout, stderr) => (error === null ? resolve({ stdout, stderr }) : reject(error)));
  });

/** What was refused is still there, and goes once nothing holds it. */
async function goesOnceReleased(held: Held): Promise<void> {
  const [left] = held.refused;
  assert.ok(left !== undefined, 'the removal was refused at least once');
  assert.ok(fs.existsSync(left));
  held.release();
  await waitFor({ what: `${left} is removed`, read: () => fs.existsSync(left), until: (there) => !there });
}

test('a version is saved though the file with its message is held', async (context) => {
  const root = repository(context);
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n');
  const held = holdTemporary(context, 'stacki-message-');
  const saved = await commit(git, { projectPath: root, message: 'long '.repeat(4_000) });
  assert.equal(saved.ok, true);
  assert.match(execFileSync('git', ['log', '-1', '--format=%s'], { cwd: root, encoding: 'utf8' }), /^long long/);
  await goesOnceReleased(held);
});

test('a version of many picked files is saved though the list of them is held', async (context) => {
  const root = repository(context);
  const files = Array.from({ length: 201 }, (_, index) => `file-${String(index)}.txt`);
  files.forEach((file) => fs.writeFileSync(path.join(root, file), file));
  const held = holdTemporary(context, 'stacki-pathspec-');
  const saved = await commit(git, { projectPath: root, message: 'picked', paths: files });
  assert.equal(saved.files, files.length);
  await goesOnceReleased(held);
});

test('a snapshot of the project is answered though its copy of the index is held', async (context) => {
  const root = repository(context);
  fs.writeFileSync(path.join(root, 'a.txt'), 'one\n');
  const held = holdTemporary(context, 'stacki-ai-index-');
  assert.match((await GIT_SNAPSHOTS.snapshot(root)) ?? '', /^[0-9a-f]{40}$/);
  await goesOnceReleased(held);
});

test('an adapter that cannot be installed says why though its folder is held', async (context) => {
  const userData = folder(context);
  const staged: string[] = [];
  const npm = (cwd: string): Promise<never> => {
    staged.push(path.basename(cwd));
    return Promise.reject(new Error('npm was stopped'));
  };
  const held = holdTemporary(context, '.staging-');
  const outcome = await installAdapter(userData, ADAPTERS.claude, {}, npm);
  assert.equal(outcome.ok, false);
  assert.match(outcome.ok ? '' : outcome.error, /npm was stopped/);
  assert.deepEqual(
    held.refused.slice(0, 1).map((file) => path.basename(file)),
    staged,
  );
  await goesOnceReleased(held);
});
