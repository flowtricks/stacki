// Goal: linting the repository in groups checks exactly the files one whole run would, and a
// finding in any group fails the run.
// Method: ESLint itself says which of the repository's files each group ignores, and every file a
// whole run lints must belong to exactly one group. Studio's own ESLint config loads its rules from
// studio/vendor/stacki, a generated copy no checkout has, so the test assembles it first, as every
// Studio check does (scripts/policy/studioChecks.mts); assembling an up-to-date copy changes nothing.
// Where Studio's packages are not installed it cannot be, and the test says it left Studio out. The runner is driven with a stand-in for
// ESLint: all groups clean, then (negative space) each group failing in turn.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ESLint } from 'eslint';
import { LINT_GROUPS, lintTree } from '../../../scripts/policy/lintTree.mts';
import { runChild } from '../../../scripts/policy/child.mts';
import { repositoryFiles } from '../../../scripts/policy/scan.mts';

// The runner starts every suite at the repository root.
const REPOSITORY = process.cwd();
const LINTED = /\.(?:cjs|js|jsx|mjs|mts|ts|tsx)$/;
const STUDIO = path.join(REPOSITORY, 'studio');

/** Makes Studio's ESLint config loadable; false where Studio's packages, which do that, are not installed. */
function assembleStudio(): boolean {
  const tsx = path.join(STUDIO, 'node_modules/tsx/dist/cli.mjs');
  if (!existsSync(tsx)) {
    return false;
  }
  const assembled = runChild(process.execPath, [tsx, 'scripts/assemble.ts'], { cwd: STUDIO });
  assert.equal(assembled.status, 0, assembled.stdout + assembled.stderr);
  return true;
}

test('every file a whole run lints is linted by exactly one group', async (context) => {
  const studio = assembleStudio();
  if (!studio) {
    context.diagnostic('Studio is left out: its packages are not installed (npm run studio:install)');
  }
  const whole = new ESLint({ cwd: REPOSITORY });
  const groups = LINT_GROUPS.map((group) => ({
    prefix: group.target === '.' ? '' : `${group.target}/`,
    eslint: new ESLint({ cwd: REPOSITORY, ignorePatterns: [...group.ignorePatterns] }),
  }));
  const files = repositoryFiles(REPOSITORY).filter((file) => LINTED.test(file) && (studio || !file.startsWith('studio/')));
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
  assert.equal(
    files.some((file) => file.startsWith('studio/')),
    studio,
    'Studio is checked wherever its packages are installed',
  );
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
