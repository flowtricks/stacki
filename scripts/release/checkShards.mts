#!/usr/bin/env node
// Usage (check.yml's per-platform `test (<os>)` job):
//
//   node --experimental-strip-types scripts/release/checkShards.mts --os=<ubuntu-latest|macos-latest|windows-latest> --event=<pull_request|push> --run-id=<id> --attempt=<n>
//
// check.yml runs each platform's suites as CHECK_SHARD_COUNT shard jobs and its static checks as
// up to two more jobs (the desktop checks on Linux, Studio's verify on Linux and Windows). This job
// keeps the name branch protection and releaseStatus.mts have always read (`test (<os>)`), and
// passes only when all of that platform's jobs in this run attempt passed. Reading the shard
// results from the API, rather than from `needs`, is what makes the verdict per platform: `needs`
// only reports the whole matrix at once. A pull request runs desktop suites on Linux and Windows
// only (D4), so `test (macos-latest)` has nothing to aggregate there and says so.

import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { systemReporter } from './actionsReport.mts';
import { systemCommandRunner, type CommandRunner } from './releaseCommands.mts';
import { fail, ok, type Result } from './releaseResult.mts';
import {
  CHECK_EVENTS,
  CHECK_OPERATING_SYSTEMS,
  CHECK_SHARD_COUNT,
  parseCheckJobs,
  shardJobName,
  shardOperatingSystemsFor,
  SOURCE_REPOSITORY,
  staticJobsFor,
  studioJobsFor,
  type CheckEvent,
  type CheckJob,
} from './releaseStatus.mts';

export type ShardVerdict = { readonly kind: 'green' } | { readonly kind: 'red'; readonly problems: readonly string[] };

/** The jobs a platform must have in this event: its checks, and its shards when the event runs them. */
export function expectedJobNames(os: string, event: CheckEvent): readonly string[] {
  const shards = shardOperatingSystemsFor(event).includes(os) ? Array.from({ length: CHECK_SHARD_COUNT }, (_, index) => shardJobName(os, index + 1)) : [];
  return [...staticJobsFor(os), ...studioJobsFor(os), ...shards];
}

/** The platform's expected jobs present once and successful; a shard that failed when none should run is red too. */
export function assessShards(os: string, jobs: readonly CheckJob[], event: CheckEvent): ShardVerdict {
  assert(CHECK_SHARD_COUNT >= 1, 'assessShards: at least one shard');
  const problems: string[] = [];
  const names = expectedJobNames(os, event);
  if (!shardOperatingSystemsFor(event).includes(os)) {
    // On a pull request the macOS shard entries are skipped, not absent. A skipped entry is fine; one
    // that ran and did not succeed is a defect the platform aggregate must still report.
    const ran = jobs.filter((job) => job.name.startsWith(`test shard (${os}, `) && job.conclusion !== 'skipped' && job.conclusion !== 'success');
    problems.push(...ran.map((job) => `${job.name}: ${job.conclusion ?? job.status} (this event runs Linux and Windows shards)`));
  }
  for (const name of names) {
    const matches = jobs.filter((job) => job.name === name);
    if (matches.length === 0) {
      problems.push(`${name}: missing from the run`);
    } else if (matches.length > 1) {
      problems.push(`${name}: listed ${matches.length} times`);
    } else if (matches[0]?.conclusion !== 'success') {
      problems.push(`${name}: ${matches[0]?.conclusion ?? matches[0]?.status ?? 'unknown'}`);
    }
  }
  return problems.length === 0 ? { kind: 'green' } : { kind: 'red', problems };
}

export function readShardJobs(runner: CommandRunner, runId: string, attempt: string): Result<readonly CheckJob[]> {
  const text = runner({ command: 'gh', argumentsList: ['run', 'view', runId, '--attempt', attempt, '--repo', SOURCE_REPOSITORY, '--json', 'jobs'] });
  return text.ok ? parseCheckJobs(text.value) : text;
}

export function parseShardArguments(
  argumentsList: readonly string[],
): Result<{ readonly os: string; readonly event: CheckEvent; readonly runId: string; readonly attempt: string }> {
  const value = (name: string): string | undefined => argumentsList.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3);
  const os = value('os');
  const event = value('event');
  const runId = value('run-id');
  const attempt = value('attempt');
  const known: readonly string[] = CHECK_OPERATING_SYSTEMS;
  if (os === undefined || !known.includes(os)) {
    return fail('usage', `--os takes one of ${CHECK_OPERATING_SYSTEMS.join(', ')}.`);
  }
  if (!isCheckEvent(event)) {
    return fail('usage', `--event takes one of ${CHECK_EVENTS.join(', ')}.`);
  }
  if (runId === undefined || !/^\d{1,20}$/.test(runId) || attempt === undefined || !/^\d{1,4}$/.test(attempt)) {
    return fail('usage', '--run-id and --attempt take the workflow run id and attempt number.');
  }
  return ok({ os, event, runId, attempt });
}

/** Narrows the parsed text to an event the workflow distinguishes. */
function isCheckEvent(value: string | undefined): value is CheckEvent {
  return CHECK_EVENTS.some((candidate) => candidate === value);
}

function main(argumentsList: readonly string[]): number {
  const reporter = systemReporter(process.env);
  const parsed = parseShardArguments(argumentsList);
  if (!parsed.ok) {
    console.error(parsed.error.message);
    return 2;
  }
  const jobs = readShardJobs(systemCommandRunner(process.env), parsed.value.runId, parsed.value.attempt);
  if (!jobs.ok) {
    reporter.error(`could not read this run's jobs: ${jobs.error.message}`);
    return 1;
  }
  const verdict = assessShards(parsed.value.os, jobs.value, parsed.value.event);
  switch (verdict.kind) {
    case 'green':
      if (expectedJobNames(parsed.value.os, parsed.value.event).length === 0) {
        reporter.summary(`## test (${parsed.value.os}): no suites run for ${parsed.value.event}; the desktop suites run on main`);
      } else {
        reporter.summary(`## test (${parsed.value.os}): the static checks and all ${CHECK_SHARD_COUNT} shards passed`);
      }
      return 0;
    case 'red':
      reporter.summary([`## test (${parsed.value.os}): failed`, '', ...verdict.problems.map((problem) => `- ${problem}`)].join('\n'));
      for (const problem of verdict.problems) {
        reporter.error(problem);
      }
      return 1;
    default: {
      const exhaustive: never = verdict;
      return exhaustive;
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main(process.argv.slice(2));
}
