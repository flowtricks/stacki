// Goal: the checked-in shard plan (scripts/gate/shardPlan.ts, F1) assigns the measured suites to four
// shards so the modeled shard times finish together, keeps the alone suites evenly spread, and falls
// back to the stable hash for a suite it did not measure. A plan that no longer matches its own
// durations, or that puts a suite in no shard, would make CI skip a suite silently.
// Methodology: parse the committed plan and judge it; regenerate it from its durations and compare
// the assignment; prove the union and disjointness through the gate's own suitesInShard; then break
// one field at a time and pin the parser's refusal.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { discoverTestFiles, suitesFor, type Suite } from '#dist/scripts/gate/testDiscovery.js';
import { judgeShardPlan, parseShardPlan, planShards, serializeShardPlan, SHARD_PLAN_LIMITS } from '#dist/scripts/gate/shardPlan.js';
import { repositoryRoot } from '#dist/scripts/lib/repoRoot.js';
import { shardFor, shardOf, suitesInShard } from '#dist/scripts/gate/testShard.js';

const root = repositoryRoot();
const realSuites = suitesFor(discoverTestFiles(root));
const aloneFiles = new Set(realSuites.filter((suite) => suite.options.phase === 'alone').map((suite) => suite.file));

const parsedPlan = (): ReturnType<typeof parseShardPlan> => {
  const input: unknown = JSON.parse(readFileSync(join(root, 'scripts', 'gate', 'shardPlan.json'), 'utf8'));
  return parseShardPlan(input);
};

const planOutcome = parsedPlan();
if (planOutcome.kind !== 'parsed') {
  throw new Error(planOutcome.problems.join('\n'));
}
const plan = planOutcome.plan;

const sortedEntries = (map: ReadonlyMap<string, number>): readonly (readonly [string, number])[] =>
  [...map.entries()].sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));

const base = (): Record<string, unknown> => ({
  schema: 'stacki-shard-plan/1',
  measuredAt: '2026-12-01T15:10:40.000Z',
  platform: 'linux-x64',
  count: 4,
  jobs: 4,
  durations: { 'test/a.test.ts': 1_000 },
  shards: { 'test/a.test.ts': 1 },
});

const withField = (field: string, value: unknown): unknown => ({ ...base(), [field]: value });

const invalid = (input: unknown, expected: string): void => {
  const outcome = parseShardPlan(input);
  assert.equal(outcome.kind, 'invalid');
  if (outcome.kind !== 'invalid') {
    return;
  }
  assert.ok(
    outcome.problems.some((problem) => problem.includes(expected)),
    `expected a problem mentioning ${JSON.stringify(expected)}, got:\n${outcome.problems.join('\n')}`,
  );
};

test('the checked-in plan parses, meets its bounds, and regenerates to the same assignment', () => {
  assert.equal(plan.count, 4);
  assert.ok(plan.durations.size > 1_500, `only ${plan.durations.size} suites measured`);
  const verdict = judgeShardPlan(plan, aloneFiles);
  assert.deepEqual(verdict.problems, []);
  assert.ok(verdict.imbalancePercent <= SHARD_PLAN_LIMITS.imbalancePercentMax, `${verdict.imbalancePercent.toFixed(1)}% imbalance`);
  assert.equal(
    verdict.aloneCounts.reduce((sum, count) => sum + count, 0),
    aloneFiles.size,
    'every alone suite is in the plan',
  );
  for (const [index, count] of verdict.aloneCounts.entries()) {
    assert.ok(count <= SHARD_PLAN_LIMITS.alonePerShardMax, `shard ${index + 1} holds ${count} alone suites`);
  }
  const regenerated = planShards({
    suites: realSuites,
    durations: plan.durations,
    count: plan.count,
    jobs: plan.jobs,
    measuredAt: plan.measuredAt,
    platform: plan.platform,
  });
  assert.deepEqual(sortedEntries(regenerated.shards), sortedEntries(plan.shards));
});

test('the plan partitions the real suites, and an unmeasured suite keeps its hash shard', () => {
  const shards = [1, 2, 3, 4].map((index) => suitesInShard(realSuites, { index, count: 4 }, plan));
  const seen = new Map<string, number>();
  for (const shard of shards) {
    for (const suite of shard) {
      seen.set(suite.file, (seen.get(suite.file) ?? 0) + 1);
    }
  }
  assert.equal(seen.size, realSuites.length, 'the union of the four shards is every suite');
  for (const suite of realSuites) {
    assert.equal(seen.get(suite.file), 1, `${suite.file} is in one shard`);
  }

  const forward = suitesInShard(realSuites, { index: 2, count: 4 }, plan).map((suite) => suite.file);
  const reversed = suitesInShard([...realSuites].reverse(), { index: 2, count: 4 }, plan).map((suite) => suite.file);
  assert.deepEqual([...reversed].sort(), [...forward].sort(), 'order does not move a suite');

  const added: Suite = { file: 'test/new/added.test.ts', name: 'new/added', options: {} };
  const withAdded = [...realSuites, added];
  const containing = [1, 2, 3, 4].filter((index) => suitesInShard(withAdded, { index, count: 4 }, plan).some((suite) => suite.file === added.file));
  assert.deepEqual(containing, [shardOf(added.file, 4)], 'an unmeasured suite goes to its hash shard');
  for (const index of [1, 2, 3, 4]) {
    const before = suitesInShard(realSuites, { index, count: 4 }, plan).map((suite) => suite.file);
    const after = suitesInShard(withAdded, { index, count: 4 }, plan)
      .map((suite) => suite.file)
      .filter((file) => file !== added.file);
    assert.deepEqual(after, before, 'a new suite moves no measured suite');
  }

  // The plan is for four shards; another count uses the hash and still partitions.
  const three = [1, 2, 3].map((index) => suitesInShard(realSuites, { index, count: 3 }, plan));
  assert.equal(three.flat().length, realSuites.length);
});

test('a plan for another count or an out-of-range shard is not trusted', () => {
  for (const suite of realSuites.slice(0, 20)) {
    assert.equal(shardFor(suite.file, { index: 1, count: 3 }, plan), shardOf(suite.file, 3), 'a plan for four is unused for three');
  }
  const broken = { ...plan, shards: new Map(plan.shards).set('test/a.test.ts', 9) };
  assert.throws(() => shardFor('test/a.test.ts', { index: 1, count: 4 }, broken), /outside 1 to 4/);
});

test('the parser refuses a malformed plan and names the field', () => {
  invalid(undefined, 'expected an object');
  invalid(withField('extra', true), 'unknown field');
  invalid(withField('schema', 'stacki-shard-plan/2'), 'schema');
  invalid(withField('measuredAt', '2026-12-01'), 'timestamp');
  invalid(withField('platform', ''), 'non-empty string');
  invalid(withField('count', 0), 'count');
  invalid(withField('count', 17), 'count');
  invalid(withField('jobs', 0), 'jobs');
  invalid(withField('durations', 'x'), 'expected an object');
  invalid(withField('durations', {}), 'at least one');
  invalid(withField('durations', { 'test/a.test.ts': -1 }), 'integer');
  invalid(withField('durations', { 'test/a.test.ts': 1.5 }), 'integer');
  invalid(withField('durations', { 'test/a.test.ts': SHARD_PLAN_LIMITS.durationMsMax + 1 }), 'integer');
  invalid(withField('durations', { '/absolute.test.ts': 1 }), 'repository path');
  invalid(withField('shards', { 'test/a.test.ts': 0 }), 'integer');
  invalid(withField('shards', { 'test/a.test.ts': 5 }), 'integer');
  invalid(withField('shards', { 'test/b.test.ts': 1 }), 'has no duration');
  invalid(withField('shards', {}), 'has no shard');
  const tooMany = Object.fromEntries(Array.from({ length: SHARD_PLAN_LIMITS.suitesMax + 1 }, (_, index) => [`test/suite${index}.test.ts`, 1]));
  invalid(withField('durations', tooMany), 'exceeds the');
});

test('a plan serializes and parses back, and a plan that cannot be made is refused', () => {
  const input: unknown = JSON.parse(serializeShardPlan(plan));
  const outcome = parseShardPlan(input);
  assert.equal(outcome.kind, 'parsed');
  if (outcome.kind !== 'parsed') {
    return;
  }
  assert.deepEqual(sortedEntries(outcome.plan.shards), sortedEntries(plan.shards));
  assert.deepEqual(sortedEntries(outcome.plan.durations), sortedEntries(plan.durations));

  const aloneSuites: readonly Suite[] = Array.from({ length: 5 }, (_, index) => ({
    file: `test/alone${index}.test.ts`,
    name: `alone${index}`,
    options: { phase: 'alone' },
  }));
  assert.throws(
    () =>
      planShards({
        suites: aloneSuites,
        durations: new Map(aloneSuites.map((suite) => [suite.file, 1_000])),
        count: 1,
        jobs: 4,
        measuredAt: '2026-12-01T15:10:40.000Z',
        platform: 'linux-x64',
      }),
    /do not fit/,
  );
});
