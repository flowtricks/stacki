// Goal: the flake report counts each failed suite once per failed shard job, and calls a failure a
// flake only when the same commit's shard on the same platform also passed (the code was the same,
// the verdict was not). A miscount would send stage 2 of the plan after the wrong suites.
// Methodology: the parsing and the tally are pure. Log excerpts in the gate's own format (with the
// timestamps GitHub prefixes) give the suites; near misses (an `ok` line, a FAIL without the gate's
// counter, a repeated failure) must not count. The tally gets hand-built shard results: a flake, a
// real failure on a commit that never passed, and the same suite failing on two platforms.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failedSuitesIn, formatTally, shardOfJob, tallySuites, type ShardResult } from '../../../scripts/release/flakeReport.mts';

test('a log yields each failed suite once, in order, and nothing else', () => {
  const log = [
    '2026-11-30T10:00:01.0Z [12/400] ok   renderer/style/styleWrites (3.1s)',
    '2026-11-30T10:00:02.0Z [13/400] FAIL renderer/style/popoverChipPress (43.2s)',
    '2026-11-30T10:00:03.0Z FAIL something that is not the gate',
    '2026-11-30T10:00:04.0Z [14/400] FAIL renderer/welcome/welcome (9.0s)',
    '2026-11-30T10:00:05.0Z [15/400] FAIL renderer/style/popoverChipPress (1.0s)',
  ].join('\n');
  assert.deepEqual(failedSuitesIn(log), ['renderer/style/popoverChipPress', 'renderer/welcome/welcome']);
  assert.deepEqual(failedSuitesIn(''), []);
});

test('only shard jobs are read, with their platform and shard', () => {
  assert.deepEqual(shardOfJob('test shard (windows-latest, 3/4)'), { platform: 'windows-latest', shard: '3/4' });
  assert.equal(shardOfJob('test static (ubuntu-latest)'), undefined);
  assert.equal(shardOfJob('test (macos-latest)'), undefined);
});

test('a failure is a flake only when the same commit, platform and shard also passed', () => {
  const base = { run: 1, attempt: 1, shard: '1/4', day: '2026-11-20' } as const;
  const results: readonly ShardResult[] = [
    { ...base, commit: 'a', platform: 'windows-latest', passed: false, failedSuites: ['suite/flaky'] },
    { ...base, attempt: 2, commit: 'a', platform: 'windows-latest', passed: true, failedSuites: [] },
    { ...base, day: '2026-11-29', commit: 'b', platform: 'macos-latest', passed: false, failedSuites: ['suite/flaky', 'suite/broken'] },
    { ...base, commit: 'b', platform: 'ubuntu-latest', passed: true, failedSuites: [] },
  ];
  const rows = tallySuites(results);
  assert.deepEqual(rows, [
    { suite: 'suite/flaky', failures: 2, flakes: 1, platforms: ['macos-latest', 'windows-latest'], lastDay: '2026-11-29' },
    { suite: 'suite/broken', failures: 1, flakes: 0, platforms: ['macos-latest'], lastDay: '2026-11-29' },
  ]);
  assert.match(formatTally(rows, 2), /\| 2 \| 1 \| 2026-11-29 \| macos-latest, windows-latest \| suite\/flaky \|/);
  assert.deepEqual(tallySuites([]), []);
});
