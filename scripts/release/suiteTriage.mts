#!/usr/bin/env node
// Usage (suite-triage.yml, after a red Full suite run on main):
//
//   node --experimental-strip-types scripts/release/suiteTriage.mts --stage=decide --run-id=<id> --attempt=<n>
//   node --experimental-strip-types scripts/release/suiteTriage.mts --stage=report --run-id=<id> --attempt=<n>
//
// Why: the nightly Full suite (suite.yml) was red ten nights in a row (issue #168), most of them
// because GitHub found no macOS runner for one or two shards ("The job was not acquired by Runner of
// type hosted even after multiple attempts"). Nothing of ours ran in those jobs, yet the night read
// red and the issue comment said only "Failed again: <url>", so a real failure and a lost runner
// looked the same. This script tells them apart, by rule:
//
//   - every failed gate job of the attempt is explained by an infrastructure signature, and the
//     run has attempts left (SUITE_TRIAGE_LIMITS.attemptsMax): rerun the failed jobs, wait for the
//     rerun, and judge its attempt the same way; a green rerun reports nothing;
//   - otherwise: report on the one issue, with the digest of every failed suite and its first error
//     line, and the infrastructure losses labelled as such.
//
// A run cannot rerun its own jobs while it is still in progress, which is why this lives in its own
// workflow (suite-triage.yml), started by the Full suite's completion.
//
// Only the infrastructure signatures of knownFlakes.mts count (INFRASTRUCTURE_FLAKE_IDS): a test
// that missed a timing bound is a test failure the nightly exists to show, never a reason to rerun.
// The classifier is pure and tested in test/scripts/release/suiteTriage.test.ts; only main() and
// the two runners touch GitHub.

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
import { digestJobs, formatDigest, readUnfinishedJobs } from './runDigest.mts';
import type { FailedJob } from './rerunPolicy.mts';

export const SUITE_TRIAGE_LIMITS = {
  // Attempts a run may take before an infrastructure-only failure is reported: the first, and one
  // rerun of the failed jobs. A runner shortage that outlasts a rerun is reported, labelled as
  // infrastructure, so a platform that went untested is still seen.
  attemptsMax: 2,
  // GitHub refuses an issue or comment body over 65,536 characters; this leaves room for the header.
  issueBodyCharsMax: 60_000,
  // Open issues read when looking for the one this script writes to; one is expected.
  issueSearchResultsMax: 20,
  // How long the decide stage waits for a rerun: 70 polls 2 minutes apart, about 140 minutes, above
  // the longest Full suite job (Studio's verify, 30 minutes) plus a queue for a macOS runner.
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

export interface LostJob {
  readonly job: string;
  readonly flake: string;
}

export type SuiteVerdict =
  | { readonly kind: 'green' }
  // Every failed gate job was lost to infrastructure.
  | { readonly kind: 'infrastructure'; readonly lost: readonly LostJob[] }
  // At least one job failed for a reason of its own; `lost` lists the jobs that never ran a test.
  | { readonly kind: 'tests'; readonly failed: readonly string[]; readonly lost: readonly LostJob[] };

export type TriageDecision =
  | { readonly kind: 'none' }
  | { readonly kind: 'rerun'; readonly lost: readonly LostJob[] }
  | { readonly kind: 'report'; readonly verdict: Exclude<SuiteVerdict, { readonly kind: 'green' }> };

/** One attempt's failed jobs sorted into lost-to-infrastructure and failed-on-its-own. */
export function classifySuiteFailure(failedJobs: readonly FailedJob[]): SuiteVerdict {
  const gate = failedJobs.filter((job) => SUITE_GATE_JOBS.includes(job.name));
  if (gate.length === 0) {
    if (failedJobs.length === 0) {
      return { kind: 'green' };
    }
    // Only an aggregate (or a job this script does not know) failed: nothing explains it.
    return { kind: 'tests', failed: failedJobs.map((job) => job.name), lost: [] };
  }
  const lost: LostJob[] = [];
  const failed: string[] = [];
  for (const job of gate) {
    const flake = INFRASTRUCTURE_FLAKES.find((signature) => signature.jobPattern.test(job.name) && signature.logPattern.test(job.text));
    if (flake === undefined) {
      failed.push(job.name);
    } else {
      lost.push({ job: job.name, flake: flake.id });
    }
  }
  assert(lost.length + failed.length === gate.length, 'classifySuiteFailure: every failed gate job is sorted once');
  return failed.length === 0 ? { kind: 'infrastructure', lost } : { kind: 'tests', failed, lost };
}

/** Rerun an infrastructure-only failure while attempts remain; report everything else. */
export function decideTriage(attempt: number, verdict: SuiteVerdict): TriageDecision {
  assert(Number.isSafeInteger(attempt), 'decideTriage: the attempt is an integer');
  assert(attempt >= 1, 'decideTriage: attempts start at one');
  switch (verdict.kind) {
    case 'green':
      return { kind: 'none' };
    case 'infrastructure':
      if (attempt < SUITE_TRIAGE_LIMITS.attemptsMax) {
        return { kind: 'rerun', lost: verdict.lost };
      }
      return { kind: 'report', verdict };
    case 'tests':
      // A real failure is reported at once: a rerun would only delay it.
      return { kind: 'report', verdict };
    default: {
      const exhaustive: never = verdict;
      return exhaustive;
    }
  }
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

/** The issue comment: a heading that says which kind of red this is, then the lines to act on. */
export function renderIssueReport(input: {
  readonly verdict: Exclude<SuiteVerdict, { readonly kind: 'green' }>;
  readonly digest: readonly string[];
  readonly runId: number;
  readonly attempt: number;
}): IssueReport {
  const url = runURL(input.runId, input.attempt);
  const lostLines = (lost: readonly LostJob[]): readonly string[] => lost.map((entry) => `- ${entry.job}: ${entry.flake}`);
  const lines: string[] = [];
  let opensIssue: IssueReport['opensIssue'];
  switch (input.verdict.kind) {
    case 'infrastructure':
      opensIssue = 'comment-only';
      lines.push(
        `### Infrastructure only: no test failed (${url})`,
        '',
        `GitHub lost ${input.verdict.lost.length} job(s) on every one of ${input.attempt} attempt(s); nothing in the code needs a fix. These suites did not run tonight:`,
        '',
        ...lostLines(input.verdict.lost),
      );
      break;
    case 'tests':
      opensIssue = 'open-or-comment';
      lines.push(`### Test failures (${url})`, '', ...input.digest);
      if (input.verdict.lost.length > 0) {
        lines.push('', 'Also lost to infrastructure (these jobs ran no test):', '', ...lostLines(input.verdict.lost));
      }
      lines.push('', `Fix on main with a regression test. Locally: \`node --experimental-strip-types scripts/release/runDigest.mts --run=${input.runId} --attempt=${input.attempt}\``);
      break;
    default: {
      const exhaustive: never = input.verdict;
      return exhaustive;
    }
  }
  const body = lines.join('\n');
  const clipped = body.length <= SUITE_TRIAGE_LIMITS.issueBodyCharsMax ? body : `${body.slice(0, SUITE_TRIAGE_LIMITS.issueBodyCharsMax)}\n\n… (cut at GitHub's comment size; open the run)`;
  return { body: clipped, opensIssue };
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

/**
 * The decide stage: while the failure is infrastructure only and attempts remain, rerun the failed
 * jobs and wait for the rerun here. Waiting here, rather than in a second triage started by the
 * rerun's completion, keeps one triage per night whether or not GitHub starts workflows for a rerun
 * made with the workflow token; suite-triage.yml skips the runs this stage started.
 */
export async function decideStage(runId: number, attempt: number, dependencies: TriageDependencies): Promise<Result<StageOutcome>> {
  let current = attempt;
  // Each round reruns at most once and moves to a later attempt; attemptsMax rounds always end.
  for (let round = 0; round < SUITE_TRIAGE_LIMITS.attemptsMax; round += 1) {
    const jobs = readUnfinishedJobs(dependencies.runner, runId, current);
    if (!jobs.ok) {
      return jobs;
    }
    const decision = decideTriage(current, classifySuiteFailure(jobs.value));
    switch (decision.kind) {
      case 'none':
        dependencies.reporter.summary(`## Full suite attempt ${current}: no job failed`);
        return ok({ decision: 'none', attempt: current });
      case 'report':
        return ok({ decision: 'report', attempt: current });
      case 'rerun': {
        const rerun = dependencies.writer({ command: 'gh', argumentsList: ['run', 'rerun', String(runId), '--failed', '--repo', SOURCE_REPOSITORY], output: 'capture' });
        if (!rerun.ok) {
          // A rerun that cannot start must not hide the night: report it instead.
          dependencies.reporter.warning(`the rerun could not start, so this attempt is reported: ${rerun.error.message}`);
          return ok({ decision: 'report', attempt: current });
        }
        dependencies.reporter.summary(
          [`## Full suite attempt ${current}: infrastructure only, rerunning the failed jobs`, '', ...decision.lost.map((entry) => `- ${entry.job}: ${entry.flake}`)].join('\n'),
        );
        const previous = current;
        const last = await pollUntil(
          { attemptsMax: SUITE_TRIAGE_LIMITS.rerunPollsMax, delayMs: SUITE_TRIAGE_LIMITS.rerunPollDelayMs, sleeper: dependencies.sleeper },
          () => Promise.resolve(viewRun(dependencies.runner, SOURCE_REPOSITORY, runId)),
          (view) => view.ok && view.value.attempt > previous && view.value.status === 'completed',
        );
        if (!last.ok) {
          return last;
        }
        if (last.value.attempt <= previous || last.value.status !== 'completed') {
          dependencies.reporter.warning(`the rerun did not finish in time, so attempt ${previous} is reported`);
          return ok({ decision: 'report', attempt: previous });
        }
        if (last.value.conclusion === 'success') {
          dependencies.reporter.summary(`## Full suite attempt ${last.value.attempt}: green after the rerun`);
          return ok({ decision: 'none', attempt: last.value.attempt });
        }
        current = last.value.attempt;
        break;
      }
      default: {
        const exhaustive: never = decision;
        return exhaustive;
      }
    }
  }
  // decideTriage reruns only below attemptsMax, so the loop returns before it runs out.
  assert(false, 'decideStage: the attempt bound ends the reruns');
  return ok({ decision: 'report', attempt: current });
}

/** The report stage: comment on the open issue, or open it for a test failure. */
export function reportStage(runId: number, attempt: number, dependencies: TriageDependencies): Result<string> {
  const jobs = readUnfinishedJobs(dependencies.runner, runId, attempt);
  if (!jobs.ok) {
    return jobs;
  }
  const verdict = classifySuiteFailure(jobs.value);
  if (verdict.kind === 'green') {
    return ok('no job failed; nothing to report');
  }
  // The digest of the gate jobs only: an aggregate's line repeats its shards' verdicts.
  const gate = jobs.value.filter((job) => SUITE_GATE_JOBS.includes(job.name));
  const digest = formatDigest(digestJobs(gate.length > 0 ? gate : jobs.value));
  const report = renderIssueReport({ verdict, digest, runId, attempt });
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
