// Goal: each `test (<os>)` aggregate in suite.yml (the full suite, nightly and on demand) is green
// only when all four of its platform's shards are present once and green, so a red, missing or
// duplicated shard can never read as a green platform; and the release gate (check.yml) is judged
// by its own jobs, never by shards.
// Methodology: assessShards and checkJobProblems get built job lists: all green, then each single
// defect.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessShards, parseShardArguments } from '../../../scripts/release/checkShards.mts';
import { CHECK_OPERATING_SYSTEMS, CHECK_SHARD_COUNT, checkJobProblems, REQUIRED_CHECK_JOBS, shardJobName, staticJobName, staticJobsFor, studioJobName, type CheckJob } from '../../../scripts/release/releaseStatus.mts';

const job = (name: string, conclusion = 'success'): CheckJob => ({ name, status: 'completed', conclusion });
const shardsFor = (os: string): readonly CheckJob[] => [...staticJobsFor(os).map((name) => job(name)), job(studioJobName(os)), ...Array.from({ length: CHECK_SHARD_COUNT }, (_, index) => job(shardJobName(os, index + 1)))];
const allShards = CHECK_OPERATING_SYSTEMS.flatMap(shardsFor);

test('a platform is green only with every shard present once and green', () => {
  assert.equal(shardJobName('ubuntu-latest', 2), 'test shard (ubuntu-latest, 2/4)');
  assert.deepEqual(assessShards('ubuntu-latest', allShards), { kind: 'green' });
  const red = allShards.map((candidate) => (candidate.name === shardJobName('ubuntu-latest', 3) ? job(candidate.name, 'failure') : candidate));
  assert.equal(assessShards('ubuntu-latest', red).kind, 'red');
  assert.deepEqual(assessShards('macos-latest', red), { kind: 'green' }, 'a red Linux shard does not fail macOS');
  const missing = allShards.filter((candidate) => candidate.name !== shardJobName('windows-latest', 4));
  const verdict = assessShards('windows-latest', missing);
  assert.ok(verdict.kind === 'red' && verdict.problems[0] === 'test shard (windows-latest, 4/4): missing from the run');
  assert.equal(assessShards('ubuntu-latest', [...allShards, job(shardJobName('ubuntu-latest', 1))]).kind, 'red');
  const noChecks = allShards.filter((candidate) => candidate.name !== staticJobName('ubuntu-latest'));
  const checksVerdict = assessShards('ubuntu-latest', noChecks);
  assert.ok(checksVerdict.kind === 'red' && checksVerdict.problems[0] === 'test static (ubuntu-latest): missing from the run');
  assert.deepEqual(staticJobsFor('macos-latest'), [], 'the static checks run on Linux only');
  assert.deepEqual(assessShards('macos-latest', allShards), { kind: 'green' }, 'macOS needs no static job');
  const noStudio = allShards.filter((candidate) => candidate.name !== studioJobName('ubuntu-latest'));
  const studioVerdict = assessShards('ubuntu-latest', noStudio);
  assert.ok(studioVerdict.kind === 'red' && studioVerdict.problems[0] === 'test studio (ubuntu-latest): missing from the run');
  const redChecks = allShards.map((candidate) => (candidate.name === staticJobName('ubuntu-latest') ? job(candidate.name, 'failure') : candidate));
  assert.equal(assessShards('ubuntu-latest', redChecks).kind, 'red');
});

test('the release gate does not read the full suite: shards neither make nor break a Check run', () => {
  const gate = REQUIRED_CHECK_JOBS.map((name) => job(name));
  assert.deepEqual(checkJobProblems(gate), []);
  const shards = allShards.filter((candidate) => candidate.name.startsWith('test shard ('));
  assert.equal(shards.length, CHECK_OPERATING_SYSTEMS.length * CHECK_SHARD_COUNT);
  assert.deepEqual(checkJobProblems([...gate, ...shards.map((candidate) => job(candidate.name, 'failure'))]), [], 'suite.yml shards are not in check.yml');
  assert.equal(checkJobProblems(allShards).length, 2, 'a full-suite run is not the release gate');
});

test('arguments name a known platform, a run and an attempt', () => {
  assert.ok(parseShardArguments(['--os=ubuntu-latest', '--run-id=123', '--attempt=1']).ok);
  for (const bad of [['--os=freebsd', '--run-id=1', '--attempt=1'], ['--os=ubuntu-latest', '--run-id=x', '--attempt=1'], ['--os=ubuntu-latest', '--run-id=1']]) {
    assert.ok(!parseShardArguments(bad).ok, bad.join(' '));
  }
});
