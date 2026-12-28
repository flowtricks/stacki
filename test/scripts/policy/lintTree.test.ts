// Goal: linting the repository in groups checks exactly the files one whole run would, and a
// finding in any group fails the run.
// Method: ESLint itself says which of the repository's files each group ignores, and every file a
// whole run lints must belong to exactly one group. The runner is driven with a stand-in for
// ESLint: all groups clean, then (negative space) each group failing in turn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ESLint } from 'eslint';
import { LINT_GROUPS, lintTree } from '../../../scripts/policy/lintTree.mts';
import { repositoryFiles } from '../../../scripts/policy/scan.mts';

// The runner starts every suite at the repository root.
const REPOSITORY = process.cwd();
const LINTED = /\.(?:cjs|js|jsx|mjs|mts|ts|tsx)$/;

test('every file a whole run lints is linted by exactly one group', async () => {
  const whole = new ESLint({ cwd: REPOSITORY });
  const groups = LINT_GROUPS.map((group) => ({
    prefix: group.target === '.' ? '' : `${group.target}/`,
    eslint: new ESLint({ cwd: REPOSITORY, ignorePatterns: [...group.ignorePatterns] }),
  }));
  const files = repositoryFiles(REPOSITORY).filter((file) => LINTED.test(file));
  let lintedCount = 0;
  for (const file of files) {
    const expected = (await whole.isPathIgnored(file)) ? 0 : 1;
    let owners = 0;
    for (const group of groups) {
      if (file.startsWith(group.prefix) && !(await group.eslint.isPathIgnored(file))) {
        owners += 1;
      }
    }
    assert.equal(owners, expected, file);
    lintedCount += expected;
  }
  assert.ok(lintedCount > 0, 'the repository has files to lint');
});

test('a finding in any group fails the run, and the other groups still run', () => {
  const clean = { status: 0, stdout: '', stderr: '' };
  assert.equal(lintTree(() => clean).status, 0);
  for (const failing of LINT_GROUPS) {
    const targets: string[] = [];
    const result = lintTree(([target = '']) => {
      targets.push(target);
      return target === failing.target ? { status: 1, stdout: `finding in ${target}\n`, stderr: '' } : clean;
    });
    assert.equal(result.status, 1, failing.target);
    assert.equal(result.stdout, `finding in ${failing.target}\n`);
    assert.deepEqual(
      targets,
      LINT_GROUPS.map((group) => group.target),
    );
  }
});
