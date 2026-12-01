// Goal: moving a suite out of the every-run gate never makes it stop running. Every suite is in
// exactly one tier; the every-run tier is what the full gate, Check's shards and the pre-push gate
// run; the nightly tier runs every night on all three platforms (nightly.yml) and on every release
// candidate, whose final job, the one promotion reads, needs it (candidate.yml).
// Methodology: properties over the real suite list (the tiers partition it, the nightly tier is the
// suites testSuites.ts marks and nothing else, every shard of the every-run tier leaves nightly
// suites out), the gate plan for a nightly run, and the real workflow files parsed with the YAML
// parser: which command each job runs, on which platforms, and what the final candidate job needs.
// Negative checks: a tier that dropped a suite, a nightly suite in a shard, a nightly run that also
// took a shard, or a workflow that stopped running the tier fails one of the assertions here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import { gatePlanFor } from '#dist/scripts/gate/gatePlan.js';
import { discoverTestFiles, SUITE_TIERS, suitesFor, suitesInTier, tierOf } from '#dist/scripts/gate/testDiscovery.js';
import { suitesInShard } from '#dist/scripts/gate/testShard.js';
import { TEST_SUITES } from '#dist/scripts/gate/testSuites.js';

const realSuites = suitesFor(discoverTestFiles(process.cwd()));
const PLATFORMS = ['ubuntu-latest', 'macos-latest', 'windows-latest'];

type Mapping = Readonly<Record<string, unknown>>;

function mapping(value: unknown, label: string): Mapping {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} is a mapping`);
  return Object.fromEntries(Object.entries(value));
}

function workflowJobs(name: string): Mapping {
  const source = readFileSync(`.github/workflows/${name}`, 'utf8');
  assert.ok(source.length < 100_000, `${name} is within the read bound`);
  return mapping(mapping(parse(source, { maxAliasCount: 0, uniqueKeys: true }), name)['jobs'], `${name} jobs`);
}

function runsOf(job: unknown): readonly string[] {
  const steps = mapping(job, 'job')['steps'];
  assert.ok(Array.isArray(steps), 'a job has steps');
  return steps.map((step: unknown) => String(mapping(step, 'step')['run'] ?? ''));
}

function platformsOf(job: unknown): unknown {
  return mapping(mapping(mapping(job, 'job')['strategy'], 'strategy')['matrix'], 'matrix')['os'];
}

test('the tiers partition the real suites: each suite is in exactly one', () => {
  assert.ok(realSuites.length > 100, 'the real list was discovered');
  const seen = new Map<string, number>();
  for (const tier of SUITE_TIERS) {
    for (const suite of suitesInTier(realSuites, tier)) {
      assert.equal(tierOf(suite), tier);
      seen.set(suite.file, (seen.get(suite.file) ?? 0) + 1);
    }
  }
  assert.equal(seen.size, realSuites.length, 'the union of the tiers is every suite');
  assert.ok(
    [...seen.values()].every((times) => times === 1),
    'no suite is in two tiers',
  );
});

test('the nightly tier is exactly the suites testSuites.ts marks, and it holds the Design mode soaks', () => {
  const marked = Object.entries(TEST_SUITES)
    .filter(([, options]) => options.tier === 'nightly')
    .map(([file]) => file)
    .sort();
  const nightly = suitesInTier(realSuites, 'nightly').map((suite) => suite.file);
  assert.deepEqual([...nightly].sort(), marked);
  assert.ok(nightly.includes('test/renderer/app/designMode/designModePagesSoak.test.js'), 'the longest soak runs nightly');
  assert.ok(nightly.length < realSuites.length / 10, 'the nightly tier stays the exception, not the gate');
  const everyRun = suitesInTier(realSuites, 'every-run');
  assert.ok(!everyRun.some((suite) => suite.options.tier === 'nightly'), 'no nightly suite in the every-run tier');
});

test("Check's shards carry the every-run tier only, and together all of it", () => {
  const everyRun = suitesInTier(realSuites, 'every-run');
  const sharded = [1, 2, 3, 4].flatMap((index) => suitesInShard(everyRun, { index, count: 4 }));
  assert.equal(sharded.length, everyRun.length);
  assert.ok(!sharded.some((suite) => tierOf(suite) === 'nightly'));
});

test('a nightly run builds fresh, skips the static checks, and takes no shard, checks part or names', () => {
  const nightly = suitesInTier(realSuites, 'nightly');
  const plan = gatePlanFor({ queries: [], selected: nightly, tier: 'nightly' });
  assert.equal(plan.kind, 'full');
  assert.equal(plan.staticChecks, 'skip');
  assert.throws(() => gatePlanFor({ queries: [], selected: nightly, tier: 'nightly', shard: { index: 1, count: 4 } }), /nightly tier runs whole/);
  assert.throws(() => gatePlanFor({ queries: [], selected: nightly, tier: 'nightly', part: 'checks-all' }), /nightly tier runs whole/);
  assert.throws(() => gatePlanFor({ queries: ['designModeSoak'], selected: nightly, tier: 'nightly' }), /nightly tier runs whole/);
  assert.equal(gatePlanFor({ queries: [], selected: realSuites }).staticChecks, 'run', 'the every-run gate keeps its static checks');
});

test('nightly.yml runs the nightly tier every night on all three platforms and reports a red night', () => {
  const source = readFileSync('.github/workflows/nightly.yml', 'utf8');
  const on = mapping(mapping(parse(source, { maxAliasCount: 0, uniqueKeys: true }), 'nightly.yml')['on'], 'on');
  assert.ok(Array.isArray(on['schedule']) && on['schedule'].length > 0, 'it runs on a schedule');
  const jobs = workflowJobs('nightly.yml');
  assert.deepEqual(platformsOf(jobs['suites']), PLATFORMS);
  const runs = runsOf(jobs['suites']);
  assert.ok(runs.some((run) => run.endsWith('npm test -- --tier=nightly')));
  const report = mapping(jobs['report'], 'report');
  assert.deepEqual(report['needs'], ['suites']);
  assert.match(String(report['if']), /failure\(\)/, 'a failure is reported, not only shown in the run list');
  assert.ok(runsOf(report).some((run) => run.includes('gh issue create')));
});

test('every release candidate runs the nightly tier on all three platforms before it can be promoted', () => {
  const jobs = workflowJobs('candidate.yml');
  const nightly = mapping(jobs['nightly-suites'], 'nightly-suites');
  assert.equal(nightly['if'], "needs.plan.outputs.build == 'true'", 'it runs whenever the candidate builds');
  assert.deepEqual(platformsOf(nightly), PLATFORMS);
  assert.ok(runsOf(nightly).some((run) => run.endsWith('npm test -- --tier=nightly')));
  const needs = mapping(jobs['candidate'], 'candidate')['needs'];
  assert.ok(Array.isArray(needs) && needs.includes('nightly-suites'), 'the job promote.mts reads needs the nightly suites');
});

test("Check's shards run the every-run gate, never the nightly tier", () => {
  const runs = runsOf(workflowJobs('check.yml')['shard']);
  assert.ok(runs.some((run) => run.endsWith('npm test -- --shard=${{ matrix.shard }}/4')));
  assert.ok(!runs.some((run) => run.includes('--tier=')));
});
