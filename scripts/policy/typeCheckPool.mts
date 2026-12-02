#!/usr/bin/env node
// The type programs, three at a time (dx-plan.md A2). The gate needs a
// synchronous answer for a stop, so `runTypeCheck` starts this script through
// runChild; inside, the compilers run as concurrent children. Three is the
// bound: the root program is the largest, and its peak memory is paid three
// times rather than seven. The first failure stops the rest, and its output is
// the only diagnostics printed.
//
// A program that cannot start or exceeds its time budget is a failure with the
// reason, never a silent pass.

import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assert } from './assert.mts';
import { POLICY_LIMITS } from './limits.mts';
import { TYPE_PROJECTS } from './typeProjects.mts';

export interface PoolResult<Result> {
  readonly results: readonly Result[];
  // The first result isFailure accepted; no item started after it.
  readonly failure: Result | undefined;
}

// Runs up to `concurrency` items at once; once a result is a failure, no new
// item starts. Kept separate from the compiler so the scheduling is tested
// without seven tsc programs.
export async function runPool<Item, Result>(
  items: readonly Item[],
  concurrency: number,
  run: (item: Item) => Promise<Result>,
  isFailure: (result: Result) => boolean,
): Promise<PoolResult<Result>> {
  assert(items.length > 0, 'runPool: there is work to do');
  assert(concurrency > 0, 'runPool: the concurrency is positive');
  assert(concurrency <= POLICY_LIMITS.typeCheckConcurrency, 'runPool: the concurrency is bounded');
  const results: Result[] = [];
  let failure: Result | undefined;
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    // `next` only grows, so the item count bounds the loop.
    while (failure === undefined && next < items.length) {
      const item = items[next];
      next += 1;
      assert(item !== undefined, 'runPool: the index is within the items');
      const result = await run(item);
      results.push(result);
      if (failure === undefined && isFailure(result)) {
        failure = result;
      }
    }
  });
  await Promise.all(workers);
  return { results, failure };
}

interface ProjectOutcome {
  readonly project: string;
  readonly status: number;
  readonly output: string;
  readonly timedOut: boolean;
}

const CHILD_STATUS_UNAVAILABLE = -1;
const live = new Set<ChildProcess>();

async function main(root: string): Promise<number> {
  assert(path.isAbsolute(root), 'typeCheckPool: the root is absolute');
  const compiler = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(compiler)) {
    process.stderr.write(`typeCheckPool: TypeScript is not installed (${compiler} is missing).\n`);
    return 1;
  }
  const cache = path.join(root, 'node_modules', '.cache', 'tsc');
  fs.mkdirSync(cache, { recursive: true });
  const pooled = await runPool(
    TYPE_PROJECTS,
    POLICY_LIMITS.typeCheckConcurrency,
    (project) => runProject(root, project, compiler, cache),
    (outcome) => outcome.status !== 0,
  );
  const failure = pooled.failure;
  if (failure === undefined) {
    return 0;
  }
  const output = failure.output.trim().length === 0 ? `typeCheckPool: ${failure.project} failed without output.` : failure.output;
  process.stdout.write(output.endsWith('\n') ? output : `${output}\n`);
  if (failure.timedOut) {
    process.stderr.write(`typeCheckPool: ${failure.project} exceeded ${POLICY_LIMITS.childTimeoutMsMax} ms and was stopped.\n`);
  }
  return 1;
}

function runProject(root: string, project: string, compiler: string, cache: string): Promise<ProjectOutcome> {
  const cacheName = project.replaceAll('/', '-').replace('.json', '.tsbuildinfo');
  const argumentsList = [compiler, '--project', project, '--noEmit', '--incremental', '--tsBuildInfoFile', path.join(cache, cacheName)];
  const child = spawn(process.execPath, argumentsList, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  live.add(child);
  const chunks: Buffer[] = [];
  let bytes = 0;
  let truncated = false;
  let timedOut = false;
  const collect = (chunk: Buffer): void => {
    if (bytes >= POLICY_LIMITS.childOutputBytesMax) {
      truncated = true;
      return;
    }
    chunks.push(chunk);
    bytes += chunk.length;
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill('SIGKILL');
  }, POLICY_LIMITS.childTimeoutMsMax);
  return new Promise((resolve) => {
    const finish = (status: number): void => {
      clearTimeout(timer);
      live.delete(child);
      const collected = Buffer.concat(chunks).toString('utf8');
      const cutoff = truncated ? `\n… ${project}: output truncated at ${POLICY_LIMITS.childOutputBytesMax} bytes.\n` : '';
      if (status !== 0) {
        // First failure wins: stop the programs that are still running.
        for (const other of live) {
          other.kill('SIGKILL');
        }
      }
      resolve({ project, status, output: collected + cutoff, timedOut });
    };
    child.on('error', (error: Error) => {
      chunks.push(Buffer.from(`typeCheckPool: ${project}: ${error.message}\n`));
      finish(CHILD_STATUS_UNAVAILABLE);
    });
    child.on('close', (code) => {
      finish(code ?? CHILD_STATUS_UNAVAILABLE);
    });
  });
}

// Run only as a script: the pool's scheduling is imported by its test.
function isEntry(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && path.resolve(entry) === path.resolve(import.meta.dirname, 'typeCheckPool.mts');
}

if (isEntry()) {
  process.exitCode = await main(process.cwd());
}
