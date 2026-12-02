// Shard assignment from measured suite durations (dx-plan.md F1): the four CI shards should finish
// together, so the plan places the longest suites first, each on the shard whose modeled finish is
// earliest, and falls back to the stable hash (testShard.ts) for a suite it has no duration for.
//
// The plan is checked in as scripts/gate/shardPlan.json and regenerated deliberately from one full
// run's report:
//
//   node dist/scripts/gate/shardPlan.js --report=/tmp/gate-full.json --write
//
// A sharded CI run writes one report per shard; pass each with its own --report= and the generator
// unions them (they must come from the same tree).
//
// The model is the gate's two phases: phase one runs `jobs` suites at once, so its time is the work
// divided by `jobs`; the `alone` suites run one at a time after it, so their durations add. A shard's
// modeled time is that sum. The assignment caps `alone` suites per shard and keeps the two longest
// apart, because those two would otherwise serialize in one shard.
//
// The plan is a boundary value like the report: versioned, bounded, and parsed before use. A missing
// plan is not an error (a sparse checkout, a fork): the gate then uses the hash, as it did before F1.

import fs = require('node:fs');
import path = require('node:path');
import { repositoryRoot } from '../lib/repoRoot';
import { discoverTestFiles, suitesFor, type Suite } from './testDiscovery';
import { parseGateReportText } from './gateReport';
import { SHARD_LIMITS } from './testShard';

export const SHARD_PLAN_SCHEMA = 'stacki-shard-plan/1';

export const SHARD_PLAN_LIMITS = {
  /** The gate runs about 1600 suites. */
  suitesMax: 4_000,
  /** A repository path. */
  fileCharsMax: 300,
  /** A suite cannot take longer than this and still finish a CI job. */
  durationMsMax: 6 * 60 * 60 * 1_000,
  /** Serial suites per shard; more than three makes one shard's tail long. */
  alonePerShardMax: 3,
  /** The acceptance bound on the slowest shard against the mean. */
  imbalancePercentMax: 15,
  /** CI's runner has four cores; the shard's phase one runs that many at once. */
  jobsPerShardMax: 64,
  /** Bytes of shardPlan.json; a reader refuses a larger plan. */
  planBytesMax: 2_000_000,
} as const satisfies Record<string, number>;

export interface ShardPlan {
  readonly schema: typeof SHARD_PLAN_SCHEMA;
  readonly measuredAt: string;
  readonly platform: string;
  /** The shard count this plan was generated for; another count uses the hash. */
  readonly count: number;
  /** Phase one concurrency the model used. */
  readonly jobs: number;
  readonly durations: ReadonlyMap<string, number>;
  readonly shards: ReadonlyMap<string, number>;
}

export type ShardPlanOutcome = { readonly kind: 'parsed'; readonly plan: ShardPlan } | { readonly kind: 'invalid'; readonly problems: readonly string[] };

export interface ShardPlanVerdict {
  readonly modeledMs: readonly number[];
  readonly meanMs: number;
  readonly slowestMs: number;
  readonly imbalancePercent: number;
  readonly aloneCounts: readonly number[];
  readonly problems: readonly string[];
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const PLAN_KEYS = new Set(['schema', 'measuredAt', 'platform', 'count', 'jobs', 'durations', 'shards']);

export function parseShardPlan(input: unknown): ShardPlanOutcome {
  const problems: string[] = [];
  if (!isRecord(input)) {
    return { kind: 'invalid', problems: ['shard plan: expected an object'] };
  }
  for (const key of Object.keys(input)) {
    if (!PLAN_KEYS.has(key)) {
      problems.push(`shard plan.${key}: unknown field`);
    }
  }
  if (input['schema'] !== SHARD_PLAN_SCHEMA) {
    problems.push(`shard plan.schema: expected "${SHARD_PLAN_SCHEMA}"`);
  }
  const measuredAt = readTimestamp(input['measuredAt'], 'shard plan.measuredAt', problems);
  const platform = readText(input['platform'], 'shard plan.platform', problems, 64);
  const count = readInteger(input['count'], 'shard plan.count', problems, 1, SHARD_LIMITS.countMax);
  const jobs = readInteger(input['jobs'], 'shard plan.jobs', problems, 1, SHARD_PLAN_LIMITS.jobsPerShardMax);
  const durations = readDurations(input['durations'], problems);
  const shards = readShards(input['shards'], count, durations, problems);
  if (problems.length > 0) {
    return { kind: 'invalid', problems };
  }
  // Each field above produced a problem when it was missing; the guard keeps the result typed
  // without an assertion (AGENTS.md §2).
  if (measuredAt === undefined || platform === undefined || count === undefined || jobs === undefined) {
    return { kind: 'invalid', problems: ['shard plan: a required field is missing'] };
  }
  return { kind: 'parsed', plan: { schema: SHARD_PLAN_SCHEMA, measuredAt, platform, count, jobs, durations, shards } };
}

/** Reads scripts/gate/shardPlan.json; absent means the hash fallback, invalid means a broken tree. */
export function shardPlanFor(root: string): ShardPlan | undefined {
  const file = path.join(root, 'scripts', 'gate', 'shardPlan.json');
  if (!fs.existsSync(file)) {
    return undefined;
  }
  const text = fs.readFileSync(file, 'utf8');
  if (Buffer.byteLength(text, 'utf8') > SHARD_PLAN_LIMITS.planBytesMax) {
    throw new Error(`shardPlanFor: ${file} is larger than ${SHARD_PLAN_LIMITS.planBytesMax} bytes`);
  }
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error: unknown) {
    throw new Error(`shardPlanFor: ${file} is not valid JSON (${String(error)})`);
  }
  const outcome = parseShardPlan(input);
  if (outcome.kind === 'invalid') {
    throw new Error(`shardPlanFor: ${file} is invalid:\n  ${outcome.problems.join('\n  ')}`);
  }
  return outcome.plan;
}

/**
 * The greedy assignment: longest first, each suite on the shard whose modeled finish is earliest;
 * ties by shard index. A suite with no duration is left out and gets its hash shard at run time.
 */
export function planShards(input: {
  readonly suites: readonly Suite[];
  readonly durations: ReadonlyMap<string, number>;
  readonly count: number;
  readonly jobs: number;
  readonly measuredAt: string;
  readonly platform: string;
}): ShardPlan {
  const { suites, durations, count, jobs, measuredAt, platform } = input;
  if (!Number.isSafeInteger(count) || count < 1 || count > SHARD_LIMITS.countMax) {
    throw new Error(`planShards: ${count} shards is outside 1 to ${SHARD_LIMITS.countMax}`);
  }
  if (!Number.isSafeInteger(jobs) || jobs < 1 || jobs > SHARD_PLAN_LIMITS.jobsPerShardMax) {
    throw new Error(`planShards: ${jobs} jobs is outside 1 to ${SHARD_PLAN_LIMITS.jobsPerShardMax}`);
  }
  const known = suites
    .flatMap((suite) => {
      const durationMs = durations.get(suite.file);
      return durationMs === undefined ? [] : [{ file: suite.file, alone: suite.options.phase === 'alone', durationMs }];
    })
    .sort((left, right) => (left.durationMs === right.durationMs ? (left.file < right.file ? -1 : 1) : right.durationMs - left.durationMs));
  const alone = known.filter((entry) => entry.alone);
  if (alone.length > count * SHARD_PLAN_LIMITS.alonePerShardMax) {
    throw new Error(`planShards: ${alone.length} alone suites do not fit ${count} shards at ${SHARD_PLAN_LIMITS.alonePerShardMax} each`);
  }
  const longestApart = alone.slice(0, 2).map((entry) => entry.file);
  const phaseOneWork = Array.from({ length: count }, () => 0);
  const aloneMs = Array.from({ length: count }, () => 0);
  const aloneCounts = Array.from({ length: count }, () => 0);
  const modeled = Array.from({ length: count }, () => 0);
  const shards = new Map<string, number>();
  for (const entry of known) {
    // Only the two longest alone suites are separated; applying the rule to every alone suite would
    // forbid shards the cap needs and can leave a suite with nowhere to go.
    const other = longestApart.includes(entry.file) ? longestApart.find((file) => file !== entry.file) : undefined;
    const otherShard = other === undefined ? undefined : shards.get(other);
    let best: number | undefined;
    let bestModeled = Number.POSITIVE_INFINITY;
    for (let index = 0; index < count; index += 1) {
      const aloneCount = aloneCounts[index] ?? 0;
      if (entry.alone && aloneCount >= SHARD_PLAN_LIMITS.alonePerShardMax) {
        continue;
      }
      if (entry.alone && otherShard !== undefined && index + 1 === otherShard) {
        continue;
      }
      const projected = (modeled[index] ?? 0) + (entry.alone ? entry.durationMs : entry.durationMs / jobs);
      if (projected < bestModeled) {
        best = index;
        bestModeled = projected;
      }
    }
    if (best === undefined) {
      throw new Error(`planShards: no shard can take ${entry.file}`);
    }
    shards.set(entry.file, best + 1);
    phaseOneWork[best] = (phaseOneWork[best] ?? 0) + (entry.alone ? 0 : entry.durationMs);
    if (entry.alone) {
      aloneMs[best] = (aloneMs[best] ?? 0) + entry.durationMs;
      aloneCounts[best] = (aloneCounts[best] ?? 0) + 1;
    }
    modeled[best] = (phaseOneWork[best] ?? 0) / jobs + (aloneMs[best] ?? 0);
  }
  return {
    schema: SHARD_PLAN_SCHEMA,
    measuredAt,
    platform,
    count,
    jobs,
    durations: new Map(known.map((entry) => [entry.file, entry.durationMs])),
    shards,
  };
}

/** The acceptance numbers for a plan: modeled shard times, the imbalance, and the alone tail. */
export function judgeShardPlan(plan: ShardPlan, aloneFiles: ReadonlySet<string>): ShardPlanVerdict {
  const phaseOneWork = Array.from({ length: plan.count }, () => 0);
  const aloneMs = Array.from({ length: plan.count }, () => 0);
  const aloneCounts = Array.from({ length: plan.count }, () => 0);
  for (const [file, shard] of plan.shards) {
    const durationMs = plan.durations.get(file) ?? 0;
    const index = shard - 1;
    if (aloneFiles.has(file)) {
      aloneMs[index] = (aloneMs[index] ?? 0) + durationMs;
      aloneCounts[index] = (aloneCounts[index] ?? 0) + 1;
    } else {
      phaseOneWork[index] = (phaseOneWork[index] ?? 0) + durationMs;
    }
  }
  const modeledMs = phaseOneWork.map((work, index) => work / plan.jobs + (aloneMs[index] ?? 0));
  const total = modeledMs.reduce((sum, value) => sum + value, 0);
  const meanMs = total / plan.count;
  const slowestMs = Math.max(...modeledMs);
  const imbalancePercent = meanMs === 0 ? 0 : ((slowestMs - meanMs) / meanMs) * 100;
  const problems: string[] = [];
  if (imbalancePercent > SHARD_PLAN_LIMITS.imbalancePercentMax) {
    problems.push(
      `slowest shard ${Math.round(slowestMs)} ms is ${imbalancePercent.toFixed(1)}% over the ${Math.round(meanMs)} ms mean (limit ${SHARD_PLAN_LIMITS.imbalancePercentMax}%)`,
    );
  }
  for (const [index, count] of aloneCounts.entries()) {
    if (count > SHARD_PLAN_LIMITS.alonePerShardMax) {
      problems.push(`shard ${index + 1} holds ${count} alone suites (limit ${SHARD_PLAN_LIMITS.alonePerShardMax})`);
    }
  }
  const longest = [...plan.durations.keys()]
    .filter((file) => aloneFiles.has(file))
    .sort((left, right) => (plan.durations.get(right) ?? 0) - (plan.durations.get(left) ?? 0) || (left < right ? -1 : 1))
    .slice(0, 2);
  if (longest.length === 2) {
    const first = longest[0];
    const second = longest[1];
    if (first !== undefined && second !== undefined && plan.shards.get(first) === plan.shards.get(second)) {
      problems.push(`the two longest alone suites are both in shard ${plan.shards.get(first)}`);
    }
  }
  return { modeledMs, meanMs, slowestMs, imbalancePercent, aloneCounts, problems };
}

const SHARD_COUNT = 4;

/** The generator: one full run's report to a checked-in plan. Deliberate, never part of a gate. */
function main(argumentsList: readonly string[]): void {
  const reportPaths = argumentsList.filter((argument) => argument.startsWith('--report=')).map((argument) => argument.slice('--report='.length));
  if (reportPaths.length === 0 || reportPaths.some((reportPath) => reportPath.trim().length === 0)) {
    console.error('shardPlan: --report=<path> names a gate report to read; repeat it for a sharded run');
    process.exit(1);
  }
  const jobs = Number(argumentsList.find((argument) => argument.startsWith('--jobs='))?.slice('--jobs='.length) ?? SHARD_COUNT);
  if (!Number.isSafeInteger(jobs) || jobs < 1 || jobs > SHARD_PLAN_LIMITS.jobsPerShardMax) {
    console.error(`shardPlan: --jobs takes 1 to ${SHARD_PLAN_LIMITS.jobsPerShardMax}`);
    process.exit(1);
  }
  const measured = new Map<string, number>();
  let finishedAt = '';
  let tree: string | undefined;
  for (const reportPath of reportPaths) {
    const outcome = parseGateReportText(fs.readFileSync(reportPath, 'utf8'));
    if (outcome.kind === 'invalid') {
      console.error(`shardPlan: ${reportPath} is not a gate report:\n  ${outcome.problems.join('\n  ')}`);
      process.exit(1);
    }
    if (tree !== undefined && outcome.report.tree !== tree) {
      console.error(`shardPlan: ${reportPath} is from tree ${outcome.report.tree}, not ${tree}`);
      process.exit(1);
    }
    tree = outcome.report.tree;
    if (outcome.report.finishedAt > finishedAt) {
      finishedAt = outcome.report.finishedAt;
    }
    for (const stage of outcome.report.suites) {
      if (stage.status !== 'skipped') {
        measured.set(stage.name, stage.durationMs);
      }
    }
  }
  const root = repositoryRoot();
  const suites = suitesFor(discoverTestFiles(root));
  const suiteNames = new Set(suites.map((suite) => suite.name));
  const durations = new Map<string, number>();
  for (const suite of suites) {
    const durationMs = measured.get(suite.name);
    if (durationMs !== undefined) {
      durations.set(suite.file, durationMs);
    }
  }
  const unmatched = [...measured.keys()].filter((name) => !suiteNames.has(name)).length;
  const alone = new Set(suites.filter((suite) => suite.options.phase === 'alone').map((suite) => suite.file));
  const plan = planShards({
    suites,
    durations,
    count: SHARD_COUNT,
    jobs,
    measuredAt: finishedAt,
    platform: `${process.platform}-${process.arch}`,
  });
  const verdict = judgeShardPlan(plan, alone);
  console.log(`[shards] ${durations.size}/${suites.length} suites measured; ${unmatched} report entries matched no suite; ${alone.size} alone`);
  console.log(
    `[shards] modeled: ${verdict.modeledMs.map((ms, index) => `${index + 1}=${(ms / 1000).toFixed(1)}s`).join(' ')}; mean ${(verdict.meanMs / 1000).toFixed(1)}s, slowest ${(verdict.slowestMs / 1000).toFixed(1)}s (${verdict.imbalancePercent.toFixed(1)}%)`,
  );
  if (verdict.problems.length > 0) {
    for (const problem of verdict.problems) {
      console.error(`[shards] ${problem}`);
    }
    process.exit(1);
  }
  console.log(
    `[shards] within ${SHARD_PLAN_LIMITS.imbalancePercentMax}% of the mean; at most ${SHARD_PLAN_LIMITS.alonePerShardMax} alone suites per shard; the two longest apart`,
  );
  if (!argumentsList.includes('--write')) {
    console.log('[shards] no --write: the plan was not changed');
    return;
  }
  const file = path.join(root, 'scripts', 'gate', 'shardPlan.json');
  fs.writeFileSync(file, serializeShardPlan(plan));
  console.log(`[shards] wrote ${file}`);
}

// The built file is the generator; importing it gives the pure functions and no side effect.
if (require.main === module) {
  main(process.argv.slice(2));
}

export function serializeShardPlan(plan: ShardPlan): string {
  const durations: Record<string, number> = {};
  const shards: Record<string, number> = {};
  for (const file of [...plan.durations.keys()].sort()) {
    durations[file] = plan.durations.get(file) ?? 0;
  }
  for (const file of [...plan.shards.keys()].sort()) {
    shards[file] = plan.shards.get(file) ?? 1;
  }
  const text = `${JSON.stringify({ schema: plan.schema, measuredAt: plan.measuredAt, platform: plan.platform, count: plan.count, jobs: plan.jobs, durations, shards }, undefined, 2)}\n`;
  if (Buffer.byteLength(text, 'utf8') > SHARD_PLAN_LIMITS.planBytesMax) {
    throw new Error(`serializeShardPlan: ${Buffer.byteLength(text, 'utf8')} bytes exceeds the ${SHARD_PLAN_LIMITS.planBytesMax} limit`);
  }
  return text;
}

function readDurations(input: unknown, problems: string[]): ReadonlyMap<string, number> {
  const durations = new Map<string, number>();
  if (!isRecord(input)) {
    problems.push('shard plan.durations: expected an object');
    return durations;
  }
  const entries = Object.entries(input);
  if (entries.length > SHARD_PLAN_LIMITS.suitesMax) {
    problems.push(`shard plan.durations: ${entries.length} entries exceeds the ${SHARD_PLAN_LIMITS.suitesMax} limit`);
    return durations;
  }
  for (const [file, value] of entries) {
    if (file.length === 0 || file.length > SHARD_PLAN_LIMITS.fileCharsMax || file.startsWith('/')) {
      problems.push(`shard plan.durations["${file}"]: expected a repository path of at most ${SHARD_PLAN_LIMITS.fileCharsMax} characters`);
      continue;
    }
    const durationMs = readInteger(value, `shard plan.durations["${file}"]`, problems, 0, SHARD_PLAN_LIMITS.durationMsMax);
    if (durationMs !== undefined) {
      durations.set(file, durationMs);
    }
  }
  if (durations.size === 0) {
    problems.push('shard plan.durations: expected at least one measured suite');
  }
  return durations;
}

function readShards(input: unknown, count: number | undefined, durations: ReadonlyMap<string, number>, problems: string[]): ReadonlyMap<string, number> {
  const shards = new Map<string, number>();
  if (!isRecord(input)) {
    problems.push('shard plan.shards: expected an object');
    return shards;
  }
  const entries = Object.entries(input);
  if (entries.length > SHARD_PLAN_LIMITS.suitesMax) {
    problems.push(`shard plan.shards: ${entries.length} entries exceeds the ${SHARD_PLAN_LIMITS.suitesMax} limit`);
    return shards;
  }
  for (const [file, value] of entries) {
    if (!durations.has(file)) {
      problems.push(`shard plan.shards["${file}"]: has no duration`);
      continue;
    }
    const shard = count === undefined ? undefined : readInteger(value, `shard plan.shards["${file}"]`, problems, 1, count);
    if (shard !== undefined) {
      shards.set(file, shard);
    }
  }
  for (const file of durations.keys()) {
    if (!shards.has(file)) {
      problems.push(`shard plan.shards["${file}"]: a measured suite has no shard`);
    }
  }
  return shards;
}

function readText(input: unknown, where: string, problems: string[], charsMax: number): string | undefined {
  if (typeof input !== 'string' || input.trim().length === 0) {
    problems.push(`${where}: expected a non-empty string`);
    return undefined;
  }
  if (input.length > charsMax) {
    problems.push(`${where}: exceeds ${charsMax} characters`);
    return undefined;
  }
  return input;
}

function readTimestamp(input: unknown, where: string, problems: string[]): string | undefined {
  if (typeof input !== 'string' || !TIMESTAMP.test(input)) {
    problems.push(`${where}: expected an ISO 8601 UTC timestamp with milliseconds`);
    return undefined;
  }
  return input;
}

function readInteger(input: unknown, where: string, problems: string[], min: number, max: number): number | undefined {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) {
    problems.push(`${where}: expected an integer from ${min} to ${max}`);
    return undefined;
  }
  return input;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}
