// Goal: pin the split between the edit-time check and the stop boundary
// (dx-plan.md A3). An agent's edit is formatted and policy-scanned, and the
// costly type-aware ESLint runs once at the stop over the change set; the
// finding it would have produced at edit time is still refused there.
// Method: one file under the repository root holds an ESLint error and is
// checked in both modes through the real checkFiles; the file is removed even
// when an assertion fails, so the tree is left as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkFiles } from '../../../scripts/policy/checks.mts';

const ROOT = process.cwd();
const PROBE = 'scripts/eslintModeProbe.ts';

test('an edit skips ESLint; the stop boundary refuses the same file', () => {
  const file = path.join(ROOT, PROBE);
  fs.writeFileSync(file, 'export const bad: any = 1;\n');
  try {
    const edited = checkFiles(ROOT, [PROBE], { format: 'check', eslint: 'skip' });
    assert.deepEqual(edited, { kind: 'pass' });
    const stopped = checkFiles(ROOT, [PROBE], { format: 'check', eslint: 'run' });
    assert.equal(stopped.kind, 'fail');
    if (stopped.kind === 'fail') {
      assert.match(stopped.report, /ESLint/);
      assert.match(stopped.report, /Unexpected any/);
    }
  } finally {
    fs.rmSync(file, { force: true });
  }
});
