// Goal: one red run becomes one short list with every failed job, every failed suite in it and the
// first error line of each, so a fix commit can answer the whole run (1.4.24's round 1 had 19
// failed suites in 8 jobs, and each later round fixed what was read first).
// Methodology: digestJob gets log excerpts in the shapes the 1.4.24 runs printed (a node:test
// failure with a block-scalar error, an Electron probe summary, an EBUSY thrown outside a test, an
// install that failed before any suite, a runner that was never acquired), the format is checked
// for counts and bounds, and the argument parser gets good and bad flags.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DIGEST_LIMITS, digestJob, digestJobs, formatDigest, parseDigestArguments } from '../../../scripts/release/runDigest.mts';

const SHARD = 'test shard (windows-latest, 4/4)';

const NODE_TEST = [
  '[19/482] FAIL electron/content/sources/sheetSourceBuild (2.2s)',
  "(node:7732) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///D:/a/stacki/stacki/test/x.test.ts is not specified",
  'not ok 1 - the sheet source builds on Astro 7',
  '  ---',
  '  error: |-',
  '',
  "    Error [ERR_UNSUPPORTED_ESM_URL_SCHEME]: Only URLs with a scheme in: file, data, and node are supported",
  "  code: 'ERR_ASSERTION'",
  '[20/482] ok   electron/content/sources/sheetSourceService (3.0s)',
].join('\n');

const PROBE = ['[201/482] FAIL renderer/code/codeWindowRevealChromium (6.9s)', 'code-window-reveal-chromium: 1 failure(s)', '  - opened: the band fades (["still"])', ''].join('\n');

const THROWN = [
  '[337/484] FAIL renderer/cms/cmsTableRichCellsChromium (240.7s)',
  "Error: EBUSY: resource busy or locked, unlink 'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\x\\Network\\Trust Tokens'",
].join('\n');

test('a node:test failure: the suite, the first failed test and its message from a block scalar', () => {
  const digest = digestJob({ id: 1, name: SHARD, text: NODE_TEST });
  assert.deepEqual(digest.suites, [
    {
      suite: 'electron/content/sources/sheetSourceBuild',
      test: 'the sheet source builds on Astro 7',
      error: 'Error [ERR_UNSUPPORTED_ESM_URL_SCHEME]: Only URLs with a scheme in: file, data, and node are supported',
    },
  ]);
  assert.equal(digest.error, undefined);
});

test('an Electron probe summary and an error thrown outside a test are read too', () => {
  const digest = digestJob({ id: 1, name: SHARD, text: `${PROBE}\n${THROWN}\n` });
  assert.deepEqual(
    digest.suites.map((suite) => suite.suite),
    ['renderer/code/codeWindowRevealChromium', 'renderer/cms/cmsTableRichCellsChromium'],
  );
  assert.equal(digest.suites[0]?.error, 'code-window-reveal-chromium: 1 failure(s) opened: the band fades (["still"])');
  assert.match(digest.suites[1]?.error ?? '', /^Error: EBUSY: resource busy or locked/);
});

test('a job that failed before any suite gives its first real error line, not the generic exit line', () => {
  const install = digestJob({ id: 2, name: 'test shard (ubuntu-latest, 4/4)', text: 'npm error code 1\nnpm error path /x/onnxruntime-node\n##[error]Process completed with exit code 1.\n' });
  assert.deepEqual(install, { job: 'test shard (ubuntu-latest, 4/4)', suites: [], error: 'npm error code 1' });
  const noRunner = digestJob({ id: 3, name: 'build-mac', text: '\nThe job was not acquired by Runner of type hosted even after multiple attempts\n' });
  assert.equal(noRunner.error, 'The job was not acquired by Runner of type hosted even after multiple attempts');
  assert.equal(digestJob({ id: 4, name: 'x', text: '\n' }).error, undefined);
});

test('a Studio check that ran out of time is named with its command, never a passing test titled with "error"', () => {
  const text = [
    '[gate] studio verify FAILED in 704.3s',
    '# Subtest: a server error maps to its own cause, and anything else is an edit failure with a bounded detail',
    'ok 56 - a server error maps to its own cause, and anything else is an edit failure with a bounded detail',
    '# main.main.ConvertToTSX.func3({{}, 0x7ff8, 0x16/Users/runner/node: spawnSync /Users/runner/node ETIMEDOUTstudio verify: failed running --test --test-force-exit test/publish.test.ts test/roleCodeFastPath.test.ts',
    '##[error]Process completed with exit code 1.',
  ].join('\n');
  const timedOut = digestJob({ id: 5, name: 'test studio (macos-latest)', text });
  assert.equal(timedOut.error, 'timed out: studio verify: failed running --test --test-force-exit test/publish.test.ts test/roleCodeFastPath.test.ts');
  const failed = digestJob({ id: 6, name: 'test studio (macos-latest)', text: 'studio verify: failed running --noEmit\n' });
  assert.equal(failed.error, 'studio verify: failed running --noEmit');
  const passingOnly = digestJob({ id: 7, name: 'x', text: 'ok 3 - an error is shown as a toast\n# Subtest: an error is shown as a toast\nError: the real one\n' });
  assert.equal(passingOnly.error, 'Error: the real one');
});

test('a static check that failed outside any suite is named with its first problem (run 50607976638)', () => {
  const expired = 'test/renderer/preview/desktopDeviceChromium.test.js (fixed-pause): expired on 2026-12-19; fix the sites';
  const timing = [
    '[gate] test-timing FAILED in 0.8s',
    'test-timing: test/renderer/style/selectorWell.test.js (fixed-pause): 2 site(s) now, the allowlist says 24; lower it',
    'test-timing: 6 problem(s) (scripts/gate/testTimingAllowlist.json):',
    `  ${expired}`,
    '',
    '[gate] prettier done in 206.6s',
  ];
  const text = (lines: readonly string[]): string => [...lines, 'Static gate failed: test-timing', '##[error]Process completed with exit code 1.'].join('\n');
  const digest = digestJob({ id: 8, name: 'test static (ubuntu-latest)', text: text(timing) });
  assert.deepEqual(digest, { job: 'test static (ubuntu-latest)', suites: [], error: `test-timing: ${expired}` });
  const eslint = ['[gate] eslint FAILED in 493.7s', '/x/a.ts', '  1:1  error  No null  stacki/no-null'];
  assert.equal(digestJob({ id: 9, name: 'x', text: text(eslint) }).error, 'eslint: 1:1  error  No null  stacki/no-null');
  assert.match(digestJob({ id: 10, name: 'x', text: text([...timing, ...eslint]) }).error ?? '', /^test-timing: .* \(and 1 more failed check\(s\)\)$/);
  assert.equal(digestJob({ id: 11, name: 'x', text: text(['[gate] policy FAILED in 1.0s', '']) }).error, 'policy failed');
});

test('the format counts jobs, suite runs and distinct suites, one line each, and stays bounded', () => {
  const lines = formatDigest(
    digestJobs([
      { id: 1, name: SHARD, text: `${NODE_TEST}\n${PROBE}` },
      { id: 2, name: 'test shard (macos-latest, 4/4)', text: PROBE },
      { id: 3, name: 'policy', text: 'npm error code ETIMEDOUT\n' },
    ]),
  );
  assert.equal(lines[0], '3 failed job(s), 3 failed suite run(s), 2 distinct suite(s). Fix them all in one commit:');
  assert.equal(lines.length, 5);
  assert.ok(lines.includes('- policy: npm error code ETIMEDOUT'));
  const many = Array.from({ length: DIGEST_LIMITS.linesPrintedMax + 10 }, (_, index) => `[${index + 1}/999] FAIL suite/n${index} (1s)`).join('\n');
  const bounded = formatDigest(digestJobs([{ id: 1, name: SHARD, text: many }]));
  assert.ok(bounded.length <= DIGEST_LIMITS.linesPrintedMax + 1);
  const long = digestJob({ id: 1, name: SHARD, text: `[1/1] FAIL a/b (1s)\nnot ok 1 - t\n  error: '${'x'.repeat(500)}'\n` });
  assert.equal(long.suites[0]?.error?.length, DIGEST_LIMITS.errorCharsMax);
  assert.throws(() => digestJobs(Array.from({ length: DIGEST_LIMITS.jobsMax + 1 }, (_, index) => ({ id: index, name: 'j', text: '' }))), /the job list is bounded/);
});

test('arguments: a run id and an optional positive attempt', () => {
  assert.deepEqual(parseDigestArguments(['--run=47010859329']), { ok: true, value: { runId: 47010859329, attempt: undefined } });
  assert.deepEqual(parseDigestArguments(['--run=1', '--attempt=2']), { ok: true, value: { runId: 1, attempt: 2 } });
  for (const bad of [[], ['--run=x'], ['--run=1', '--attempt=0'], ['--run=1', '--attempt=-1'], ['--run=99999999999999999999']]) {
    assert.equal(parseDigestArguments(bad).ok, false, bad.join(' '));
  }
});
