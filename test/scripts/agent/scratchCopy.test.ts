// Goal: scripts/agent/scratchCopy.mts gives an isolated copy holding what git
// sees and nothing else. Method: a small real repository in a temp folder with
// a tracked file, an uncommitted edit, an untracked file, an ignored file, a
// deleted file, a node_modules folder and a `.claude/worktrees` checkout that
// git is NOT told to ignore; then the copy is read back from disk and from git.
// Targets inside the repository, around it, or already in use are refused.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { scratchCopy } from '../../../scripts/agent/scratchCopy.mts';

function git(cwd: string, ...arguments_: readonly string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...arguments_], {
    cwd,
    encoding: 'utf8',
  });
}

function write(root: string, file: string, text: string): void {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

function fixture(): { readonly base: string; readonly root: string } {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-scratch-')));
  const root = path.join(base, 'repo');
  write(root, '.gitignore', 'node_modules/\ndist/\n');
  write(root, 'src/kept.ts', 'committed\n');
  write(root, 'src/gone.ts', 'deleted later\n');
  write(root, '.claude/settings.json', '{}\n');
  git(root, 'init', '--quiet');
  git(root, 'add', '-A');
  git(root, 'commit', '--quiet', '-m', 'start');
  write(root, 'src/kept.ts', 'uncommitted\n');
  write(root, 'src/new file.ts', 'untracked\n');
  write(root, 'dist/built.js', 'ignored\n');
  write(root, 'node_modules/package/index.js', 'installed\n');
  write(root, '.claude/worktrees/agent-1/big.ts', 'another checkout\n');
  fs.rmSync(path.join(root, 'src/gone.ts'));
  return { base, root };
}

test('the copy holds tracked, edited and untracked files, and no .claude or ignored output', () => {
  const { base, root } = fixture();
  try {
    const target = path.join(base, 'copy');
    const copy = scratchCopy(root, target);
    assert.ok(copy.ok);
    assert.equal(copy.files, 3, '.gitignore, kept.ts and the new file');
    assert.equal(fs.readFileSync(path.join(target, 'src/kept.ts'), 'utf8'), 'uncommitted\n');
    assert.equal(fs.readFileSync(path.join(target, 'src/new file.ts'), 'utf8'), 'untracked\n');
    for (const absent of ['.claude', 'dist', 'src/gone.ts']) {
      assert.equal(fs.existsSync(path.join(target, absent)), false, absent);
    }
    assert.deepEqual(copy.linked, ['node_modules']);
    assert.ok(fs.lstatSync(path.join(target, 'node_modules')).isSymbolicLink());
    // The same HEAD without a second set of objects, so diffs read as in the source.
    assert.equal(git(target, 'rev-parse', 'HEAD'), git(root, 'rev-parse', 'HEAD'));
    assert.match(git(target, 'diff', '--', 'src/kept.ts'), /\+uncommitted/);
    assert.match(git(target, 'count-objects', '-v'), /^count: 0$/m);
    assert.doesNotMatch(git(target, 'status', '--porcelain'), /\.claude|node_modules/);
    // The source is as it was.
    assert.equal(fs.readFileSync(path.join(root, '.claude/worktrees/agent-1/big.ts'), 'utf8'), 'another checkout\n');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a target inside the repository, around it, or already in use is refused', () => {
  const { base, root } = fixture();
  try {
    fs.symlinkSync(root, path.join(base, 'link'), 'junction');
    const refused: readonly [string, RegExp][] = [
      [root, /inside the repository/],
      [path.join(root, 'copy'), /inside the repository/],
      [path.join(root, '.claude', 'worktrees', 'copy'), /inside the repository/],
      [path.join(base, 'link', 'copy'), /inside the repository/],
      [base, /contains the repository/],
    ];
    for (const [target, message] of refused) {
      const copy = scratchCopy(root, target);
      assert.equal(copy.ok, false, target);
      if (!copy.ok) {
        assert.match(copy.error, message, target);
      }
    }
    assert.equal(fs.existsSync(path.join(root, 'copy')), false);
    write(base, 'used/file.txt', 'x');
    const used = scratchCopy(root, path.join(base, 'used'));
    assert.equal(used.ok, false);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});
