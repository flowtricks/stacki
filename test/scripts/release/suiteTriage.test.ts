// Goal: a Full suite night that lost only runners to GitHub is rerun, never reported as a failure,
// while a night with a real test failure is reported at once with every failed suite and its first
// error line, and the jobs lost to infrastructure are labelled as such (issue #168: ten red nights,
// most of them macOS runners that were never acquired, each reported only as "Failed again: <url>").
// Methodology: classifySuiteFailure and decideTriage are pure and get job lists in the shapes the
// real runs had (runs 50269897312, 50026811816, 49821288793): all green, infrastructure only, mixed,
// tests only, an aggregate alone, and a test flake that must not count as infrastructure. The
// stages run against a scripted gh (no network): the reads it answers, the writes it records. The
// issue writer's allowlist and the argument parser get good and bad shapes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordingReporter } from '../../../scripts/release/actionsReport.mts';
import type { CommandRequest } from '../../../scripts/release/releaseCommands.mts';
import { ok, type Result } from '../../../scripts/release/releaseResult.mts';
import type { WriteRequest } from '../../../scripts/release/releaseWrite.mts';
import type { FailedJob } from '../../../scripts/release/rerunPolicy.mts';
import {
  classifySuiteFailure,
  decideStage,
  decideTriage,
  INFRASTRUCTURE_FLAKE_IDS,
  ISSUE_TITLE,
  issueWriteViolation,
  parseOpenIssue,
  parseTriageArguments,
  renderIssueReport,
  reportStage,
  SUITE_GATE_JOBS,
  SUITE_TRIAGE_LIMITS,
  type IssueWriteRequest,
  type TriageDependencies,
} from '../../../scripts/release/suiteTriage.mts';

const NOT_ACQUIRED = 'The job was not acquired by Runner of type hosted even after multiple attempts\n';
const SUITE_FAILURE = '[201/482] FAIL renderer/preview/componentCanvasHugChromium (6.9s)\nnot ok 1 - the canvas hugs\n  ---\n  error: the frame is 0 px wide\n';

const job = (id: number, name: string, text: string): FailedJob => ({ id, name, text });
const lostMac = job(1, 'test shard (macos-latest, 1/4)', NOT_ACQUIRED);
const lostStudio = job(2, 'test studio (macos-latest)', NOT_ACQUIRED);
const realWindows = job(3, 'test shard (windows-latest, 2/4)', SUITE_FAILURE);
const aggregateMac = job(4, 'test (macos-latest)', 'test shard (macos-latest, 1/4): cancelled\n');
const aggregateWindows = job(5, 'test (windows-latest)', 'test shard (windows-latest, 2/4): failure\n');

test('the gate jobs are every static, Studio and shard job of every platform, and no aggregate', () => {
  assert.equal(SUITE_GATE_JOBS.length, 1 + 3 + 3 * 4);
  assert.ok(SUITE_GATE_JOBS.includes('test static (ubuntu-latest)'));
  assert.ok(SUITE_GATE_JOBS.includes('test shard (windows-latest, 4/4)'));
  assert.ok(!SUITE_GATE_JOBS.some((name) => name.startsWith('test (')), 'an aggregate only repeats its shards');
  assert.deepEqual([...INFRASTRUCTURE_FLAKE_IDS].sort(), ['apt-archive-fetch', 'npm-registry-network', 'runner-lost', 'runner-not-acquired', 'service-unavailable']);
});

test('known good: no failed job is green, and green neither reruns nor reports', () => {
  assert.deepEqual(classifySuiteFailure([]), { kind: 'green' });
  assert.deepEqual(decideTriage(1, { kind: 'green' }), { kind: 'none' });
});

test('infrastructure only: lost runners (the aggregates they turned red ignored) rerun on the first attempt and are reported after', () => {
  const verdict = classifySuiteFailure([lostMac, lostStudio, aggregateMac]);
  assert.deepEqual(verdict, {
    kind: 'infrastructure',
    lost: [
      { job: 'test shard (macos-latest, 1/4)', flake: 'runner-not-acquired' },
      { job: 'test studio (macos-latest)', flake: 'runner-not-acquired' },
    ],
  });
  assert.equal(decideTriage(1, verdict).kind, 'rerun');
  assert.equal(SUITE_TRIAGE_LIMITS.attemptsMax, 2, 'one rerun, as release.yml gets (rerunPolicy.mts)');
  assert.deepEqual(decideTriage(SUITE_TRIAGE_LIMITS.attemptsMax, verdict), { kind: 'report', verdict }, 'a shortage that outlasts the rerun is reported');
  const lostMidJob = classifySuiteFailure([job(6, 'test shard (ubuntu-latest, 3/4)', 'The runner has received a shutdown signal.\n')]);
  assert.equal(lostMidJob.kind, 'infrastructure');
});

test('mixed: a real failure is reported at once, with the lost jobs listed beside it', () => {
  const verdict = classifySuiteFailure([lostMac, realWindows, aggregateMac, aggregateWindows]);
  assert.deepEqual(verdict, { kind: 'tests', failed: ['test shard (windows-latest, 2/4)'], lost: [{ job: 'test shard (macos-latest, 1/4)', flake: 'runner-not-acquired' }] });
  assert.equal(decideTriage(1, verdict).kind, 'report', 'a rerun would only delay a real failure');
});

test('tests only: a failed suite, a test flake and an unexplained cancel are all test failures, never infrastructure', () => {
  assert.deepEqual(classifySuiteFailure([realWindows, aggregateWindows]), { kind: 'tests', failed: ['test shard (windows-latest, 2/4)'], lost: [] });
  // wall-clock-bound reruns a release (knownFlakes.mts), but a nightly exists to show it.
  const timing = job(7, 'test shard (macos-latest, 3/4)', 'the edit blocked the event loop 278 ms\n');
  assert.equal(classifySuiteFailure([timing]).kind, 'tests');
  const cancelled = job(8, 'test shard (macos-latest, 2/4)', '\n');
  assert.equal(classifySuiteFailure([cancelled]).kind, 'tests', 'a cancel with no infrastructure reason is not explained');
  assert.deepEqual(classifySuiteFailure([aggregateWindows]), { kind: 'tests', failed: ['test (windows-latest)'], lost: [] }, 'an aggregate alone is unexplained, so reported');
});

test('decideTriage asserts its attempt', () => {
  assert.throws(() => decideTriage(0, { kind: 'green' }), /attempts start at one/);
  assert.throws(() => decideTriage(1.5, { kind: 'green' }), /the attempt is an integer/);
});

test('the issue comment says which kind of red it is and carries the digest', () => {
  const tests = renderIssueReport({
    verdict: { kind: 'tests', failed: ['test shard (windows-latest, 2/4)'], lost: [{ job: 'test shard (macos-latest, 1/4)', flake: 'runner-not-acquired' }] },
    digest: ['1 failed job(s), 1 failed suite run(s), 1 distinct suite(s). Fix them all in one commit:', '- test shard (windows-latest, 2/4): renderer/x — boom'],
    runId: 42,
    attempt: 1,
  });
  assert.equal(tests.opensIssue, 'open-or-comment');
  assert.match(tests.body, /^### Test failures \(https:\/\/github\.com\/flowtricks\/stacki\/actions\/runs\/42\/attempts\/1\)/);
  assert.ok(tests.body.includes('- test shard (windows-latest, 2/4): renderer/x — boom'));
  assert.ok(tests.body.includes('Also lost to infrastructure (these jobs ran no test):\n\n- test shard (macos-latest, 1/4): runner-not-acquired'));
  assert.ok(tests.body.includes('runDigest.mts --run=42 --attempt=1'));
  const infrastructure = renderIssueReport({ verdict: { kind: 'infrastructure', lost: [{ job: 'test studio (macos-latest)', flake: 'runner-not-acquired' }] }, digest: [], runId: 42, attempt: 2 });
  assert.equal(infrastructure.opensIssue, 'comment-only', 'nothing in the code to fix, so no new issue');
  assert.match(infrastructure.body, /^### Infrastructure only: no test failed/);
  assert.doesNotMatch(infrastructure.body, /Test failures/);
  const huge = renderIssueReport({ verdict: { kind: 'tests', failed: ['x'], lost: [] }, digest: ['y'.repeat(SUITE_TRIAGE_LIMITS.issueBodyCharsMax * 2)], runId: 1, attempt: 1 });
  assert.ok(huge.body.length < 65_536, "GitHub's comment limit");
});

test('the open issue is found by its exact title only', () => {
  const answer = (items: readonly unknown[]): string => JSON.stringify({ total_count: items.length, items });
  assert.deepEqual(parseOpenIssue(answer([])), { ok: true, value: undefined });
  assert.deepEqual(parseOpenIssue(answer([{ number: 9, title: `${ISSUE_TITLE} again` }, { number: 168, title: ISSUE_TITLE }, { number: 170, title: ISSUE_TITLE }])), { ok: true, value: 168 });
  for (const bad of ['not json', '{}', answer([{ number: 'x', title: ISSUE_TITLE }]), answer([{ number: 1 }])]) {
    assert.equal(parseOpenIssue(bad).ok, false, bad);
  }
});

test('the issue writer allows exactly a comment on a numbered issue and the one issue title', () => {
  assert.equal(issueWriteViolation(['issue', 'comment', '168', '--repo', 'flowtricks/stacki', '--body', 'x']), undefined);
  assert.equal(issueWriteViolation(['issue', 'create', '--repo', 'flowtricks/stacki', '--title', ISSUE_TITLE, '--body', 'x']), undefined);
  const refused = [
    ['issue', 'close', '168'],
    ['issue', 'comment', '168', '--repo', 'someone/else', '--body', 'x'],
    ['issue', 'comment', 'abc', '--repo', 'flowtricks/stacki', '--body', 'x'],
    ['issue', 'comment', '168', '--repo', 'flowtricks/stacki', '--body', 'x', '--edit-last'],
    ['issue', 'create', '--repo', 'flowtricks/stacki', '--title', 'Another', '--body', 'x'],
    ['run', 'rerun', '1', '--failed'],
  ];
  for (const argumentsList of refused) {
    assert.notEqual(issueWriteViolation(argumentsList), undefined, argumentsList.join(' '));
  }
});

test('arguments: a stage, a run id and a positive attempt', () => {
  assert.deepEqual(parseTriageArguments(['--stage=decide', '--run-id=50269897312', '--attempt=1']), { ok: true, value: { stage: 'decide', runId: 50269897312, attempt: 1 } });
  for (const bad of [[], ['--stage=fix', '--run-id=1', '--attempt=1'], ['--stage=report', '--run-id=x', '--attempt=1'], ['--stage=report', '--run-id=1', '--attempt=0'], ['--stage=report', '--run-id=1']]) {
    assert.equal(parseTriageArguments(bad).ok, false, bad.join(' '));
  }
});

// A scripted gh: each attempt's jobs, failed log and annotations, the run view the rerun wait
// reads, and the issue search. Writes are recorded, never run.
interface Script {
  readonly attempts: ReadonlyMap<number, readonly { readonly id: number; readonly name: string; readonly conclusion: string; readonly annotation: string; readonly log: string }[]>;
  readonly runAfterRerun: { readonly attempt: number; readonly status: string; readonly conclusion: string };
  readonly openIssue: number | undefined;
}

function scripted(script: Script): { readonly dependencies: TriageDependencies; readonly writes: string[][]; readonly report: ReturnType<typeof recordingReporter>['report'] } {
  const writes: string[][] = [];
  const recording = recordingReporter();
  const jobsOf = (request: CommandRequest): (Script['attempts'] extends ReadonlyMap<number, infer V> ? V : never) => {
    const index = request.argumentsList.indexOf('--attempt');
    return script.attempts.get(Number(request.argumentsList[index + 1])) ?? [];
  };
  const runner = (request: CommandRequest): Result<string> => {
    const [first, second] = request.argumentsList;
    if (first === 'run' && second === 'view' && request.argumentsList.includes('--log-failed')) {
      return ok(
        jobsOf(request)
          .map((entry) => `${entry.name}\tstep\t2026-12-18T03:20:00.0000000Z ${entry.log}`)
          .join('\n'),
      );
    }
    if (first === 'run' && second === 'view' && request.argumentsList.includes('jobs')) {
      return ok(JSON.stringify({ jobs: jobsOf(request).map((entry) => ({ databaseId: entry.id, name: entry.name, conclusion: entry.conclusion })) }));
    }
    if (first === 'run' && second === 'view') {
      const run = script.runAfterRerun;
      return ok(
        JSON.stringify({ databaseId: 7, workflowName: 'Full suite', event: 'schedule', headBranch: 'main', headSha: 'a'.repeat(40), status: run.status, conclusion: run.conclusion, attempt: run.attempt, createdAt: '2026-12-18T03:17:00Z', url: 'https://example.invalid/run/7' }),
      );
    }
    if (first === 'api' && (second ?? '').startsWith('repos/flowtricks/stacki/check-runs/')) {
      const id = Number(/check-runs\/(\d+)\//.exec(second ?? '')?.[1]);
      const all = [...script.attempts.values()].flat();
      const annotation = all.find((entry) => entry.id === id)?.annotation ?? '';
      return ok(JSON.stringify(annotation.length > 0 ? [{ message: annotation }] : []));
    }
    if (first === 'api' && (second ?? '').startsWith('search/issues')) {
      return ok(JSON.stringify({ total_count: 1, items: script.openIssue === undefined ? [] : [{ number: script.openIssue, title: ISSUE_TITLE }] }));
    }
    throw new Error(`unscripted gh call: ${request.argumentsList.join(' ')}`);
  };
  const writer = (request: WriteRequest): Result<string> => {
    writes.push([...request.argumentsList]);
    return ok('');
  };
  const issueWriter = (request: IssueWriteRequest): Result<string> => {
    assert.equal(issueWriteViolation(request.argumentsList), undefined);
    writes.push([...request.argumentsList]);
    return ok('https://github.com/flowtricks/stacki/issues/200\n');
  };
  return { dependencies: { runner, writer, issueWriter, reporter: recording.reporter, sleeper: () => Promise.resolve() }, writes, report: recording.report };
}

const notAcquired = { id: 11, name: 'test shard (macos-latest, 2/4)', conclusion: 'cancelled', annotation: NOT_ACQUIRED.trim(), log: '' };
const windowsFailed = { id: 12, name: 'test shard (windows-latest, 2/4)', conclusion: 'failure', annotation: '', log: '[201/482] FAIL renderer/preview/componentCanvasHugChromium (6.9s)' };
const macAggregate = { id: 13, name: 'test (macos-latest)', conclusion: 'failure', annotation: '', log: 'test shard (macos-latest, 2/4): cancelled' };

test('decide stage: a lost runner is rerun once, and a green rerun reports nothing', async () => {
  const { dependencies, writes } = scripted({ attempts: new Map([[1, [notAcquired, macAggregate]]]), runAfterRerun: { attempt: 2, status: 'completed', conclusion: 'success' }, openIssue: 168 });
  assert.deepEqual(await decideStage(7, 1, dependencies), { ok: true, value: { decision: 'none', attempt: 2 } });
  assert.deepEqual(writes, [['run', 'rerun', '7', '--failed', '--repo', 'flowtricks/stacki']]);
});

test('decide stage: a rerun lost to infrastructure again is handed to the report, as attempt 2', async () => {
  const { dependencies, writes } = scripted({
    attempts: new Map([
      [1, [notAcquired, macAggregate]],
      [2, [notAcquired, macAggregate]],
    ]),
    runAfterRerun: { attempt: 2, status: 'completed', conclusion: 'failure' },
    openIssue: undefined,
  });
  assert.deepEqual(await decideStage(7, 1, dependencies), { ok: true, value: { decision: 'report', attempt: 2 } });
  assert.equal(writes.length, 1, 'never a second rerun');
});

test('decide stage: a real failure goes straight to the report, without a rerun', async () => {
  const { dependencies, writes } = scripted({ attempts: new Map([[1, [notAcquired, windowsFailed, macAggregate]]]), runAfterRerun: { attempt: 1, status: 'completed', conclusion: 'failure' }, openIssue: 168 });
  assert.deepEqual(await decideStage(7, 1, dependencies), { ok: true, value: { decision: 'report', attempt: 1 } });
  assert.deepEqual(writes, []);
});

test('report stage: a test failure comments on the open issue with its digest, or opens it; infrastructure only never opens it', () => {
  const mixed = scripted({ attempts: new Map([[1, [notAcquired, windowsFailed, macAggregate]]]), runAfterRerun: { attempt: 1, status: 'completed', conclusion: 'failure' }, openIssue: 168 });
  assert.deepEqual(reportStage(7, 1, mixed.dependencies), { ok: true, value: 'commented on #168' });
  const [comment] = mixed.writes;
  assert.deepEqual(comment?.slice(0, 5), ['issue', 'comment', '168', '--repo', 'flowtricks/stacki']);
  const body = comment?.[6] ?? '';
  assert.match(body, /^### Test failures/);
  assert.ok(body.includes('- test shard (windows-latest, 2/4): renderer/preview/componentCanvasHugChromium'));
  assert.ok(body.includes('- test shard (macos-latest, 2/4): runner-not-acquired'));
  assert.ok(!body.includes('- test (macos-latest):'), 'aggregates stay out of the digest');

  const fresh = scripted({ attempts: new Map([[1, [windowsFailed]]]), runAfterRerun: { attempt: 1, status: 'completed', conclusion: 'failure' }, openIssue: undefined });
  assert.deepEqual(reportStage(7, 1, fresh.dependencies), { ok: true, value: 'opened https://github.com/flowtricks/stacki/issues/200' });
  assert.deepEqual(fresh.writes[0]?.slice(0, 6), ['issue', 'create', '--repo', 'flowtricks/stacki', '--title', ISSUE_TITLE]);

  const lostOnly = scripted({ attempts: new Map([[2, [notAcquired, macAggregate]]]), runAfterRerun: { attempt: 2, status: 'completed', conclusion: 'failure' }, openIssue: undefined });
  assert.deepEqual(reportStage(7, 2, lostOnly.dependencies), { ok: true, value: 'infrastructure only and no issue is open; nothing opened' });
  assert.deepEqual(lostOnly.writes, []);
  assert.match(lostOnly.report.summaries.join('\n'), /Infrastructure only: no test failed/);
});
