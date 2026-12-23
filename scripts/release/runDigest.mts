#!/usr/bin/env node
// Usage: every failure of one workflow run, as one short list, read-only.
//
//   node --experimental-strip-types scripts/release/runDigest.mts --run=<id> [--attempt=<n>]
//
// Why: in the 1.4.24 release an agent fixed what it read first and pushed, and each push cost a
// 20 to 30 minute Check round; round 1 alone had 19 failed suites in 8 jobs. This prints every
// failed job, every failed suite in it and the first error line of each, so one fix commit can
// answer the whole run. release:ship prints the same digest when it stops on a red Check or
// Candidate.
//
// The digest is pure over the failed jobs' logs (tested in test/scripts/release/runDigest.test.ts);
// only readUnfinishedJobs and main() talk to GitHub, through the read-only command runner.

import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { flowtricksEnvironment, systemCommandRunner, type CommandRunner } from './releaseCommands.mts';
import { parseRecord } from './releaseJson.mts';
import { fail, ok, type Result } from './releaseResult.mts';
import { parseAnnotations, parseRunJobs, splitFailedLog, type FailedJob } from './rerunPolicy.mts';
import { SOURCE_REPOSITORY } from './releaseStatus.mts';

export const DIGEST_LIMITS = {
  jobsMax: 100,
  suitesPerJobMax: 40,
  errorCharsMax: 200,
  // Lines read after a suite's FAIL line looking for its first error.
  errorLinesScannedMax: 400,
  linesPrintedMax: 120,
} as const satisfies Record<string, number>;

export interface SuiteFailure {
  readonly suite: string;
  readonly test: string | undefined;
  readonly error: string | undefined;
}

export interface JobDigest {
  readonly job: string;
  readonly suites: readonly SuiteFailure[];
  // For a job that failed outside any suite (install, build, no runner): its first error line.
  readonly error: string | undefined;
}

// The gate's own line for a failed suite (scripts/gate/runTests.ts), after the log's prefixes.
const FAILED_SUITE = /\[\d+\/\d+\] FAIL\s+(\S+) \(/;
const NEXT_SUITE = /\[\d+\/\d+\] (?:ok|FAIL)\s/;
const NOT_OK = /^\s*not ok \d+ - (.+)$/;
const YAML_ERROR = /^\s*error: (.*)$/;
const PROBE_SUMMARY = /^\s*[\w-]+: \d+ (?:failure\(s\)|failed|of \d+ failed)\s*$/;
// Lines that say a job failed without saying why; the line before them is the reason.
const GENERIC = /Process completed with exit code|^\s*$|##\[group\]|##\[endgroup\]/;
// The Studio check names the command that failed (scripts/policy/studioChecks.mts); a batch that ran out of time
// prints spawnSync's ETIMEDOUT just before it on the same line. Run 47647715230's digest missed it and named a passing
// test whose title holds the word "error" instead.
const STUDIO_FAILURE = /studio verify: failed running .*$/;
// A static check the gate ran outside any suite (scripts/gate/runTests.ts prints this, then the check's own output).
// Run 50607976638's `test static` failed on the test-timing scan, whose problems hold none of the words searched for below.
const GATE_CHECK_FAILURE = /^\s*\[gate\] (.+) FAILED in [\d.]+s\s*$/;
const GATE_LINE = /^\s*(?:\[gate\] |Static gate failed: )/;
const PROBLEM_COUNT = /\b\d+ problem\(s\).*:\s*$/;
const PASSING_TEST = /^\s*(?:# Subtest: |ok \d+ - )/;

function clip(text: string): string {
  const trimmed = text.trim().replace(/^##\[error\]/, '');
  return trimmed.length <= DIGEST_LIMITS.errorCharsMax ? trimmed : `${trimmed.slice(0, DIGEST_LIMITS.errorCharsMax - 1)}…`;
}

/** The first failed test and its error message after a suite's FAIL line. */
function firstError(lines: readonly string[], start: number): Pick<SuiteFailure, 'test' | 'error'> {
  let test: string | undefined;
  const end = Math.min(lines.length, start + DIGEST_LIMITS.errorLinesScannedMax);
  for (let index = start; index < end; index += 1) {
    const line = lines[index] ?? '';
    if (NEXT_SUITE.test(line)) {
      break;
    }
    // An Electron probe prints its own summary (`code-window-reveal-chromium: 1 failure(s)`), then
    // the failed check on the next line.
    if (test === undefined && PROBE_SUMMARY.test(line)) {
      return { test: undefined, error: clip(`${line.trim()} ${(lines[index + 1] ?? '').trim().replace(/^- /, '')}`) };
    }
    const failed = NOT_OK.exec(line);
    if (failed !== null && test === undefined) {
      test = failed[1];
      continue;
    }
    const yaml = YAML_ERROR.exec(line);
    if (yaml !== null && test !== undefined) {
      const message = (yaml[1] ?? '').trim();
      // A block scalar (`|-`) holds the message on the next line.
      const text = message === '|-' || message === '|' || message.length === 0 ? (lines.slice(index + 1, index + 6).find((next) => next.trim().length > 0) ?? '') : message;
      return { test: clip(test), error: clip(text.replace(/^['"]|['"]$/g, '')) };
    }
    if (test === undefined && /^\s*(?:Error|AssertionError|TypeError)\b|\bE(?:BUSY|PERM|NOENT|NOTEMPTY)\b/.test(line)) {
      return { test: undefined, error: clip(line) };
    }
  }
  return { test: test === undefined ? undefined : clip(test), error: undefined };
}

/** Each static check that failed, with the first line of its output that says why. */
function gateCheckErrors(lines: readonly string[]): readonly string[] {
  const errors: string[] = [];
  for (const [index, line] of lines.entries()) {
    const check = GATE_CHECK_FAILURE.exec(line)?.[1];
    if (check === undefined) {
      continue;
    }
    const after = lines.slice(index + 1, index + 1 + DIGEST_LIMITS.errorLinesScannedMax);
    const end = after.findIndex((next) => GATE_LINE.test(next));
    const output = (end === -1 ? after : after.slice(0, end)).filter((next) => next.trim() !== '');
    const count = output.findIndex((next) => PROBLEM_COUNT.test(next));
    const reason = (count === -1 ? undefined : output[count + 1]) ?? output.find((next) => /\berror\b/i.test(next)) ?? output[0];
    errors.push(reason === undefined ? `${check} failed` : `${check}: ${reason.trim()}`);
  }
  return errors;
}

/** One job's failed suites and first errors, from its failed log (prefixes removed). */
export function digestJob(job: FailedJob): JobDigest {
  const lines = job.text.split('\n');
  const suites: SuiteFailure[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = FAILED_SUITE.exec(lines[index] ?? '');
    if (match === null) {
      continue;
    }
    const suite = match[1];
    assert(suite !== undefined, 'digestJob: the pattern captures the suite');
    if (suites.some((known) => known.suite === suite) || suites.length >= DIGEST_LIMITS.suitesPerJobMax) {
      continue;
    }
    suites.push({ suite, ...firstError(lines, index + 1) });
  }
  if (suites.length > 0) {
    return { job: job.name, suites, error: undefined };
  }
  const studio = lines.find((line) => STUDIO_FAILURE.test(line));
  if (studio !== undefined) {
    const failed = STUDIO_FAILURE.exec(studio)?.[0] ?? studio;
    return { job: job.name, suites, error: clip(studio.includes('ETIMEDOUT') ? `timed out: ${failed}` : failed) };
  }
  const [check, ...otherChecks] = gateCheckErrors(lines);
  if (check !== undefined) {
    const others = otherChecks.length === 0 ? '' : ` (and ${otherChecks.length} more failed check(s))`;
    return { job: job.name, suites, error: `${clip(check)}${others}` };
  }
  const errors = lines.filter(
    (line) =>
      /##\[error\]|npm (?:ERR!|error)|\berror\b|Error:|was not acquired/i.test(line) && !GENERIC.test(line.replace(/^##\[error\]/, '')) && !PASSING_TEST.test(line),
  );
  return { job: job.name, suites, error: errors[0] === undefined ? undefined : clip(errors[0]) };
}

export function digestJobs(jobs: readonly FailedJob[]): readonly JobDigest[] {
  assert(jobs.length <= DIGEST_LIMITS.jobsMax, 'digestJobs: the job list is bounded');
  return jobs.map(digestJob);
}

/** The digest as plain lines: a count line, then one line per suite (or per job without suites). */
export function formatDigest(digests: readonly JobDigest[]): readonly string[] {
  const suiteCount = digests.reduce((sum, digest) => sum + digest.suites.length, 0);
  const distinct = new Set(digests.flatMap((digest) => digest.suites.map((suite) => suite.suite))).size;
  const lines = [`${digests.length} failed job(s), ${suiteCount} failed suite run(s), ${distinct} distinct suite(s). Fix them all in one commit:`];
  for (const digest of digests) {
    if (digest.suites.length === 0) {
      lines.push(`- ${digest.job}: ${digest.error ?? 'no error line in the log (open the job)'}`);
      continue;
    }
    for (const suite of digest.suites) {
      const detail = [suite.test, suite.error].filter((part) => part !== undefined).join(': ');
      lines.push(`- ${digest.job}: ${suite.suite}${detail.length > 0 ? ` — ${detail}` : ''}`);
    }
  }
  if (lines.length > DIGEST_LIMITS.linesPrintedMax) {
    return [...lines.slice(0, DIGEST_LIMITS.linesPrintedMax), `… and ${lines.length - DIGEST_LIMITS.linesPrintedMax} more.`];
  }
  return lines;
}

/** Failed, timed-out and runner-less jobs of one attempt, each with its failed log and annotations. */
export function readUnfinishedJobs(runner: CommandRunner, runId: number, attempt: number): Result<readonly FailedJob[]> {
  assert(Number.isSafeInteger(runId), 'readUnfinishedJobs: a run id');
  assert(attempt >= 1, 'readUnfinishedJobs: attempts start at one');
  const jobsText = runner({ command: 'gh', argumentsList: ['run', 'view', String(runId), '--attempt', String(attempt), '--repo', SOURCE_REPOSITORY, '--json', 'jobs'] });
  if (!jobsText.ok) {
    return jobsText;
  }
  const jobs = parseRunJobs(jobsText.value);
  if (!jobs.ok) {
    return jobs;
  }
  // A job GitHub never found a runner for ends `cancelled`, with its reason only in an annotation.
  const unfinished = jobs.value.filter((job) => job.conclusion === 'failure' || job.conclusion === 'timed_out' || job.conclusion === 'cancelled');
  const log = runner({ command: 'gh', argumentsList: ['run', 'view', String(runId), '--attempt', String(attempt), '--repo', SOURCE_REPOSITORY, '--log-failed'], timeoutMs: 180_000 });
  const byJob = log.ok ? splitFailedLog(log.value) : new Map<string, string>();
  const result: FailedJob[] = [];
  for (const job of unfinished) {
    const annotationsText = runner({ command: 'gh', argumentsList: ['api', `repos/${SOURCE_REPOSITORY}/check-runs/${job.id}/annotations`] });
    const annotations = annotationsText.ok ? parseAnnotations(annotationsText.value) : ok([]);
    result.push({ id: job.id, name: job.name, text: `${byJob.get(job.name) ?? ''}${(annotations.ok ? annotations.value : []).join('\n')}\n` });
  }
  return ok(result);
}

/** The run's latest attempt number. */
export function readRunAttempt(runner: CommandRunner, runId: number): Result<number> {
  const text = runner({ command: 'gh', argumentsList: ['run', 'view', String(runId), '--repo', SOURCE_REPOSITORY, '--json', 'attempt'] });
  if (!text.ok) {
    return text;
  }
  const record = parseRecord(text.value, 'run attempt');
  if (!record.ok) {
    return record;
  }
  const attempt = record.value['attempt'];
  return typeof attempt === 'number' && Number.isSafeInteger(attempt) && attempt >= 1 ? ok(attempt) : fail('json-field', 'run attempt is not a positive integer');
}

/** The digest lines for a run's latest (or a named) attempt. */
export function digestRun(runner: CommandRunner, runId: number, attempt: number | undefined): Result<readonly string[]> {
  const resolved = attempt === undefined ? readRunAttempt(runner, runId) : ok(attempt);
  if (!resolved.ok) {
    return resolved;
  }
  const jobs = readUnfinishedJobs(runner, runId, resolved.value);
  return jobs.ok ? ok(formatDigest(digestJobs(jobs.value))) : jobs;
}

export function parseDigestArguments(argumentsList: readonly string[]): Result<{ readonly runId: number; readonly attempt: number | undefined }> {
  const value = (name: string): string | undefined => argumentsList.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
  const run = value('run');
  const attempt = value('attempt');
  if (run === undefined || !/^\d{1,20}$/.test(run)) {
    return fail('usage', 'usage: runDigest.mts --run=<id> [--attempt=<n>]');
  }
  if (attempt !== undefined && !/^[1-9]\d{0,3}$/.test(attempt)) {
    return fail('usage', '--attempt takes a positive whole number');
  }
  const runId = Number(run);
  if (!Number.isSafeInteger(runId)) {
    return fail('usage', '--run is too large');
  }
  return ok({ runId, attempt: attempt === undefined ? undefined : Number(attempt) });
}

function main(argumentsList: readonly string[]): number {
  const parsed = parseDigestArguments(argumentsList);
  if (!parsed.ok) {
    console.error(parsed.error.message);
    return 2;
  }
  const bootstrap = systemCommandRunner(process.env);
  const runner = systemCommandRunner(flowtricksEnvironment(process.env, bootstrap));
  const digest = digestRun(runner, parsed.value.runId, parsed.value.attempt);
  if (!digest.ok) {
    console.error(`runDigest: could not read run ${parsed.value.runId}: ${digest.error.message}`);
    return 1;
  }
  console.log(digest.value.join('\n'));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main(process.argv.slice(2));
}
