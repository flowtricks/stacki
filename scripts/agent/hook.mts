// Hooks for Claude Code and Codex, which share one protocol shape: a JSON
// payload on stdin, a decision on stdout or exit code 2 with feedback on
// stderr. Configured in .claude/settings.json and .codex/hooks.json:
//
//   node scripts/agent/claude.mts pre-tool|post-tool|stop
//   node scripts/agent/codex.mts pre-tool|post-tool|stop
//
// pre-tool   refuses commands that skip the gates and asks before edits to the
//            files that define them (core.mts), and snapshots those files (guardState.mts).
// post-tool  formats and checks the files the edit touched (checks.mts), and reports
//            gate files changed outside the call's declared paths. Observe only (A0a).
// stop       checks everything changed since HEAD; a failure sends the agent
//            back to work, at most POLICY_LIMITS.stopContinuationsMax times.
//
// A payload this script cannot parse fails loudly (exit 2): a silent pass
// would turn a harness upgrade into a gate that quietly checks nothing.

import fs from 'node:fs';
import path from 'node:path';
import { assert } from '../policy/assert.mts';
import { checkChanged, checkFiles, repositoryRoot, type CheckOutcome } from '../policy/checks.mts';
import { POLICY_LIMITS } from '../policy/limits.mts';
import { parseHookPayload, type HookPayload } from './payload.mts';
import {
  commandVerdict,
  editStat,
  guardedAsk,
  isGuardedPath,
  patchPaths,
  patchStats,
  pathVerdict,
  repositoryPath,
  type ChangedFile,
  type EditStat,
  type Verdict,
} from './core.mts';
import { changedGuarded, guardReport, rememberGuardSnapshot, snapshotGuarded, takeGuardSnapshot } from './guardState.mts';
import { clearStopState, decideStop, readStopState, reportDigest, writeStopState } from './stopState.mts';

export type Harness = 'claude' | 'codex';
const EVENTS = ['pre-tool', 'post-tool', 'stop'] as const;

// The exit code both harnesses read as "blocked; show stderr to the model".
const EXIT_FEEDBACK = 2;
// A human who starts the agent with this set has approved edits to the gate
// files for that session. The agent cannot set it: hooks run in the harness's
// environment, not in the agent's shell.
const POLICY_EDIT_APPROVAL = 'STACKI_ALLOW_POLICY_EDITS';

// Runs one hook event for one harness; the entry points claude.mts and
// codex.mts name the harness, so the configured commands stay short.
export function runHook(harness: Harness, argumentsList: readonly string[]): number {
  const event = EVENTS.find((candidate) => candidate === argumentsList[0]);
  assert(event !== undefined, 'hook: event must be pre-tool, post-tool, or stop');
  const raw = fs.readFileSync(0, 'utf8');
  const parsed = parseHookPayload(raw, event);
  if (!parsed.ok) {
    process.stderr.write(`stacki hook: ${parsed.error}\n`);
    return EXIT_FEEDBACK;
  }
  const root = repositoryRoot();
  switch (event) {
    case 'pre-tool':
      return preTool(root, harness, parsed.value);
    case 'post-tool':
      return postTool(root, parsed.value);
    case 'stop':
      return stop(root, parsed.value);
    default: {
      const unreachable: never = event;
      return unreachable;
    }
  }
}

function preTool(root: string, harness: Harness, payload: HookPayload): number {
  // Before the tool runs: what the gate files look like now (guardState.mts).
  guardStep('record', () => rememberGuardSnapshot(root, payload.sessionId, payload.callId, snapshotGuarded(root)));
  const verdict = toolVerdict(root, payload);
  if (verdict.kind === 'allow') {
    return 0;
  }
  const decision = verdict.kind === 'ask' && harness === 'claude' ? 'ask' : 'deny';
  const reason = verdict.kind === 'ask' && decision === 'deny' ? `${verdict.reason} Ask your human to make or approve this change.` : verdict.reason;
  const output = {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: decision,
      permissionDecisionReason: reason,
    },
  };
  process.stdout.write(`${JSON.stringify(output)}\n`);
  return 0;
}

// The strictest verdict across what the call runs and what it edits. A call
// that changes gate files asks once, naming every one and the size of its
// change, so the human approves a diff rather than a file name (D2-D).
function toolVerdict(root: string, payload: HookPayload): Verdict {
  const command = payload.command === undefined ? undefined : commandVerdict(payload.command, root);
  if (command?.kind === 'deny') {
    return command;
  }
  const changes = promptChanges(root, payload);
  for (const change of changes) {
    const verdict = pathVerdict(change.file);
    if (verdict.kind === 'deny') {
      return verdict;
    }
  }
  const asked = command?.kind === 'ask' ? command : guardedAsk(changes);
  if (asked.kind === 'allow') {
    return asked;
  }
  return process.env[POLICY_EDIT_APPROVAL] === '1' ? { kind: 'allow' } : asked;
}

// The gate files this call declares, with the size of each change when the
// input says it. Only declared guard files are read; a shell command declares
// none, and its ask names the file it would write instead.
function promptChanges(root: string, payload: HookPayload): readonly ChangedFile[] {
  const files = editedFiles(root, payload).filter((file) => isGuardedPath(file));
  assert(files.length <= POLICY_LIMITS.guardedFilesMax, 'promptChanges: the guarded file limit is exceeded');
  // A patch carries one change per file; an edit tool names its files directly.
  const patch = new Map<string, EditStat>();
  if (payload.paths.length === 0) {
    for (const stat of patchStats(payload.toolInput)) {
      const file = repositoryPath(root, payload.cwd ?? root, stat.file);
      if (file !== undefined && !stat.deleted) {
        patch.set(file, { added: stat.added, removed: stat.removed });
      }
    }
  }
  return files.map((file) => {
    const fromPatch = patch.get(file);
    if (fromPatch !== undefined) {
      return { file, stat: fromPatch };
    }
    return { file, stat: editStat(payload.toolInput, currentContent(root, file)) };
  });
}

function currentContent(root: string, file: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch (error: unknown) {
    if (isMissingFile(error)) {
      return undefined;
    }
    throw error;
  }
}

function isMissingFile(error: unknown): boolean {
  return typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 'ENOENT';
}

function postTool(root: string, payload: HookPayload): number {
  const files = editedFiles(root, payload);
  // The real check runs first, so a guard failure cannot suppress a finding.
  const findings = files.length === 0 ? undefined : checkFiles(root, files, { format: 'write', eslint: 'skip' });
  // Observe mode (dx-plan.md A0a): a gate file changed by a call that did not
  // declare it is printed, never blocked.
  let changes: readonly string[] = [];
  guardStep('compare', () => {
    const before = takeGuardSnapshot(root, payload.sessionId, payload.callId);
    changes = before === undefined ? [] : changedGuarded(before, snapshotGuarded(root), files);
  });
  if (changes.length > 0) {
    process.stdout.write(`${guardReport(changes)}\n`);
  }
  if (findings === undefined) {
    return 0;
  }
  return report(findings, 'The edit left findings:');
}

// The guard is a report, not a gate: in observe mode a repository git failure
// must not block a tool call. It says so on stderr, so a silently disabled
// guard is visible; A0b turns this into a refusal.
function guardStep(step: string, run: () => void): void {
  try {
    run();
  } catch (error: unknown) {
    process.stderr.write(`stacki: the outcome guard could not ${step} gate files: ${String(error)}\n`);
  }
}

function stop(root: string, payload: HookPayload): number {
  const outcome = checkChanged(root);
  if (outcome.kind === 'pass') {
    clearStopState(root, payload.sessionId);
    return 0;
  }
  const limit = POLICY_LIMITS.stopContinuationsMax;
  const state = readStopState(root, payload.sessionId);
  const decision = decideStop(state, reportDigest(outcome.report), limit);
  writeStopState(root, payload.sessionId, decision.next);
  switch (decision.kind) {
    case 'refuse': {
      const heading = 'The changes do not pass the repository checks yet ' + `(attempt ${decision.attempt} of ${limit}). Fix these, then finish:`;
      return report(outcome, heading);
    }
    case 'release': {
      // Out of attempts for these findings: let the session end, and say so.
      const message =
        `stacki: stopped with failing checks after ${limit} attempts. Run ` + '`npm run check:changed` to see them; CI will fail until they are fixed.';
      process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
      return 0;
    }
    case 'already-released':
      return 0;
    default: {
      const unreachable: never = decision;
      return unreachable;
    }
  }
}

function report(outcome: CheckOutcome, heading: string): number {
  if (outcome.kind === 'pass') {
    return 0;
  }
  const text = `${heading}\n\n${outcome.report}`;
  const limit = POLICY_LIMITS.feedbackCharsMax;
  const shown = text.length <= limit ? text : `${text.slice(0, limit)}\n… (truncated)`;
  process.stderr.write(`${shown}\n`);
  return EXIT_FEEDBACK;
}

// Repository-relative paths of the files a tool call writes.
function editedFiles(root: string, payload: HookPayload): readonly string[] {
  const candidates = [...payload.paths, ...patchPaths(payload.toolInput)];
  const files = candidates.map((file) => repositoryPath(root, payload.cwd ?? root, file)).filter((file) => file !== undefined);
  return [...new Set(files)];
}
