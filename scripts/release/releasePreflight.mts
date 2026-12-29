#!/usr/bin/env node
// Usage:
//
//   npm run release:preflight
//
// What release:ship needs from this machine before it bumps or tags: proof that origin/main's code
// passed the full gate here. Since 1.4.25 the full suite no longer runs on GitHub for every push
// (check.yml is the static checks and the Windows risk set); it runs locally, in the pre-push hook,
// and this command. It
//
//   1. fetches origin/main and refuses unless this checkout is exactly it, with no changed or
//      untracked files (the gate builds the working tree, and its marker names that tree);
//   2. runs the Windows risk scan (windowsRiskScan.mts), the static check for the Windows-only
//      patterns that failed 1.4.24 on GitHub after a green local gate;
//   3. runs the full gate (`npm test`), unless this tree already has a marker from an earlier pass
//      (the pre-push gate writes one), and checks the marker is there afterwards;
//   4. says whether npm has a newer major of a package on the tested list than Stacki has been tested with
//      (testedMajors.mts): a warning only, never a reason to stop, and one line without a network;
//   5. says whether the AI panel's pinned adapters and minimum CLI versions trail the latest models
//      (agentPins.mts): a warning only, never a reason to stop, and one line without a network;
//   6. ends with one line: `PREFLIGHT GREEN` and the next command, or `PREFLIGHT RED` and why.
//
// It writes nothing outside .git/stacki-gate (the gate's markers), dist/ and the gate's own output.

import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { proveLocalGate, systemLocalGateProbe } from './localGate.mts';
import { systemCommandRunner } from './releaseCommands.mts';
import { WINDOWS_RISK_SUITES } from './windowsRiskSuites.mts';

export const PREFLIGHT_LIMITS = {
  fetchTimeoutMs: 120_000,
  scanTimeoutMs: 300_000,
  buildTimeoutMs: 300_000,
  // The full gate measured 6.4 minutes at p50 on a developer Mac; Studio's verify alone may take 25.
  gateTimeoutMs: 45 * 60_000,
  // One small download per listed package, each with a 20-second limit of its own.
  testedMajorsTimeoutMs: 90_000,
  // A handful of small downloads, each with a 20-second limit of its own.
  agentPinsTimeoutMs: 90_000,
} as const satisfies Record<string, number>;

export type PreflightFacts = {
  readonly headSha: string;
  readonly originSha: string;
  readonly dirtyPaths: readonly string[];
};

/** Why this checkout cannot prove origin/main, or undefined when it can. Pure. */
export function checkoutProblem(facts: PreflightFacts): string | undefined {
  assert(/^[0-9a-f]{40}$/.test(facts.headSha), 'checkoutProblem: HEAD is a full SHA');
  assert(/^[0-9a-f]{40}$/.test(facts.originSha), 'checkoutProblem: origin/main is a full SHA');
  if (facts.headSha !== facts.originSha) {
    return `HEAD is ${facts.headSha.slice(0, 8)} but origin/main is ${facts.originSha.slice(0, 8)}: check out origin/main (git pull --ff-only, or push your commits first; the push runs the same gate).`;
  }
  if (facts.dirtyPaths.length > 0) {
    return `the working tree has ${facts.dirtyPaths.length} changed or untracked path(s) (${facts.dirtyPaths.slice(0, 5).join(', ')}): the gate would prove a different tree than origin/main's.`;
  }
  return undefined;
}

function run(command: string, argumentsList: readonly string[], timeoutMs: number): number {
  const environment = { ...process.env };
  // The gate's Electron probes need Electron as Electron, never as Node (AGENTS.md test rules).
  delete environment['ELECTRON_RUN_AS_NODE'];
  const result = spawnSync(command, [...argumentsList], {
    cwd: process.cwd(),
    env: environment,
    stdio: 'inherit',
    shell: false,
    timeout: timeoutMs,
    windowsHide: true,
  });
  if (result.error !== undefined) {
    console.error(`preflight: ${command} could not run: ${result.error.message}`);
    return 1;
  }
  return result.status ?? 1;
}

function text(command: string, argumentsList: readonly string[]): string | undefined {
  const result = spawnSync(command, [...argumentsList], { cwd: process.cwd(), encoding: 'utf8', shell: false, timeout: PREFLIGHT_LIMITS.fetchTimeoutMs, windowsHide: true });
  return result.status === 0 ? result.stdout : undefined;
}

function red(reason: string): number {
  console.log(`PREFLIGHT RED: ${reason}`);
  return 1;
}

/**
 * How to start npm without a shell on every platform. `npm run` sets npm_execpath to npm's own
 * script, which Node runs directly; a bare `npm` would need `npm.cmd` and a shell on Windows
 * (the bare-package-manager-spawn class windowsRiskScan.mts holds).
 */
export function npmInvocation(environment: NodeJS.ProcessEnv, nodePath: string): { readonly command: string; readonly prefix: readonly string[] } | undefined {
  const script = environment['npm_execpath'];
  if (script === undefined || !/\.c?js$/.test(script)) {
    return undefined;
  }
  return { command: nodePath, prefix: [script] };
}

function main(): number {
  const invocation = npmInvocation(process.env, process.execPath);
  if (invocation === undefined) {
    return red('run this as `npm run release:preflight`, so it can start npm without a shell.');
  }
  const npmRun = (argumentsList: readonly string[], timeoutMs: number): number => run(invocation.command, [...invocation.prefix, ...argumentsList], timeoutMs);
  if (run('git', ['fetch', '--quiet', 'origin', 'main'], PREFLIGHT_LIMITS.fetchTimeoutMs) !== 0) {
    return red('git fetch origin main failed.');
  }
  const headSha = text('git', ['rev-parse', 'HEAD'])?.trim();
  const originSha = text('git', ['rev-parse', 'origin/main'])?.trim();
  const status = text('git', ['status', '--porcelain', '--untracked-files=all']);
  if (headSha === undefined || originSha === undefined || status === undefined) {
    return red('git could not read HEAD, origin/main or the working tree.');
  }
  const problem = checkoutProblem({ headSha, originSha, dirtyPaths: status.split('\n').filter((line) => line.length > 0).map((line) => line.slice(3)) });
  if (problem !== undefined) {
    return red(problem);
  }
  console.log(`preflight: ${originSha.slice(0, 8)} is origin/main and the tree is clean.`);
  if (run(process.execPath, ['--experimental-strip-types', 'scripts/release/windowsRiskScan.mts'], PREFLIGHT_LIMITS.scanTimeoutMs) !== 0) {
    return red('the Windows risk scan found a pattern that failed on Windows in 1.4.24 (listed above). Fix it with the named helper.');
  }
  // The marker check runs the compiled gate (dist/), which a fresh clone has not built yet.
  if (npmRun(['run', '--silent', 'build:scripts'], PREFLIGHT_LIMITS.buildTimeoutMs) !== 0) {
    return red('npm run build:scripts failed.');
  }
  const probe = systemLocalGateProbe(process.cwd(), systemCommandRunner(process.env));
  const before = proveLocalGate(originSha, probe);
  if (before.kind === 'proven') {
    console.log(`preflight: the full gate already passed on this tree (${before.detail}); not running it again.`);
  } else {
    console.log(`preflight: running the full gate (npm test) on ${originSha.slice(0, 8)}; about 7 minutes.`);
    if (npmRun(['test'], PREFLIGHT_LIMITS.gateTimeoutMs) !== 0) {
      return red('the full gate failed (above). Fix it on main with a regression test, push (the push runs the gate), and run this again.');
    }
  }
  const after = proveLocalGate(originSha, probe);
  if (after.kind === 'missing') {
    return red(`the gate passed but left no marker for this tree (${after.reason}); was a file changed while it ran?`);
  }
  // Its result is not read: a newer major on npm, or a check that could not run, never stops a release.
  run(process.execPath, ['--no-warnings', '--experimental-strip-types', 'scripts/release/testedMajors.mts'], PREFLIGHT_LIMITS.testedMajorsTimeoutMs);
  // Its result is not read: a pin that trails, or a check that could not run, never stops a release.
  run(process.execPath, ['--experimental-strip-types', 'scripts/release/agentPins.mts'], PREFLIGHT_LIMITS.agentPinsTimeoutMs);
  console.log(`preflight: Check runs the Windows risk set on GitHub (${WINDOWS_RISK_SUITES.length} suites); the Candidate builds, signs, notarizes and starts the app on macOS, Windows and Linux.`);
  console.log(`PREFLIGHT GREEN: ${after.detail}. Next: npm run release:ship -- --confirm`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main();
}
