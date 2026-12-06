// Goal: Studio's whole check (assemble, two compilers, lint and formatting over all of Studio)
// runs at an agent's finish and at a commit whenever the changed files are what Studio is built
// from, and never after a single agent edit, which used to re-run it on every change (D9).
// Methodology: the pure decision over file lists: each source root Studio is built from, files
// outside them, an empty list, and the same lists under both scopes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runChild } from '../../../scripts/policy/child.mts';
import { POLICY_LIMITS } from '../../../scripts/policy/limits.mts';
import { studioAffected, studioCheckWanted } from '../../../scripts/policy/studioChecks.mts';

const BUILT_FROM = ['studio/src/app/App.tsx', 'src/ui/Popup.tsx', 'shared/core/assert.ts', 'electron/main.ts'];
const OUTSIDE = ['docs/engineering-plan.md', 'scripts/gate/runTests.ts', 'test/renderer/ui/scrollGutter.test.ts', 'README.md'];

test('a finish or a commit runs the Studio check for every root Studio is built from', () => {
  for (const file of BUILT_FROM) {
    assert.equal(studioCheckWanted([file], 'whole'), true, file);
    assert.equal(studioCheckWanted([...OUTSIDE, file], 'whole'), true, `${file} among others`);
  }
});

test('files Studio is not built from never run it, and neither does an empty list', () => {
  assert.equal(studioCheckWanted(OUTSIDE, 'whole'), false);
  assert.equal(studioCheckWanted([], 'whole'), false);
  assert.equal(studioAffected(OUTSIDE), false);
});

test('a single agent edit never runs the whole Studio check, whatever it touched', () => {
  for (const file of [...BUILT_FROM, ...OUTSIDE]) {
    assert.equal(studioCheckWanted([file], 'skip'), false, file);
  }
  assert.equal(studioCheckWanted(BUILT_FROM, 'skip'), false);
});

// The nightly of 2026-12-06 cut a Studio test batch off at the 300 s child limit on a slow macOS runner, so a batch has its
// own, longer limit; one command may be given it, and nothing may be given more.
test('a Studio test batch may run longer than an ordinary child, within the whole Studio check', () => {
  assert.ok(POLICY_LIMITS.studioBatchTimeoutMsMax > POLICY_LIMITS.childTimeoutMsMax);
  assert.ok(POLICY_LIMITS.studioBatchTimeoutMsMax <= 25 * 60 * 1000, 'under the 25 minutes the whole Studio check may take');
  const accepted = runChild(process.execPath, ['-e', '0'], { cwd: process.cwd(), timeoutMs: POLICY_LIMITS.studioBatchTimeoutMsMax });
  assert.equal(accepted.status, 0);
  assert.throws(
    () => runChild(process.execPath, ['-e', '0'], { cwd: process.cwd(), timeoutMs: POLICY_LIMITS.studioBatchTimeoutMsMax + 1 }),
    /runChild: timeout exceeds limit/,
  );
});
