#!/usr/bin/env node
// Usage (suite-triage.yml, after a red Full suite run on main):
//
//   node --experimental-strip-types scripts/release/suiteTriage.mts --stage=decide --run-id=<id> --attempt=<n>
//   node --experimental-strip-types scripts/release/suiteTriage.mts --stage=report --run-id=<id> --attempt=<n>
//
// Why: the nightly Full suite (suite.yml) was red ten nights in a row (issue #168), most of them
// because GitHub found no macOS runner for one or two shards ("The job was not acquired by Runner of
// type hosted even after multiple attempts"), and others because one timing-sensitive suite missed
// once on a loaded runner. An issue that a passing rerun would have disproved teaches its reader to
// ignore it. So the issue is written only for a failure that repeats, by rule:
//
//   - attempt 1, whatever failed: rerun the failed jobs once and wait for them. That is also the
//     second chance of a job that never found a runner;
//   - attempt 2: compare it with attempt 1, per job (so per platform) and per suite or static check.
//       failed on both        real: reported;
//       failed on one, passed on the other
//                             flaky: never the reason for an issue or a comment, always written to
//                             the run summary with its first error line, and listed in its own
//                             section when something else is reported;
//       failed on one, no result on the other (the job was lost, stopped before that suite, or its
//       log could not be read)
//                             unconfirmed: reported, because nothing shows that it can pass.
//
// "Passed" always needs evidence: the job succeeded, or its log holds the gate's own ok line for
// that suite or check. Absence of a failure is never read as a pass, so a deterministic failure
// cannot be called flaky, and data that cannot be read is reported instead of kept quiet.
//
// GitHub keeps each attempt's jobs and logs after a rerun (`gh run view --attempt 1`), and a rerun of
// the failed jobs lists the jobs that had passed as successes of the new attempt, so both sides of
// the comparison are read from GitHub and nothing is carried between the stages.
//
// A run cannot rerun its own jobs while it is still in progress, which is why this lives in its own
// workflow (suite-triage.yml), started by the Full suite's completion.
//
// Only the infrastructure signatures of knownFlakes.mts mark a job as lost (INFRASTRUCTURE_FLAKE_IDS),
// and only when the job reported no failed suite or check. The comparison is pure and tested in
// test/scripts/release/suiteTriage.test.ts; only main() and the two runners touch GitHub.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { systemReporter, type Reporter } from './actionsReport.mts';
import { platformJobNames } from './checkShards.mts';
import { KNOWN_FLAKES, type FlakeSignature } from './knownFlakes.mts';
import { pollUntil, systemCommandRunner, systemSleeper, type CommandRunner, type Sleeper } from './releaseCommands.mts';
import { parseRecord, readInteger, readList, readRecord, readString } from './releaseJson.mts';
import { fail, ok, type Result } from './releaseResult.mts';
import { viewRun } from './releaseRuns.mts';
import { CHECK_OPERATING_SYSTEMS, SOURCE_REPOSITORY } from './releaseStatus.mts';
import { systemWriteRunner, type WriteRunner } from './releaseWrite.mts';
import { DIGEST_LIMITS, digestJob, readUnfinishedJobs } from './runDigest.mts';
import { parseRunJobs, type FailedJob } from './rerunPolicy.mts';

export const SUITE_TRIAGE_LIMITS = {
  // Attempts a run gets before it is judged: the first, and one rerun of the failed jobs. A runner
  // shortage that outlasts the rerun is reported, labelled as infrastructure, so a platform that went
  // untested is still seen.
  attemptsMax: 2,
  // GitHub refuses an issue or comment body over 65,536 characters; this leaves room for the header.
  issueBodyCharsMax: 60_000,
  // Open issues read when looking for the one this script writes to; one is expected.
  issueSearchResultsMax: 20,
  // How long the decide stage waits for a rerun: 70 polls 2 minutes apart, about 140 minutes. A
  // rerun of every job took 19 to 28 minutes on the nights measured (December 19 to 23), the longest
  // job limit is Studio's 30 minutes, and the rest is room to queue for a macOS runner.
  rerunPollsMax: 70,
  rerunPollDelayMs: 120_000,
} as const satisfies Record<string, number>;

export const ISSUE_TITLE = 'The full suite is failing';

// The knownFlakes.mts entries that mean "GitHub or a registry failed, nothing of ours was judged".
export const INFRASTRUCTURE_FLAKE_IDS = ['runner-not-acquired', 'runner-lost', 'service-unavailable', 'npm-registry-network', 'apt-archive-fetch'] as const;

const INFRASTRUCTURE_FLAKES: readonly FlakeSignature[] = INFRASTRUCTURE_FLAKE_IDS.map((id) => {
  const flake = KNOWN_FLAKES.find((candidate) => candidate.id === id);
  assert(flake !== undefined, `suiteTriage: ${id} is an entry of knownFlakes.mts`);
  return flake;
});

/** Every job suite.yml's `test (<os>)` aggregates read: the static checks, Studio and the shards. */
export const SUITE_GATE_JOBS: readonly string[] = CHECK_OPERATING_SYSTEMS.flatMap((os) => platformJobNames(os));

// The per-platform `test (<os>)` jobs, red whenever one of their gate jobs is.
const AGGREGATE_JOBS: readonly string[] = CHECK_OPERATING_SYSTEMS.map((os) => `test (${os})`);

export interface LostJob {
  readonly job: string;
  readonly flake: string;
}

/** One suite, static check or whole job that failed on one attempt. */
export interface SuiteFailureEntry {
  readonly job: string;
  // The suite or static check, or undefined for a job that failed without naming one (install, crash).
  readonly item: string | undefined;
  readonly attempt: number;
  // The first error line, as the digest prints it.
  readonly detail: string;
}

/** What one attempt of the run is known to have done. */
export interface AttemptResult {
  readonly attempt: number;
  readonly unfinished: readonly FailedJob[];
  // Jobs that concluded in success, and nothing else: a skipped or missing job is not a pass.
  readonly passedJobs: ReadonlySet<string>;
}

export type SuiteVerdict =
  | { readonly kind: 'green' }
  // Everything that failed passed on the other attempt, and every job ran in the end.
  | { readonly kind: 'flaky'; readonly flaky: readonly SuiteFailureEntry[] }
  // Nothing failed for a reason of ours except flakes, but some jobs never ran.
  | { readonly kind: 'infrastructure'; readonly lost: readonly LostJob[]; readonly flaky: readonly SuiteFailureEntry[] }
  // At least one failure repeated, or could not be shown to pass.
  | {
      readonly kind: 'failures';
      readonly repeated: readonly SuiteFailureEntry[];
      readonly unconfirmed: readonly SuiteFailureEntry[];
      readonly flaky: readonly SuiteFailureEntry[];
      readonly lost: readonly LostJob[];
    };

// The gate's own verdict lines (scripts/gate/runTests.ts): a suite's, and a build's or static check's.
const SUITE_LINE = /^\[\d+\/\d+\] (ok|FAIL)\s+(\S+) \(/;
// The reason in the output of a probe that prints no TAP error (`probe failed: Error: the menu never opened`).
const REASON_LINE = /\bfailed: |Error: /;
const CHECK_LINE = /^\s*\[gate\] (.+) (done|FAILED) in [\d.]+s\s*$/;

interface GateLine {
  readonly index: number;
  readonly item: string;
  readonly kind: 'suite' | 'check';
  readonly outcome: 'passed' | 'failed';
}

function gateLines(lines: readonly string[]): readonly GateLine[] {
  const found: GateLine[] = [];
  for (const [index, line] of lines.entries()) {
    const suite = SUITE_LINE.exec(line);
    if (suite?.[2] !== undefined) {
      found.push({ index, item: suite[2], kind: 'suite', outcome: suite[1] === 'ok' ? 'passed' : 'failed' });
      continue;
    }
    const check = CHECK_LINE.exec(line);
    if (check?.[1] !== undefined) {
      found.push({ index, item: check[1], kind: 'check', outcome: check[2] === 'done' ? 'passed' : 'failed' });
    }
  }
  return found;
}

/** The suites and checks one job's log says failed, each once with its first error line. */
function namedFailures(job: FailedJob, attempt: number): readonly SuiteFailureEntry[] {
  const lines = job.text.split('\n');
  const verdicts = gateLines(lines);
  const failures = new Map<string, SuiteFailureEntry>();
  for (const [position, verdict] of verdicts.entries()) {
    if (verdict.outcome === 'passed' || failures.has(verdict.item)) {
      continue;
    }
    // Only this item's own output, so the digest names its error and not a neighbour's.
    const output = lines.slice(verdict.index, verdicts[position + 1]?.index);
    const digest = digestJob({ ...job, text: output.join('\n') });
    const suite = digest.suites[0];
    const named = [suite?.test, suite?.error].filter((part) => part !== undefined).join(': ');
    const reason = named.length > 0 ? named : (output.slice(1).find((line) => REASON_LINE.test(line)) ?? '').trim().slice(0, DIGEST_LIMITS.errorCharsMax);
    const suiteDetail = reason.length > 0 ? `${verdict.item} — ${reason}` : verdict.item;
    failures.set(verdict.item, { job: job.name, item: verdict.item, attempt, detail: verdict.kind === 'suite' ? suiteDetail : (digest.error ?? `${verdict.item} failed`) });
  }
  return [...failures.values()];
}

/** One attempt's failed jobs, sorted into the failures they name and the jobs lost to infrastructure. */
export function sortFailures(result: AttemptResult): { readonly failures: readonly SuiteFailureEntry[]; readonly lost: readonly LostJob[] } {
  const own = result.unfinished.filter((job) => !AGGREGATE_JOBS.includes(job.name));
  const failures: SuiteFailureEntry[] = [];
  const lost: LostJob[] = [];
  // An aggregate only repeats its shards' verdicts; when it failed alone, nothing else explains the red.
  for (const job of own.length > 0 ? own : result.unfinished) {
    const named = namedFailures(job, result.attempt);
    if (named.length > 0) {
      failures.push(...named);
      continue;
    }
    const flake = INFRASTRUCTURE_FLAKES.find((signature) => signature.jobPattern.test(job.name) && signature.logPattern.test(job.text));
    if (flake === undefined) {
      failures.push({ job: job.name, item: undefined, attempt: result.attempt, detail: digestJob(job).error ?? 'no error line in the log (open the job)' });
    } else {
      lost.push({ job: job.name, flake: flake.id });
    }
  }
  return { failures, lost };
}

/** True only with evidence: the job succeeded, or its log has the gate's ok line for the item and no failure of it. */
function passedOn(result: AttemptResult, failure: SuiteFailureEntry): boolean {
  if (result.passedJobs.has(failure.job)) {
    return true;
  }
  const job = result.unfinished.find((candidate) => candidate.name === failure.job);
  if (job === undefined || failure.item === undefined) {
    return false;
  }
  const outcomes = gateLines(job.text.split('\n')).filter((line) => line.item === failure.item);
  return outcomes.length > 0 && outcomes.every((line) => line.outcome === 'passed');
}

/**
 * The night's verdict from its last attempt and the one before it. `previous` is undefined when
 * there is nothing to compare with (no rerun, or its data could not be read): then every failure is
 * unconfirmed, and reported.
 */
export function judgeAttempts(current: AttemptResult, previous: AttemptResult | undefined): SuiteVerdict {
  const now = sortFailures(current);
  const before: readonly SuiteFailureEntry[] = previous === undefined ? [] : sortFailures(previous).failures;
  const same = (left: SuiteFailureEntry, right: SuiteFailureEntry): boolean => left.job === right.job && left.item === right.item;
  const repeated = now.failures.filter((failure) => before.some((other) => same(failure, other)));
  const unconfirmed: SuiteFailureEntry[] = [];
  const flaky: SuiteFailureEntry[] = [];
  const sortOnce = (failure: SuiteFailureEntry, other: AttemptResult | undefined): void => {
    const list = other !== undefined && passedOn(other, failure) ? flaky : unconfirmed;
    list.push(failure);
  };
  for (const failure of now.failures.filter((entry) => !repeated.includes(entry))) {
    sortOnce(failure, previous);
  }
  for (const failure of before.filter((entry) => !repeated.some((other) => same(entry, other)))) {
    sortOnce(failure, current);
  }
  if (repeated.length > 0 || unconfirmed.length > 0) {
    return { kind: 'failures', repeated, unconfirmed, flaky, lost: now.lost };
  }
  if (now.lost.length > 0) {
    return { kind: 'infrastructure', lost: now.lost, flaky };
  }
  return flaky.length > 0 ? { kind: 'flaky', flaky } : { kind: 'green' };
}

export interface IssueReport {
  readonly body: string;
  // An infrastructure-only night never opens the issue: there is nothing in the code to fix. It
  // still comments on an issue that is already open, so the record of lost nights stays in one place.
  readonly opensIssue: 'open-or-comment' | 'comment-only';
}

export function runURL(runId: number, attempt: number): string {
  return `https://github.com/${SOURCE_REPOSITORY}/actions/runs/${runId}/attempts/${attempt}`;
}

const failureLines = (failures: readonly SuiteFailureEntry[]): readonly string[] => failures.map((entry) => `- ${entry.job}: ${entry.detail}`);
const attemptLines = (failures: readonly SuiteFailureEntry[]): readonly string[] => failures.map((entry) => `- ${entry.job}: ${entry.detail} (attempt ${entry.attempt})`);

function clipBody(body: string): string {
  return body.length <= SUITE_TRIAGE_LIMITS.issueBodyCharsMax ? body : `${body.slice(0, SUITE_TRIAGE_LIMITS.issueBodyCharsMax)}\n\n… (cut at GitHub's comment size; open the run)`;
}

function flakySection(flaky: readonly SuiteFailureEntry[]): readonly string[] {
  return flaky.length === 0 ? [] : ['', 'Flaky (failed on one attempt, passed on the other):', '', ...attemptLines(flaky)];
}

/** The run summary of a night whose failures all passed on the other attempt; no issue is written for it. */
export function renderFlakySummary(flaky: readonly SuiteFailureEntry[], runId: number, attempt: number): string {
  const heading = `## Full suite: ${flaky.length} flaky failure(s), none repeated, so no issue is written (${runURL(runId, attempt)})`;
  return clipBody([heading, '', 'Each failed on one attempt and passed on the other:', '', ...attemptLines(flaky)].join('\n'));
}

/** The issue comment: a heading that says which kind of red this is, then the lines to act on. */
export function renderIssueReport(input: {
  readonly verdict: Extract<SuiteVerdict, { readonly kind: 'failures' | 'infrastructure' }>;
  readonly runId: number;
  readonly attempt: number;
  // What could not be read, in words.
  readonly notes: readonly string[];
}): IssueReport {
  const { verdict } = input;
  const url = runURL(input.runId, input.attempt);
  const lostLines = verdict.lost.map((entry) => `- ${entry.job}: ${entry.flake}`);
  const notes = input.notes.length === 0 ? [] : ['', ...input.notes.map((note) => `Note: ${note}`)];
  switch (verdict.kind) {
    case 'infrastructure': {
      const lines = [
        `### Infrastructure only: no test failure repeated (${url})`,
        '',
        `GitHub lost ${verdict.lost.length} job(s), and the rerun did not get them back; nothing in the code needs a fix. These jobs did not finish tonight:`,
        '',
        ...lostLines,
        ...flakySection(verdict.flaky),
        ...notes,
      ];
      return { body: clipBody(lines.join('\n')), opensIssue: 'comment-only' };
    }
    case 'failures': {
      const lines = [`### Test failures (${url})`];
      if (verdict.repeated.length > 0) {
        lines.push('', `${verdict.repeated.length} failure(s) on both attempts. Fix them all in one commit:`, '', ...failureLines(verdict.repeated));
      }
      if (verdict.unconfirmed.length > 0) {
        lines.push(
          '',
          'Not confirmed by a second result, so treated as real (the other attempt has none: no rerun, a lost job, a job that stopped earlier, or an unreadable log):',
          '',
          ...attemptLines(verdict.unconfirmed),
        );
      }
      lines.push(...flakySection(verdict.flaky));
      if (verdict.lost.length > 0) {
        lines.push('', 'Also lost to infrastructure (these jobs reported no result):', '', ...lostLines);
      }
      lines.push(
        ...notes,
        '',
        `Fix on main with a regression test. Locally: \`node --experimental-strip-types scripts/release/runDigest.mts --run=${input.runId} --attempt=${input.attempt}\``,
      );
      return { body: clipBody(lines.join('\n')), opensIssue: 'open-or-comment' };
    }
    default: {
      const exhaustive: never = verdict;
      return exhaustive;
    }
  }
}

/** The open issue titled exactly ISSUE_TITLE, from the search API's answer; the oldest if several. */
export function parseOpenIssue(text: string): Result<number | undefined> {
  const record = parseRecord(text, 'issue search');
  if (!record.ok) {
    return record;
  }
  const items = readList(record.value['items'], 'issue search items');
  if (!items.ok) {
    return items;
  }
  let found: number | undefined;
  for (const entry of items.value.slice(0, SUITE_TRIAGE_LIMITS.issueSearchResultsMax)) {
    const item = readRecord(entry, 'issue');
    if (!item.ok) {
      return item;
    }
    const number = readInteger(item.value, 'number', 'issue');
    const title = readString(item.value, 'title', 'issue');
    if (!number.ok) {
      return number;
    }
    if (!title.ok) {
      return title;
    }
    if (title.value === ISSUE_TITLE) {
      found = found === undefined ? number.value : Math.min(found, number.value);
    }
  }
  return ok(found);
}

// The issue writes this script may make, in exactly two shapes. The release writer
// (releaseWrite.mts) refuses every issue write, so this one refuses everything else.
export interface IssueWriteRequest {
  readonly argumentsList: readonly string[];
}

export type IssueWriter = (request: IssueWriteRequest) => Result<string>;

/** Why this gh call is not one of the two issue writes, or undefined when it is. */
export function issueWriteViolation(argumentsList: readonly string[]): string | undefined {
  const [first, second, ...rest] = argumentsList;
  if (first !== 'issue') {
    return `gh ${String(first)} is not an issue write`;
  }
  if (second === 'comment') {
    const [number, repoFlag, repository, bodyFlag, body, ...extra] = rest;
    const shape = /^\d{1,10}$/.test(number ?? '') && repoFlag === '--repo' && repository === SOURCE_REPOSITORY && bodyFlag === '--body' && body !== undefined && extra.length === 0;
    return shape ? undefined : `gh issue comment takes exactly <number> --repo ${SOURCE_REPOSITORY} --body <text>`;
  }
  if (second === 'create') {
    const [repoFlag, repository, titleFlag, title, bodyFlag, body, ...extra] = rest;
    const shape = repoFlag === '--repo' && repository === SOURCE_REPOSITORY && titleFlag === '--title' && title === ISSUE_TITLE && bodyFlag === '--body' && body !== undefined && extra.length === 0;
    return shape ? undefined : `gh issue create takes exactly --repo ${SOURCE_REPOSITORY} --title "${ISSUE_TITLE}" --body <text>`;
  }
  return `gh issue ${String(second)} is not an issue write`;
}

function systemIssueWriter(environment: NodeJS.ProcessEnv): IssueWriter {
  return (request) => {
    const violation = issueWriteViolation(request.argumentsList);
    assert(violation === undefined, `suiteTriage writes only the issue: ${violation ?? ''}`);
    const result = spawnSync('gh', [...request.argumentsList], { encoding: 'utf8', env: environment, timeout: 60_000, shell: false, windowsHide: true });
    if (result.error !== undefined) {
      return fail('command-spawn', `gh issue: ${result.error.message}`);
    }
    if (result.status !== 0) {
      return fail('command-failed', `gh issue ${String(request.argumentsList[1])} exited ${String(result.status)}: ${result.stderr.trim().slice(0, 400)}`);
    }
    return ok(result.stdout);
  };
}

export interface TriageDependencies {
  readonly runner: CommandRunner;
  readonly writer: WriteRunner;
  readonly issueWriter: IssueWriter;
  readonly reporter: Reporter;
  readonly sleeper: Sleeper;
}

export interface StageOutcome {
  readonly decision: 'none' | 'report';
  // The attempt the report stage reads: the last one this stage saw finish.
  readonly attempt: number;
}

/** One attempt's failed jobs with their logs, and the jobs that passed. */
export function readAttempt(runner: CommandRunner, runId: number, attempt: number): Result<AttemptResult> {
  const text = runner({ command: 'gh', argumentsList: ['run', 'view', String(runId), '--attempt', String(attempt), '--repo', SOURCE_REPOSITORY, '--json', 'jobs'] });
  if (!text.ok) {
    return text;
  }
  const jobs = parseRunJobs(text.value);
  if (!jobs.ok) {
    return jobs;
  }
  const unfinished = readUnfinishedJobs(runner, runId, attempt);
  if (!unfinished.ok) {
    return unfinished;
  }
  const passedJobs = new Set(jobs.value.filter((job) => job.conclusion === 'success').map((job) => job.name));
  return ok({ attempt, unfinished: unfinished.value, passedJobs });
}

interface NightReading {
  readonly verdict: SuiteVerdict;
  readonly notes: readonly string[];
}

/**
 * Reads an attempt and the one before it, and judges them. When one of the two cannot be read, the
 * other is judged alone, which reports all its failures; when neither can, that is the failure.
 */
function readNight(runner: CommandRunner, runId: number, attempt: number): Result<NightReading> {
  const current = readAttempt(runner, runId, attempt);
  if (attempt === 1) {
    return current.ok
      ? ok({ verdict: judgeAttempts(current.value, undefined), notes: ['there is no rerun result to compare with; the triage run says why.'] })
      : current;
  }
  const previous = readAttempt(runner, runId, attempt - 1);
  if (current.ok) {
    if (previous.ok) {
      return ok({ verdict: judgeAttempts(current.value, previous.value), notes: [] });
    }
    return ok({ verdict: judgeAttempts(current.value, undefined), notes: [`attempt ${attempt - 1} could not be read: ${previous.error.message}`] });
  }
  if (previous.ok) {
    return ok({ verdict: judgeAttempts(previous.value, undefined), notes: [`attempt ${attempt} could not be read: ${current.error.message}`] });
  }
  return current;
}

/** Whether a finished rerun leaves anything to report; a flaky night ends here, in the summary. */
function decideAfterRerun(runId: number, attempt: number, dependencies: TriageDependencies): StageOutcome {
  const night = readNight(dependencies.runner, runId, attempt);
  if (!night.ok) {
    dependencies.reporter.warning(`could not read the run, so it is reported: ${night.error.message}`);
    return { decision: 'report', attempt };
  }
  const { verdict } = night.value;
  switch (verdict.kind) {
    case 'green':
      dependencies.reporter.summary(`## Full suite attempt ${attempt}: no job failed`);
      return { decision: 'none', attempt };
    case 'flaky':
      reportFlaky(verdict.flaky, runId, attempt, dependencies.reporter);
      return { decision: 'none', attempt };
    case 'infrastructure':
    case 'failures':
      return { decision: 'report', attempt };
    default: {
      const exhaustive: never = verdict;
      return exhaustive;
    }
  }
}

function reportFlaky(flaky: readonly SuiteFailureEntry[], runId: number, attempt: number, reporter: Reporter): void {
  reporter.summary(renderFlakySummary(flaky, runId, attempt));
  // The log too: a summary is only on the run's page.
  for (const entry of flaky) {
    reporter.warning(`flaky: ${entry.job}: ${entry.detail} (attempt ${entry.attempt})`);
  }
}

/**
 * The decide stage: rerun the failed jobs of a first attempt, whatever failed, wait for the rerun
 * here, and compare the two. Waiting here, rather than in a second triage started by the rerun's
 * completion, keeps one triage per night whether or not GitHub starts workflows for a rerun made
 * with the workflow token; suite-triage.yml skips the runs this stage started.
 */
export async function decideStage(runId: number, attempt: number, dependencies: TriageDependencies): Promise<Result<StageOutcome>> {
  assert(Number.isSafeInteger(attempt), 'decideStage: the attempt is an integer');
  assert(attempt >= 1, 'decideStage: attempts start at one');
  if (attempt >= SUITE_TRIAGE_LIMITS.attemptsMax) {
    return ok(decideAfterRerun(runId, attempt, dependencies));
  }
  const first = readAttempt(dependencies.runner, runId, attempt);
  if (first.ok && first.value.unfinished.length === 0) {
    dependencies.reporter.summary(`## Full suite attempt ${attempt}: no job failed`);
    return ok({ decision: 'none', attempt });
  }
  if (!first.ok) {
    // The rerun does not depend on what failed, so an unreadable attempt is still rerun.
    dependencies.reporter.warning(`attempt ${attempt} could not be read before the rerun: ${first.error.message}`);
  }
  const rerun = dependencies.writer({ command: 'gh', argumentsList: ['run', 'rerun', String(runId), '--failed', '--repo', SOURCE_REPOSITORY], output: 'capture' });
  if (!rerun.ok) {
    // A rerun that cannot start must not hide the night: report it instead.
    dependencies.reporter.warning(`the rerun could not start, so this attempt is reported: ${rerun.error.message}`);
    return ok({ decision: 'report', attempt });
  }
  if (first.ok) {
    const { failures, lost } = sortFailures(first.value);
    const lines = [`## Full suite attempt ${attempt}: rerunning the failed jobs once`, '', ...failureLines(failures), ...lost.map((entry) => `- ${entry.job}: ${entry.flake} (lost)`)];
    dependencies.reporter.summary(clipBody(lines.join('\n')));
  }
  const last = await pollUntil(
    { attemptsMax: SUITE_TRIAGE_LIMITS.rerunPollsMax, delayMs: SUITE_TRIAGE_LIMITS.rerunPollDelayMs, sleeper: dependencies.sleeper },
    () => Promise.resolve(viewRun(dependencies.runner, SOURCE_REPOSITORY, runId)),
    (view) => view.ok && view.value.attempt > attempt && view.value.status === 'completed',
  );
  if (!last.ok) {
    return last;
  }
  if (last.value.attempt <= attempt || last.value.status !== 'completed') {
    dependencies.reporter.warning(`the rerun did not finish in time, so attempt ${attempt} is reported`);
    return ok({ decision: 'report', attempt });
  }
  if (last.value.conclusion === 'success') {
    // Every job of a successful run passed, so nothing repeated and nothing more needs reading.
    dependencies.reporter.summary(`## Full suite attempt ${last.value.attempt}: green after the rerun`);
    const failures = first.ok ? sortFailures(first.value).failures : [];
    if (failures.length > 0) {
      reportFlaky(failures, runId, last.value.attempt, dependencies.reporter);
    }
    return ok({ decision: 'none', attempt: last.value.attempt });
  }
  return ok(decideAfterRerun(runId, last.value.attempt, dependencies));
}

/** What the issue should say, or undefined when nothing repeated and there is nothing to say. */
function buildReport(runId: number, attempt: number, dependencies: TriageDependencies): IssueReport | undefined {
  const night = readNight(dependencies.runner, runId, attempt);
  if (!night.ok) {
    const body = `### The failed run could not be read (${runURL(runId, attempt)})\n\nThe Full suite failed, and GitHub did not return its jobs: ${night.error.message}\n\nOpen the run to see what failed.`;
    return { body: clipBody(body), opensIssue: 'open-or-comment' };
  }
  const { verdict, notes } = night.value;
  switch (verdict.kind) {
    case 'green':
      return undefined;
    case 'flaky':
      reportFlaky(verdict.flaky, runId, attempt, dependencies.reporter);
      return undefined;
    case 'infrastructure':
    case 'failures':
      return renderIssueReport({ verdict, runId, attempt, notes });
    default: {
      const exhaustive: never = verdict;
      return exhaustive;
    }
  }
}

/** The report stage: comment on the open issue, or open it for a failure of ours. */
export function reportStage(runId: number, attempt: number, dependencies: TriageDependencies): Result<string> {
  const report = buildReport(runId, attempt, dependencies);
  if (report === undefined) {
    return ok('no failure repeated; nothing to report');
  }
  dependencies.reporter.summary(report.body);
  const query = encodeURIComponent(`repo:${SOURCE_REPOSITORY} is:issue is:open in:title "${ISSUE_TITLE}"`);
  const search = dependencies.runner({ command: 'gh', argumentsList: ['api', `search/issues?q=${query}&per_page=${SUITE_TRIAGE_LIMITS.issueSearchResultsMax}`] });
  if (!search.ok) {
    return search;
  }
  const existing = parseOpenIssue(search.value);
  if (!existing.ok) {
    return existing;
  }
  if (existing.value !== undefined) {
    const comment = dependencies.issueWriter({ argumentsList: ['issue', 'comment', String(existing.value), '--repo', SOURCE_REPOSITORY, '--body', report.body] });
    return comment.ok ? ok(`commented on #${existing.value}`) : comment;
  }
  switch (report.opensIssue) {
    case 'comment-only':
      return ok('infrastructure only and no issue is open; nothing opened');
    case 'open-or-comment': {
      const created = dependencies.issueWriter({ argumentsList: ['issue', 'create', '--repo', SOURCE_REPOSITORY, '--title', ISSUE_TITLE, '--body', report.body] });
      return created.ok ? ok(`opened ${created.value.trim()}`) : created;
    }
    default: {
      const exhaustive: never = report.opensIssue;
      return exhaustive;
    }
  }
}

export type TriageStage = 'decide' | 'report';

export function parseTriageArguments(argumentsList: readonly string[]): Result<{ readonly stage: TriageStage; readonly runId: number; readonly attempt: number }> {
  const value = (name: string): string | undefined => argumentsList.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
  const stage = value('stage');
  const run = value('run-id');
  const attempt = value('attempt');
  if (stage !== 'decide' && stage !== 'report') {
    return fail('usage', '--stage takes decide or report.');
  }
  if (run === undefined || !/^\d{1,20}$/.test(run) || !Number.isSafeInteger(Number(run))) {
    return fail('usage', '--run-id takes the Full suite run id.');
  }
  if (attempt === undefined || !/^[1-9]\d{0,3}$/.test(attempt)) {
    return fail('usage', '--attempt takes the run attempt, a positive whole number.');
  }
  return ok({ stage, runId: Number(run), attempt: Number(attempt) });
}

async function main(argumentsList: readonly string[]): Promise<number> {
  const reporter = systemReporter(process.env);
  const parsed = parseTriageArguments(argumentsList);
  if (!parsed.ok) {
    console.error(parsed.error.message);
    return 2;
  }
  const dependencies: TriageDependencies = {
    runner: systemCommandRunner(process.env),
    writer: systemWriteRunner(process.env),
    issueWriter: systemIssueWriter(process.env),
    reporter,
    sleeper: systemSleeper,
  };
  const { stage, runId, attempt } = parsed.value;
  switch (stage) {
    case 'decide': {
      const decided = await decideStage(runId, attempt, dependencies);
      if (!decided.ok) {
        // Unreadable jobs are reported, never silently dropped.
        reporter.warning(`could not read the run: ${decided.error.message}`);
      }
      const outcome = decided.ok ? decided.value : { decision: 'report', attempt };
      reporter.output('decision', outcome.decision);
      reporter.output('attempt', String(outcome.attempt));
      return 0;
    }
    case 'report': {
      const reported = reportStage(runId, attempt, dependencies);
      if (!reported.ok) {
        reporter.error(`could not report the red run: ${reported.error.message}`);
        return 1;
      }
      reporter.notice(reported.value);
      return 0;
    }
    default: {
      const exhaustive: never = stage;
      return exhaustive;
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main(process.argv.slice(2));
}
