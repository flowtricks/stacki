// Goal: no Studio verify in CI installs the bake tests' fixture site inside a test batch. The verify runs its suites in
// batches of 20, each a child process with a 300 s limit (scripts/policy/studioChecks.mts); the bake tests install
// test/fixtures/site with `npm ci` the first time they need it, so on Windows a registry stall in that install ran
// the batch out with no message (Check run 47107073321, demoAssetMap and demoBake never reported).
// Method: parse every workflow and, for each job that runs the Studio verify (`npm test -- --checks=studio`, a whole
// `npm test`, or `npm run verify` in studio/), require a step before it that installs the fixture site. The candidate
// workflow already did this; the check reads it too, so the rule holds wherever the verify runs.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';

const FIXTURE_INSTALL = /\bnpm --prefix studio\/test\/fixtures\/site ci\b/;
const WORKFLOWS_MAX = 100;
const STEPS_MAX = 200;

interface Step {
  readonly run: string;
  readonly workingDirectory: string;
}

/** Whether a step runs the Studio verify: the studio checks, a whole gate, or Studio's own verify script. */
export function runsStudioVerify(step: Step): boolean {
  for (const line of step.run.split('\n')) {
    if (/\bnpm test -- --checks=studio\b/.test(line)) {
      return true;
    }
    if (/\bnpm test\s*$/.test(line.trim())) {
      return true;
    }
    if (/\bnpm run verify\b/.test(line)) {
      return step.workingDirectory === 'studio';
    }
  }
  return false;
}

function stepsOf(job: unknown, label: string): readonly Step[] {
  assert.ok(typeof job === 'object' && job !== null, `${label} is a mapping`);
  const steps: unknown = Reflect.get(job, 'steps');
  if (steps === undefined) {
    return [];
  }
  assert.ok(Array.isArray(steps), `${label}.steps is a list`);
  assert.ok(steps.length <= STEPS_MAX, `${label}: the steps are bounded`);
  return steps.map((step: unknown) => {
    assert.ok(typeof step === 'object' && step !== null, `${label}: a step is a mapping`);
    const run: unknown = Reflect.get(step, 'run');
    const directory: unknown = Reflect.get(step, 'working-directory');
    return { run: typeof run === 'string' ? run : '', workingDirectory: typeof directory === 'string' ? directory : '' };
  });
}

test('every job that runs the Studio verify installs the fixture site first', () => {
  const names = readdirSync('.github/workflows').filter((name) => name.endsWith('.yml'));
  assert.ok(names.length <= WORKFLOWS_MAX, 'the workflows are bounded');
  let verifying = 0;
  for (const name of names) {
    const parsed: unknown = parse(readFileSync(`.github/workflows/${name}`, 'utf8'), { maxAliasCount: 0, uniqueKeys: true });
    assert.ok(typeof parsed === 'object' && parsed !== null, `${name} is a mapping`);
    const jobs: unknown = Reflect.get(parsed, 'jobs');
    assert.ok(typeof jobs === 'object' && jobs !== null, `${name} has jobs`);
    for (const [id, job] of Object.entries(jobs)) {
      const steps = stepsOf(job, `${name} ${id}`);
      const verify = steps.findIndex(runsStudioVerify);
      if (verify < 0) {
        continue;
      }
      verifying += 1;
      const install = steps.findIndex((step) => FIXTURE_INSTALL.test(step.run));
      assert.ok(install >= 0, `${name} ${id} installs the fixture site`);
      assert.ok(install < verify, `${name} ${id} installs the fixture site before the verify`);
    }
  }
  assert.ok(verifying >= 3, 'the Check studio job, the create-stacki publish and the candidate verify are all seen');
});

test('the verify is recognised in each form, and the Desktop checks, shards and tiers are not it', () => {
  const at = (run: string, workingDirectory = '') => runsStudioVerify({ run, workingDirectory });
  assert.equal(at('npm test -- --checks=studio'), true);
  assert.equal(at('xvfb-run --auto-servernum npm test -- --checks=studio'), true);
  assert.equal(at('xvfb-run --auto-servernum npm test'), true);
  assert.equal(at('npm run verify', 'studio'), true);
  assert.equal(at('npm run verify'), false, 'the root verify is not Studio’s');
  assert.equal(at('npm test -- --checks=desktop'), false);
  assert.equal(at('npm test -- --shard=1/4'), false);
  assert.equal(at('npm test -- --tier=nightly'), false);
});
