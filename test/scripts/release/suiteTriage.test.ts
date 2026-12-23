// Goal: the Full suite's issue is written only for a failure that repeats. A red first attempt is
// always rerun once; a suite or check that then passes is flaky and stays in the run summary, one
// that fails twice is reported, and one with no second result (a lost job, an unreadable log) is
// reported too, because absence of a failure is not a pass (issues #168 and #170: red nights made of
// lost macOS runners and suites that missed once on a loaded runner).
// Methodology: judgeAttempts is pure and gets pairs of attempts in the shapes the real runs had
// (51308536312, 50470417946, and 44129356563, whose rerun found one lost job's real failure),
// including every way a second result can be missing. The stages run against a scripted gh (no
// network): the reads it answers or refuses, the writes it records. The issue writer's allowlist and
// the argument parser get good and bad shapes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordingReporter } from '../../../scripts/release/actionsReport.mts';
import type { CommandRequest } from '../../../scripts/release/releaseCommands.mts';
import { fail, ok, type Result } from '../../../scripts/release/releaseResult.mts';
import type { WriteRequest } from '../../../scripts/release/releaseWrite.mts';
import type { FailedJob } from '../../../scripts/release/rerunPolicy.mts';
import {
  decideStage,
  INFRASTRUCTURE_FLAKE_IDS,
  ISSUE_TITLE,
  issueWriteViolation,
  judgeAttempts,
  parseOpenIssue,
  parseTriageArguments,
  renderFlakySummary,
  renderIssueReport,
  reportStage,
  sortFailures,
  SUITE_GATE_JOBS,
  SUITE_TRIAGE_LIMITS,
  type AttemptResult,
  type IssueWriteRequest,
  type SuiteFailureEntry,
  type SuiteVerdict,
  type TriageDependencies,
} from '../../../scripts/release/suiteTriage.mts';

const NOT_ACQUIRED = 'The job was not acquired by Runner of type hosted even after multiple attempts\n';
const WINDOWS = 'test shard (windows-latest, 2/4)';
const MAC = 'test shard (macos-latest, 1/4)';
const STATIC = 'test static (ubuntu-latest)';
const HUG = 'renderer/preview/componentCanvasHugChromium';
const MENU = 'renderer/style/sourceMenu';

// The gate's own lines (scripts/gate/runTests.ts).
const suiteFailed = (suite: string, message: string): string => `[2/9] FAIL ${suite} (6.9s)\nnot ok 1 - it works\n  ---\n  error: ${message}\n`;
const suitePassed = (suite: string): string => `[1/9] ok   ${suite} (0.4s)\n`;
const checkFailed = (check: string, output: string): string => `[gate] ${check} FAILED in 1.2s\n${output}\n`;
const checkPassed = (check: string): string => `[gate] ${check} done in 1.2s\n`;

const job = (id: number, name: string, text: string): FailedJob => ({ id, name, text });
const attempt = (number: number, unfinished: readonly FailedJob[], passed: readonly string[] = []): AttemptResult => ({ attempt: number, unfinished, passedJobs: new Set(passed) });
const lostMac = job(1, MAC, NOT_ACQUIRED);
const aggregateMac = job(4, 'test (macos-latest)', `${MAC}: cancelled\n`);
const aggregateWindows = job(5, 'test (windows-latest)', `${WINDOWS}: failure\n`);
const names = (entries: readonly SuiteFailureEntry[]): readonly string[] => entries.map((entry) => `${entry.job} > ${entry.item ?? 'job'} @${entry.attempt}`);
function failuresOf(verdict: SuiteVerdict): Extract<SuiteVerdict, { readonly kind: 'failures' }> {
  assert.equal(verdict.kind, 'failures');
  if (verdict.kind !== 'failures') {
    throw new Error('unreachable: the kind was just checked');
  }
  return verdict;
}

test('the gate jobs are every static, Studio and shard job of every platform, and no aggregate', () => {
  assert.equal(SUITE_GATE_JOBS.length, 1 + 3 + 3 * 4);
  assert.ok(SUITE_GATE_JOBS.includes('test static (ubuntu-latest)'));
  assert.ok(SUITE_GATE_JOBS.includes('test shard (windows-latest, 4/4)'));
  assert.ok(!SUITE_GATE_JOBS.some((name) => name.startsWith('test (')), 'an aggregate only repeats its shards');
  assert.deepEqual([...INFRASTRUCTURE_FLAKE_IDS].sort(), ['apt-archive-fetch', 'npm-registry-network', 'runner-lost', 'runner-not-acquired', 'service-unavailable']);
});

test('one attempt: named suites and checks, jobs that name nothing, lost jobs, and aggregates left out', () => {
  const sorted = sortFailures(
    attempt(1, [
      lostMac,
      job(2, WINDOWS, suitePassed('renderer/a') + suiteFailed(HUG, 'the frame is 0 px wide') + suiteFailed(MENU, 'never opened')),
      job(3, STATIC, checkPassed('prettier') + checkFailed('test-timing', 'x.test.js: a fixed pause') + checkFailed('eslint', 'x.ts: error no-any')),
      job(6, 'test shard (ubuntu-latest, 1/4)', '##[error]The operation was canceled.\n'),
      aggregateMac,
      aggregateWindows,
    ]),
  );
  assert.deepEqual(sorted.lost, [{ job: MAC, flake: 'runner-not-acquired' }]);
  assert.deepEqual(names(sorted.failures), [`${WINDOWS} > ${HUG} @1`, `${WINDOWS} > ${MENU} @1`, `${STATIC} > test-timing @1`, `${STATIC} > eslint @1`, 'test shard (ubuntu-latest, 1/4) > job @1']);
  assert.equal(sorted.failures[0]?.detail, `${HUG} — it works: the frame is 0 px wide`);
  assert.equal(sorted.failures[1]?.detail, `${MENU} — it works: never opened`);
  assert.equal(sorted.failures[3]?.detail, 'eslint: x.ts: error no-any');
  const probe = sortFailures(attempt(1, [job(2, WINDOWS, `[2/9] FAIL ${MENU} (5.2s)\nprobe failed: Error: the menu never finished opening\n`)]));
  assert.equal(probe.failures[0]?.detail, `${MENU} — probe failed: Error: the menu never finished opening`);
  assert.deepEqual(names(sortFailures(attempt(1, [aggregateWindows])).failures), ['test (windows-latest) > job @1'], 'an aggregate alone is unexplained');
  // A suite that failed before the runner was lost, or whose output holds a registry error, still failed.
  const lostAfter = sortFailures(attempt(1, [job(2, WINDOWS, `${suiteFailed(HUG, 'boom')}The runner has received a shutdown signal.\nnpm error code ETIMEDOUT\n`)]));
  assert.deepEqual([names(lostAfter.failures), lostAfter.lost], [[`${WINDOWS} > ${HUG} @1`], []]);
});

test('flaky: a failure whose job, or whose own ok line, passed on the other attempt is never reported', () => {
  const failedOnce = attempt(1, [job(2, WINDOWS, suitePassed(MENU) + suiteFailed(HUG, 'boom')), aggregateWindows]);
  const jobPassed = judgeAttempts(attempt(2, [], [WINDOWS]), failedOnce);
  assert.equal(jobPassed.kind, 'flaky');
  // Two different suites, one per attempt, each with its ok line on the other.
  const swapped = judgeAttempts(attempt(2, [job(9, WINDOWS, suitePassed(HUG) + suiteFailed(MENU, 'never opened'))]), failedOnce);
  assert.equal(swapped.kind, 'flaky');
  assert.deepEqual(swapped.kind === 'flaky' ? names(swapped.flaky) : [], [`${WINDOWS} > ${MENU} @2`, `${WINDOWS} > ${HUG} @1`]);
  const checks = judgeAttempts(attempt(2, [job(9, STATIC, checkPassed('eslint') + checkFailed('prettier', 'x'))]), attempt(1, [job(3, STATIC, checkPassed('prettier') + checkFailed('eslint', 'x'))]));
  assert.equal(checks.kind, 'flaky');
  assert.deepEqual(judgeAttempts(attempt(2, [], [MAC]), attempt(1, [lostMac])), { kind: 'green' }, 'a lost job that passed on the rerun leaves nothing to say');
});

test('repeated: the same suite, check or unnamed job on both attempts is real, and only on the same platform', () => {
  const both = failuresOf(judgeAttempts(attempt(2, [job(9, WINDOWS, suiteFailed(HUG, 'second'))]), attempt(1, [job(2, WINDOWS, suiteFailed(HUG, 'first') + suiteFailed(MENU, 'x'))])));
  assert.deepEqual(names(both.repeated), [`${WINDOWS} > ${HUG} @2`]);
  assert.deepEqual(names(both.unconfirmed), [`${WINDOWS} > ${MENU} @1`], 'the rerun never printed an ok line for it');
  const crash = job(2, WINDOWS, 'npm ci crashed\n');
  assert.deepEqual(names(failuresOf(judgeAttempts(attempt(2, [crash]), attempt(1, [crash]))).repeated), [`${WINDOWS} > job @2`]);
  const studio = 'test studio (macos-latest)';
  const verify = (command: string): string => checkFailed('studio verify', `studio verify: failed running ${command}`);
  const studioTwice = failuresOf(judgeAttempts(attempt(2, [job(9, studio, verify('b'))]), attempt(1, [job(2, studio, verify('a'))])));
  assert.equal(studioTwice.repeated.length, 1, 'Studio stops at its first failure, so two different ones prove no pass');
  const otherPlatform = judgeAttempts(attempt(2, [job(9, MAC, suitePassed('renderer/a') + suiteFailed(HUG, 'x'))], [WINDOWS]), attempt(1, [lostMac, job(2, WINDOWS, suiteFailed(HUG, 'x'))]));
  const reported = failuresOf(otherPlatform);
  assert.deepEqual([names(reported.repeated), names(reported.unconfirmed), names(reported.flaky)], [[], [`${MAC} > ${HUG} @2`], [`${WINDOWS} > ${HUG} @1`]]);
});

test('unconfirmed: a failure with no result to compare with is reported, never called flaky', () => {
  const failure = attempt(1, [job(2, WINDOWS, suiteFailed(HUG, 'boom'))]);
  const others: readonly (readonly [string, AttemptResult])[] = [
    ['the job was lost on the rerun', attempt(2, [job(9, WINDOWS, NOT_ACQUIRED)])],
    ['the rerun failed in its build, before any suite', attempt(2, [job(9, WINDOWS, checkFailed('build:web', 'x'))])],
    ['the rerun log could not be read', attempt(2, [job(9, WINDOWS, '\n')])],
    ['the job is missing or skipped on the rerun', attempt(2, [])],
  ];
  for (const [label, other] of others) {
    const verdict = failuresOf(judgeAttempts(other, failure));
    assert.ok(names(verdict.unconfirmed).includes(`${WINDOWS} > ${HUG} @1`), label);
    assert.deepEqual(verdict.flaky, [], label);
  }
  assert.equal(failuresOf(judgeAttempts(failure, undefined)).unconfirmed.length, 1, 'no other attempt at all');
  // An ok line beside a FAIL line of the same suite proves nothing.
  const contradictory = attempt(2, [job(9, WINDOWS, suitePassed(HUG) + suiteFailed(HUG, 'x'))]);
  assert.equal(failuresOf(judgeAttempts(contradictory, failure)).repeated.length, 1);
});

test('infrastructure: jobs lost on the last attempt, with nothing of ours failing twice', () => {
  const verdict = judgeAttempts(attempt(2, [lostMac, aggregateMac], [WINDOWS]), attempt(1, [lostMac, job(2, WINDOWS, suiteFailed(HUG, 'x')), aggregateMac]));
  assert.equal(verdict.kind, 'infrastructure');
  assert.deepEqual(verdict.kind === 'infrastructure' ? [verdict.lost.length, names(verdict.flaky)] : [], [1, [`${WINDOWS} > ${HUG} @1`]]);
});

test('the issue comment keeps repeated, unconfirmed, flaky and lost apart', () => {
  const entry = (suite: string, number: number): SuiteFailureEntry => ({ job: WINDOWS, item: suite, attempt: number, detail: `${suite} — boom` });
  const lost = [{ job: MAC, flake: 'runner-not-acquired' }];
  const report = renderIssueReport({
    verdict: { kind: 'failures', repeated: [entry('renderer/x', 2)], unconfirmed: [entry('renderer/y', 1)], flaky: [entry('renderer/z', 1)], lost },
    runId: 42,
    attempt: 2,
    notes: ['attempt 1 could not be read'],
  });
  assert.equal(report.opensIssue, 'open-or-comment');
  assert.match(report.body, /^### Test failures \(https:\/\/github\.com\/flowtricks\/stacki\/actions\/runs\/42\/attempts\/2\)/);
  const order = ['1 failure(s) on both attempts', 'renderer/x — boom', 'Not confirmed', 'renderer/y — boom (attempt 1)', 'Flaky', 'renderer/z — boom (attempt 1)', 'Also lost', `${MAC}: runner-not-acquired`, 'Note: attempt 1', '--run=42 --attempt=2'];
  const positions = order.map((text) => report.body.indexOf(text));
  assert.ok(positions.every((position) => position >= 0), report.body);
  assert.deepEqual(positions, [...positions].sort((left, right) => left - right));
  const infrastructure = renderIssueReport({ verdict: { kind: 'infrastructure', lost, flaky: [] }, runId: 42, attempt: 2, notes: [] });
  assert.equal(infrastructure.opensIssue, 'comment-only', 'nothing in the code to fix, so no new issue');
  assert.match(infrastructure.body, /^### Infrastructure only/);
  assert.doesNotMatch(infrastructure.body, /Test failures|Flaky/);
  const huge: SuiteFailureEntry = { ...entry('x', 1), detail: 'y'.repeat(SUITE_TRIAGE_LIMITS.issueBodyCharsMax * 2) };
  const bodies = [renderIssueReport({ verdict: { kind: 'failures', repeated: [huge], unconfirmed: [], flaky: [], lost: [] }, runId: 1, attempt: 2, notes: [] }).body, renderFlakySummary([huge], 1, 2)];
  for (const body of bodies) {
    assert.ok(body.length < 65_536, "GitHub's comment limit");
  }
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
// reads, and the issue search. An attempt left out cannot be read. Writes are recorded, never run.
interface ScriptedJob {
  readonly id: number;
  readonly name: string;
  readonly conclusion: string;
  readonly annotation: string;
  readonly log: string;
}
interface Script {
  readonly attempts: ReadonlyMap<number, readonly ScriptedJob[]>;
  readonly runAfterRerun: { readonly attempt: number; readonly status: string; readonly conclusion: string };
  readonly openIssue: number | undefined;
  readonly rerunRefused?: boolean;
}

function scripted(script: Script): { readonly dependencies: TriageDependencies; readonly writes: string[][]; readonly report: ReturnType<typeof recordingReporter>['report'] } {
  const writes: string[][] = [];
  const recording = recordingReporter();
  const runner = (request: CommandRequest): Result<string> => {
    const [first, second] = request.argumentsList;
    if (first === 'run' && second === 'view' && request.argumentsList.includes('--attempt')) {
      const jobs = script.attempts.get(Number(request.argumentsList[request.argumentsList.indexOf('--attempt') + 1]));
      if (jobs === undefined) {
        return fail('command-failed', 'HTTP 502');
      }
      if (request.argumentsList.includes('--log-failed')) {
        const lines = jobs.filter((entry) => entry.conclusion === 'failure').flatMap((entry) => entry.log.split('\n').map((line) => `${entry.name}\tstep\t2026-12-18T03:20:00.0000000Z ${line}`));
        return ok(lines.join('\n'));
      }
      return ok(JSON.stringify({ jobs: jobs.map((entry) => ({ databaseId: entry.id, name: entry.name, conclusion: entry.conclusion })) }));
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
    return script.rerunRefused === true ? fail('command-failed', 'the run cannot be rerun') : ok('');
  };
  const issueWriter = (request: IssueWriteRequest): Result<string> => {
    assert.equal(issueWriteViolation(request.argumentsList), undefined);
    writes.push([...request.argumentsList]);
    return ok('https://github.com/flowtricks/stacki/issues/200\n');
  };
  return { dependencies: { runner, writer, issueWriter, reporter: recording.reporter, sleeper: () => Promise.resolve() }, writes, report: recording.report };
}

const RERUN = ['run', 'rerun', '7', '--failed', '--repo', 'flowtricks/stacki'];
const notAcquired: ScriptedJob = { id: 11, name: MAC, conclusion: 'cancelled', annotation: NOT_ACQUIRED.trim(), log: '' };
const windowsFailed: ScriptedJob = { id: 12, name: WINDOWS, conclusion: 'failure', annotation: '', log: suitePassed(MENU) + suiteFailed(HUG, 'boom') };
const windowsPassed: ScriptedJob = { ...windowsFailed, id: 22, conclusion: 'success', log: '' };
const macPassed: ScriptedJob = { ...notAcquired, id: 21, conclusion: 'success', annotation: '' };
const redRerun = { attempt: 2, status: 'completed', conclusion: 'failure' };

test('decide stage: any red first attempt, mixed or not, is rerun once; a green rerun writes the flakes to the summary only', async () => {
  const { dependencies, writes, report } = scripted({ attempts: new Map([[1, [notAcquired, windowsFailed]]]), runAfterRerun: { attempt: 2, status: 'completed', conclusion: 'success' }, openIssue: 168 });
  assert.deepEqual(await decideStage(7, 1, dependencies), { ok: true, value: { decision: 'none', attempt: 2 } });
  assert.deepEqual(writes, [RERUN]);
  assert.match(report.summaries.join('\n'), /1 flaky failure\(s\)[\s\S]*componentCanvasHugChromium — it works: boom \(attempt 1\)/);
  assert.ok(report.messages.some((message) => message.startsWith(`warning: flaky: ${WINDOWS}`)), 'in the log as well');
});

test('decide stage: a red rerun is reported only when something repeated or has no second result', async () => {
  const windowsOther: ScriptedJob = { ...windowsFailed, id: 32, log: suitePassed(HUG) + suiteFailed(MENU, 'never opened') };
  const cases: readonly (readonly [string, readonly ScriptedJob[], 'none' | 'report'])[] = [
    ['the same suite again', [macPassed, windowsFailed], 'report'],
    ['another suite, and each passed once', [macPassed, windowsOther], 'none'],
    ['the runner lost again', [notAcquired, windowsPassed], 'report'],
    ['a first result of the lost job, and it fails', [{ ...macPassed, conclusion: 'failure', log: suiteFailed(MENU, 'x') }, windowsPassed], 'report'],
  ];
  for (const [label, second, decision] of cases) {
    const night = scripted({ attempts: new Map([[1, [notAcquired, windowsFailed]], [2, second]]), runAfterRerun: redRerun, openIssue: 168 });
    assert.deepEqual(await decideStage(7, 1, night.dependencies), { ok: true, value: { decision, attempt: 2 } }, label);
    assert.deepEqual(night.writes, [RERUN], `${label}: never a second rerun`);
  }
});

test('decide stage: a rerun that cannot start, does not finish or cannot be read is reported', async () => {
  const first = new Map([[1, [windowsFailed]]]);
  const refused = scripted({ attempts: first, runAfterRerun: redRerun, openIssue: 168, rerunRefused: true });
  assert.deepEqual(await decideStage(7, 1, refused.dependencies), { ok: true, value: { decision: 'report', attempt: 1 } });
  const slow = scripted({ attempts: first, runAfterRerun: { attempt: 2, status: 'in_progress', conclusion: '' }, openIssue: 168 });
  assert.deepEqual(await decideStage(7, 1, slow.dependencies), { ok: true, value: { decision: 'report', attempt: 1 } });
  const unreadable = scripted({ attempts: first, runAfterRerun: redRerun, openIssue: 168 });
  assert.deepEqual(await decideStage(7, 1, unreadable.dependencies), { ok: true, value: { decision: 'report', attempt: 2 } });
  const blindStart = scripted({ attempts: new Map([[2, [windowsFailed]]]), runAfterRerun: redRerun, openIssue: 168 });
  assert.deepEqual(await decideStage(7, 1, blindStart.dependencies), { ok: true, value: { decision: 'report', attempt: 2 } });
  assert.deepEqual(blindStart.writes, [RERUN], 'an unreadable first attempt is still rerun');
  await assert.rejects(decideStage(7, 0, refused.dependencies), /attempts start at one/);
});

test('report stage: comments on the open issue or opens it, with attempt 1 read back for the comparison', () => {
  const mixed = scripted({ attempts: new Map([[1, [windowsFailed, macPassed]], [2, [windowsFailed, macPassed]]]), runAfterRerun: redRerun, openIssue: 168 });
  assert.deepEqual(reportStage(7, 2, mixed.dependencies), { ok: true, value: 'commented on #168' });
  assert.deepEqual(mixed.writes[0]?.slice(0, 5), ['issue', 'comment', '168', '--repo', 'flowtricks/stacki']);
  assert.match(mixed.writes[0]?.[6] ?? '', /1 failure\(s\) on both attempts[\s\S]*componentCanvasHugChromium/);

  const fresh = scripted({ attempts: new Map([[1, [windowsFailed]]]), runAfterRerun: redRerun, openIssue: undefined });
  assert.deepEqual(reportStage(7, 1, fresh.dependencies), { ok: true, value: 'opened https://github.com/flowtricks/stacki/issues/200' });
  assert.deepEqual(fresh.writes[0]?.slice(0, 6), ['issue', 'create', '--repo', 'flowtricks/stacki', '--title', ISSUE_TITLE]);
  assert.match(fresh.writes[0]?.[7] ?? '', /Not confirmed/);

  const flakyOnly = scripted({ attempts: new Map([[1, [windowsFailed]], [2, [windowsPassed]]]), runAfterRerun: redRerun, openIssue: 168 });
  assert.deepEqual(reportStage(7, 2, flakyOnly.dependencies), { ok: true, value: 'no failure repeated; nothing to report' });
  assert.deepEqual(flakyOnly.writes, []);

  const lostOnly = scripted({ attempts: new Map([[1, [notAcquired]], [2, [notAcquired]]]), runAfterRerun: redRerun, openIssue: undefined });
  assert.deepEqual(reportStage(7, 2, lostOnly.dependencies), { ok: true, value: 'infrastructure only and no issue is open; nothing opened' });
  assert.deepEqual(lostOnly.writes, []);
});

test('report stage: data that cannot be read is said in the issue, never swallowed', () => {
  for (const [readable, note] of [[1, 'attempt 2 could not be read'], [2, 'attempt 1 could not be read']] as const) {
    const half = scripted({ attempts: new Map([[readable, [windowsFailed]]]), runAfterRerun: redRerun, openIssue: 168 });
    assert.equal(reportStage(7, 2, half.dependencies).ok, true);
    const body = half.writes[0]?.[6] ?? '';
    assert.ok(body.includes(note), body);
    assert.ok(body.includes(HUG), 'the readable attempt is still reported');
  }
  const blind = scripted({ attempts: new Map(), runAfterRerun: redRerun, openIssue: undefined });
  assert.equal(reportStage(7, 2, blind.dependencies).ok, true);
  assert.match(blind.writes[0]?.[7] ?? '', /could not be read[\s\S]*HTTP 502/);
});
