// Goal: each `test (<os>)` aggregate in check.yml is green only when every job that platform is
// expected to run in this event is present once and green: on a push, its checks and all four
// shards; on a pull request, no macOS jobs at all, and a macOS shard that did run must not fail
// (the test keeps the skipped shape as a guard, although the workflow now omits the entries).
// releaseStatus applies the same rule to a main run that has shard jobs.
// Methodology: assessShards and checkJobProblems get built job lists: all green, then each single
// defect, the event-dependent sets, and a run from before sharding (no shard jobs) that must still
// be judged as before.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessShards, parseShardArguments } from '../../../scripts/release/checkShards.mts';
import {
  CHECK_OPERATING_SYSTEMS,
  CHECK_SHARD_COUNT,
  checkJobProblems,
  REQUIRED_CHECK_JOBS,
  shardJobName,
  staticJobName,
  staticJobsFor,
  studioJobName,
  studioJobsFor,
  type CheckJob,
} from '../../../scripts/release/releaseStatus.mts';

const job = (name: string, conclusion = 'success'): CheckJob => ({ name, status: 'completed', conclusion });
const shardsFor = (os: string): readonly CheckJob[] => [
  ...staticJobsFor(os).map((name) => job(name)),
  ...studioJobsFor(os).map((name) => job(name)),
  ...Array.from({ length: CHECK_SHARD_COUNT }, (_, index) => job(shardJobName(os, index + 1))),
];
const allShards = CHECK_OPERATING_SYSTEMS.flatMap(shardsFor);

test('a platform is green only with every shard present once and green', () => {
  assert.equal(shardJobName('ubuntu-latest', 2), 'test shard (ubuntu-latest, 2/4)');
  assert.deepEqual(assessShards('ubuntu-latest', allShards, 'push'), { kind: 'green' });
  const red = allShards.map((candidate) => (candidate.name === shardJobName('ubuntu-latest', 3) ? job(candidate.name, 'failure') : candidate));
  assert.equal(assessShards('ubuntu-latest', red, 'push').kind, 'red');
  assert.deepEqual(assessShards('macos-latest', red, 'push'), { kind: 'green' }, 'a red Linux shard does not fail macOS');
  const missing = allShards.filter((candidate) => candidate.name !== shardJobName('windows-latest', 4));
  const verdict = assessShards('windows-latest', missing, 'push');
  assert.ok(verdict.kind === 'red' && verdict.problems[0] === 'test shard (windows-latest, 4/4): missing from the run');
  assert.equal(assessShards('ubuntu-latest', [...allShards, job(shardJobName('ubuntu-latest', 1))], 'push').kind, 'red');
  const noChecks = allShards.filter((candidate) => candidate.name !== staticJobName('ubuntu-latest'));
  const checksVerdict = assessShards('ubuntu-latest', noChecks, 'push');
  assert.ok(checksVerdict.kind === 'red' && checksVerdict.problems[0] === 'test static (ubuntu-latest): missing from the run');
  assert.deepEqual(staticJobsFor('macos-latest'), [], 'the static checks run on Linux only');
  assert.deepEqual(assessShards('macos-latest', allShards, 'push'), { kind: 'green' }, 'macOS needs neither a static job nor a Studio job');
  const noStudio = allShards.filter((candidate) => candidate.name !== studioJobName('ubuntu-latest'));
  const studioVerdict = assessShards('ubuntu-latest', noStudio, 'push');
  assert.ok(studioVerdict.kind === 'red' && studioVerdict.problems[0] === 'test studio (ubuntu-latest): missing from the run');
  const redChecks = allShards.map((candidate) => (candidate.name === staticJobName('ubuntu-latest') ? job(candidate.name, 'failure') : candidate));
  assert.equal(assessShards('ubuntu-latest', redChecks, 'push').kind, 'red');
});

test('a pull request has nothing to aggregate on macOS, and a macOS shard that ran and failed is still red', () => {
  assert.deepEqual(assessShards('macos-latest', [], 'pull_request'), { kind: 'green' }, 'no macOS jobs on a pull request');
  assert.deepEqual(assessShards('macos-latest', [job(shardJobName('macos-latest', 1), 'skipped')], 'pull_request'), { kind: 'green' }, 'a skipped shard is not a failure');
  const failed = assessShards('macos-latest', [job(shardJobName('macos-latest', 2), 'failure')], 'pull_request');
  assert.ok(failed.kind === 'red' && failed.problems[0] === 'test shard (macos-latest, 2/4): failure (this event runs Linux and Windows shards)');
  assert.deepEqual(assessShards('macos-latest', allShards, 'push'), { kind: 'green' }, 'a push still runs every macOS shard');
});

test('releaseStatus requires every shard too, and still accepts a run from before sharding', () => {
  const aggregates = REQUIRED_CHECK_JOBS.map((name) => job(name));
  assert.deepEqual(checkJobProblems(aggregates), [], 'an unsharded run is judged by its aggregates');
  assert.deepEqual(checkJobProblems([...aggregates, ...allShards]), []);
  const red = [...aggregates, ...allShards.map((candidate) => (candidate.name === shardJobName('macos-latest', 1) ? job(candidate.name, 'cancelled') : candidate))];
  assert.deepEqual(checkJobProblems(red), ['test shard (macos-latest, 1/4): cancelled']);
  const partial = [...aggregates, ...allShards.filter((candidate) => candidate.name !== shardJobName('ubuntu-latest', 2))];
  assert.deepEqual(checkJobProblems(partial), ['test shard (ubuntu-latest, 2/4): missing from the run']);
  const withoutChecks = [...aggregates, ...allShards.filter((candidate) => candidate.name !== staticJobName('ubuntu-latest'))];
  assert.deepEqual(checkJobProblems(withoutChecks), ['test static (ubuntu-latest): missing from the run']);
  const stray = [...aggregates, ...allShards, job('test shard (ubuntu-latest, 5/4)')];
  assert.deepEqual(checkJobProblems(stray), ['test shard (ubuntu-latest, 5/4): not one of the 4 shards']);
});

test('arguments name a known platform, an event, a run and an attempt', () => {
  assert.ok(parseShardArguments(['--os=ubuntu-latest', '--event=push', '--run-id=123', '--attempt=1']).ok);
  for (const bad of [
    ['--os=freebsd', '--event=push', '--run-id=1', '--attempt=1'],
    ['--os=ubuntu-latest', '--event=schedule', '--run-id=1', '--attempt=1'],
    ['--os=ubuntu-latest', '--run-id=1', '--attempt=1'],
    ['--event=push', '--run-id=1', '--attempt=1'],
    ['--os=ubuntu-latest', '--event=push', '--run-id=x', '--attempt=1'],
    ['--os=ubuntu-latest', '--event=push', '--run-id=1'],
  ]) {
    assert.ok(!parseShardArguments(bad).ok, bad.join(' '));
  }
});
