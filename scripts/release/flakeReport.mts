// Which test suites fail Check, and how often a failure is a flake: run by hand, read-only.
//
//   node --experimental-strip-types scripts/release/flakeReport.mts [--runs=100] [--json] [--workflow=suite.yml|check.yml]
//
// `--json` prints every shard result instead of the table, for a question the table does not answer
// (which failures came after a suite was last changed, say).
//
// It reads the last full-suite runs (suite.yml; check.yml for history before 1.4.25) through the GitHub CLI (`gh api`, GET only), every attempt of
// each, so a failure a re-run hid still counts. For each failed shard job it reads the job's log
// and takes the suites the gate printed as `[k/n] FAIL <suite>`. A suite that failed on a commit
// where the same platform's shard later passed with the code unchanged is a flake: the code did
// not change, the verdict did. Stage 2 of docs/engineering-plan.md works down this list.
//
// The parsing and the tally are pure (tested in test/scripts/release/flakeReport.test.ts); only
// main() talks to GitHub.

import { pathToFileURL } from 'node:url';
import { runChild } from '../policy/child.mts';
import { assert } from '../policy/assert.mts';

export const FLAKE_REPORT_LIMITS = {
  runsMax: 200,
  attemptsPerRunMax: 5,
  jobsPerAttemptMax: 100,
  logCharsMax: 20_000_000,
  suiteNameCharsMax: 200,
  rowsPrintedMax: 30,
} as const satisfies Record<string, number>;

const REPOSITORY = 'flowtricks/stacki';
// The gate's own line for a failed suite (scripts/gate/runTests.ts `report`), after the log's timestamp.
const FAILED_SUITE = /\[\d+\/\d+\] FAIL\s+(\S+) \(/g;

export interface ShardResult {
  readonly run: number;
  readonly attempt: number;
  readonly commit: string;
  // The run's day, YYYY-MM-DD: a suite whose last failure predates its fix is not today's problem.
  readonly day: string;
  readonly platform: string;
  readonly shard: string;
  readonly passed: boolean;
  readonly failedSuites: readonly string[];
}

export interface SuiteTally {
  readonly suite: string;
  readonly failures: number;
  // Failures on a commit whose same shard passed in another attempt or run: the code was the same.
  readonly flakes: number;
  readonly platforms: readonly string[];
  readonly lastDay: string;
}

/** The suites a gate log reports as failed, each once, in the order they failed. */
export function failedSuitesIn(log: string): readonly string[] {
  assert(log.length <= FLAKE_REPORT_LIMITS.logCharsMax, 'failedSuitesIn: the log is within its bound');
  const found: string[] = [];
  for (const match of log.matchAll(FAILED_SUITE)) {
    const suite = match[1];
    assert(suite !== undefined, 'failedSuitesIn: the pattern captures the suite');
    if (suite.length <= FLAKE_REPORT_LIMITS.suiteNameCharsMax && !found.includes(suite)) {
      found.push(suite);
    }
  }
  return found;
}

/** `test shard (windows-latest, 3/4)` → its platform and shard, or undefined for any other job. */
export function shardOfJob(name: string): { readonly platform: string; readonly shard: string } | undefined {
  const match = /^test shard \(([\w.-]+), (\d+\/\d+)\)$/.exec(name);
  if (match === null) {
    return undefined;
  }
  const platform = match[1];
  const shard = match[2];
  assert(platform !== undefined, 'shardOfJob: a platform');
  assert(shard !== undefined, 'shardOfJob: a shard');
  return { platform, shard };
}

/** Failures per suite, most first; a flake is a failure whose commit, platform and shard also passed. */
export function tallySuites(results: readonly ShardResult[]): readonly SuiteTally[] {
  const passedKeys = new Set(results.filter((result) => result.passed).map((result) => `${result.commit} ${result.platform} ${result.shard}`));
  const tallies = new Map<string, { failures: number; flakes: number; platforms: Set<string>; lastDay: string }>();
  for (const result of results) {
    if (result.passed) {
      continue;
    }
    const flake = passedKeys.has(`${result.commit} ${result.platform} ${result.shard}`);
    for (const suite of result.failedSuites) {
      const tally = tallies.get(suite) ?? { failures: 0, flakes: 0, platforms: new Set<string>(), lastDay: '' };
      tally.failures += 1;
      tally.lastDay = result.day > tally.lastDay ? result.day : tally.lastDay;
      tally.flakes += flake ? 1 : 0;
      tally.platforms.add(result.platform);
      tallies.set(suite, tally);
    }
  }
  const rows = [...tallies].map(([suite, tally]) => ({
    suite,
    failures: tally.failures,
    flakes: tally.flakes,
    platforms: [...tally.platforms].sort(),
    lastDay: tally.lastDay,
  }));
  assert(
    rows.every((row) => row.flakes <= row.failures),
    'tallySuites: a flake is one kind of failure',
  );
  return rows.sort((left, right) => right.failures - left.failures || right.flakes - left.flakes || left.suite.localeCompare(right.suite));
}

export function formatTally(rows: readonly SuiteTally[], runs: number): string {
  const shown = rows.slice(0, FLAKE_REPORT_LIMITS.rowsPrintedMax);
  const lines = [`Suite failures in the last ${runs} full-suite runs, every attempt (flakes: the same commit's shard also passed):`, ''];
  lines.push('| Failures | Flakes | Last | Platforms | Suite |', '|---|---|---|---|---|');
  for (const row of shown) {
    lines.push(`| ${row.failures} | ${row.flakes} | ${row.lastDay} | ${row.platforms.join(', ')} | ${row.suite} |`);
  }
  if (rows.length > shown.length) {
    lines.push('', `… and ${rows.length - shown.length} more suites.`);
  }
  return lines.join('\n');
}

// GitHub's API answers 502 now and then, and logs expire: an unreadable page is an expected failure,
// counted and reported, not a crash.
function gh(path: string): string | undefined {
  // Job logs carry colour codes, which gh refuses to print unless asked; the parser reads text only.
  const result = runChild('gh', ['api', '--method', 'GET', '--allow-escape-sequences', path], { cwd: process.cwd() });
  return result.status === 0 ? result.stdout : undefined;
}

function record(value: unknown, label: string): Readonly<Record<string, unknown>> {
  assert(typeof value === 'object', `${label} is an object`);
  assert(value !== null, `${label} is not null`);
  assert(!Array.isArray(value), `${label} is not a list`);
  return Object.fromEntries(Object.entries(value));
}

function list(value: unknown, label: string, max: number): readonly unknown[] {
  assert(Array.isArray(value), `${label} is a list`);
  const items: readonly unknown[] = value;
  assert(items.length <= max, `${label} is within its bound`);
  return items;
}

function shardResults(run: Readonly<Record<string, unknown>>, unreadable: string[]): readonly ShardResult[] {
  const id = Number(run['id']);
  const attempts = Number(run['run_attempt']);
  const commit = String(run['head_sha']);
  const day = String(run['created_at']).slice(0, 10);
  assert(Number.isSafeInteger(id), 'a run has an id');
  assert(Number.isSafeInteger(attempts), 'a run counts its attempts');
  assert(attempts >= 1, 'a run has an attempt');
  const results: ShardResult[] = [];
  for (let attempt = 1; attempt <= Math.min(attempts, FLAKE_REPORT_LIMITS.attemptsPerRunMax); attempt += 1) {
    const text = gh(`repos/${REPOSITORY}/actions/runs/${id}/attempts/${attempt}/jobs?per_page=${FLAKE_REPORT_LIMITS.jobsPerAttemptMax}`);
    if (text === undefined) {
      unreadable.push(`run ${id} attempt ${attempt}`);
      continue;
    }
    const page: unknown = JSON.parse(text);
    for (const item of list(record(page, 'jobs page')['jobs'], 'jobs', FLAKE_REPORT_LIMITS.jobsPerAttemptMax)) {
      const job = record(item, 'job');
      const shard = shardOfJob(String(job['name']));
      if (shard === undefined || (job['conclusion'] !== 'success' && job['conclusion'] !== 'failure')) {
        continue;
      }
      const passed = job['conclusion'] === 'success';
      if (passed) {
        results.push({ run: id, attempt, commit, day, ...shard, passed, failedSuites: [] });
        continue;
      }
      const log = gh(`repos/${REPOSITORY}/actions/jobs/${String(job['id'])}/logs`);
      if (log === undefined) {
        unreadable.push(`job ${String(job['id'])} log`);
        continue;
      }
      results.push({ run: id, attempt, commit, day, ...shard, passed, failedSuites: failedSuitesIn(log.slice(0, FLAKE_REPORT_LIMITS.logCharsMax)) });
    }
  }
  return results;
}

function main(): void {
  const runsFlag = process.argv.slice(2).find((argument) => argument.startsWith('--runs='));
  const runs = runsFlag === undefined ? 100 : Number(runsFlag.slice('--runs='.length));
  assert(Number.isSafeInteger(runs), '--runs is a whole number');
  assert(runs >= 1, '--runs is at least 1');
  assert(runs <= FLAKE_REPORT_LIMITS.runsMax, `--runs is at most ${FLAKE_REPORT_LIMITS.runsMax}`);
  // The shards ran in check.yml until 1.4.24 and in suite.yml (nightly and on demand) since.
  const workflowFlag = process.argv.slice(2).find((argument) => argument.startsWith('--workflow='));
  const workflowFile = workflowFlag === undefined ? 'suite.yml' : workflowFlag.slice('--workflow='.length);
  assert(workflowFile === 'suite.yml' || workflowFile === 'check.yml', '--workflow is suite.yml or check.yml');
  const listing = gh(`repos/${REPOSITORY}/actions/workflows/${workflowFile}/runs?per_page=${runs}`);
  if (listing === undefined) {
    console.error('flakeReport: GitHub did not list the runs; try again.');
    process.exitCode = 1;
    return;
  }
  const unreadable: string[] = [];
  const page: unknown = JSON.parse(listing);
  const results = list(record(page, 'runs page')['workflow_runs'], 'runs', FLAKE_REPORT_LIMITS.runsMax).flatMap((run) => shardResults(record(run, 'run'), unreadable));
  console.log(process.argv.includes('--json') ? JSON.stringify(results) : formatTally(tallySuites(results), runs));
  if (unreadable.length > 0) {
    // On stderr, so `--json` output stays one JSON document.
    console.error(`\nNot read (GitHub refused or the log expired): ${unreadable.length} (${unreadable.slice(0, 5).join(', ')}).`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
