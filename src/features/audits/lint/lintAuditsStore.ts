// The lint audits' state, outside React so the panel, Settings and the runner read one value (as auditStore.ts does for
// Stacki's own checks): the project's tools as main last reported them (setup, audits, recommended) and each tool's
// newest run. The runner (useLintAuditRunner.ts) and the change flows (lintChanges.ts) are its writers.
import { useSyncExternalStore } from 'react';
import { assert } from '../../../../shared/core/assert';
import {
  LINT_TOOLS,
  type LintAuditsStatus,
  type LintError,
  type LintFinding,
  type LintSilence,
  type LintTool,
  type LintToolStatus,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';

/** What main last said about the project's tools. */
export type LintStatusState =
  { readonly kind: 'loading' } | { readonly kind: 'error'; readonly error: LintError } | { readonly kind: 'ready'; readonly status: LintAuditsStatus };

/** One tool's newest run: its findings stay in view while the next one runs, and after one that failed. */
export interface LintToolRunState {
  readonly running: boolean;
  /** The findings of the last run that finished; empty before the first. */
  readonly findings: readonly LintFinding[];
  /** The disable comments the last run's files hold for the tool (lintSilences.ts); empty before the first. */
  readonly silences: readonly LintSilence[];
  /** When the last run finished (ms since the epoch); undefined before the first. */
  readonly finishedAt: number | undefined;
  /** Why the last run did not finish; undefined when it did. */
  readonly problem: LintError | undefined;
}

export interface LintAuditsState {
  readonly projectPath: string | undefined;
  readonly status: LintStatusState;
  readonly runs: Readonly<Record<LintTool, LintToolRunState>>;
}

const IDLE_RUN: LintToolRunState = { running: false, findings: [], silences: [], finishedAt: undefined, problem: undefined };

function idleRuns(): Readonly<Record<LintTool, LintToolRunState>> {
  return { eslint: IDLE_RUN, oxlint: IDLE_RUN, stylelint: IDLE_RUN, lighthouse: IDLE_RUN };
}

const INITIAL: LintAuditsState = { projectPath: undefined, status: { kind: 'loading' }, runs: idleRuns() };
let state: LintAuditsState = INITIAL;
// The project whose first Lighthouse CI run has started: a new project (resetLintAuditsState) has not had one.
let lighthouseStartedFor: string | undefined;
const listeners = new Set<() => void>();

export function lintAuditsState(): LintAuditsState {
  return state;
}

/** Replaces the state with `update(state)` and tells every reader. */
export function updateLintAuditsState(update: (current: LintAuditsState) => LintAuditsState): void {
  const next = update(state);
  if (next === state) {
    return;
  }
  state = next;
  for (const listener of [...listeners]) {
    listener();
  }
}

/** A new project starts with its tools still to read and no runs. */
export function resetLintAuditsState(projectPath: string): void {
  assert(projectPath.length > 0, 'resetLintAuditsState: a project has a path');
  lighthouseStartedFor = undefined;
  updateLintAuditsState(() => ({ projectPath, status: { kind: 'loading' }, runs: idleRuns() }));
}

/**
 * Whether this is the project's first Lighthouse CI run, claimed by the caller that starts it: true once per project
 * until the next project opens, so Stop, a failed run or reopening the panel never starts another by itself.
 */
export function claimFirstLighthouseRun(projectPath: string): boolean {
  assert(state.projectPath === projectPath, 'claimFirstLighthouseRun: the store holds this project');
  if (lighthouseStartedFor === projectPath) {
    return false;
  }
  lighthouseStartedFor = projectPath;
  return true;
}

/**
 * A newer status from main (a change made in Stacki, its Undo, or a config edited on disk). Findings of a rule that was
 * on and now is off or gone leave at once, before the tool runs again: Lighthouse CI does not rerun by itself, and a
 * whole-project lint can take a while. Only rules that changed are dropped; a finding no audit lists (a file the tool
 * could not read) stays until the next run.
 */
export function takeLintStatus(status: LintAuditsStatus): void {
  updateLintAuditsState((current) => {
    const before = current.status.kind === 'ready' ? current.status.status : undefined;
    const runs = before === undefined ? current.runs : prunedRuns(current.runs, before, status);
    return { ...current, status: { kind: 'ready', status }, runs };
  });
}

/** Each tool's findings without those of rules `after` turned off or removed; a tool with none dropped keeps its state. */
export function prunedRuns(
  runs: Readonly<Record<LintTool, LintToolRunState>>,
  before: LintAuditsStatus,
  after: LintAuditsStatus,
): Readonly<Record<LintTool, LintToolRunState>> {
  const next: Record<LintTool, LintToolRunState> = { ...runs };
  for (const tool of LINT_TOOLS) {
    const stopped = stoppedRules(before, after, tool);
    if (stopped.size > 0) {
      const run = runs[tool];
      const findings = run.findings.filter((finding) => !stopped.has(finding.ruleId));
      assert(findings.length <= run.findings.length, 'prunedRuns: never adds a finding');
      if (findings.length < run.findings.length) {
        next[tool] = { ...run, findings };
      }
    }
  }
  return next;
}

/** The tool's rules that were on in `before` and are off, or not listed, in `after`. */
function stoppedRules(before: LintAuditsStatus, after: LintAuditsStatus, tool: LintTool): ReadonlySet<string> {
  const now = new Map((after.tools.find((entry) => entry.tool === tool)?.audits ?? []).map((audit) => [audit.ruleId, audit.enabled]));
  const stopped = new Set<string>();
  for (const audit of before.tools.find((entry) => entry.tool === tool)?.audits ?? []) {
    if (audit.enabled) {
      if (now.get(audit.ruleId) !== true) {
        stopped.add(audit.ruleId);
      }
    }
  }
  return stopped;
}

/** One tool's run state changed by `change`. */
export function updateLintRun(tool: LintTool, change: (current: LintToolRunState) => LintToolRunState): void {
  updateLintAuditsState((current) => ({ ...current, runs: { ...current.runs, [tool]: change(current.runs[tool]) } }));
}

export function subscribeLintAuditsState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLintAuditsState(): LintAuditsState {
  return useSyncExternalStore(subscribeLintAuditsState, lintAuditsState, lintAuditsState);
}

/** The tool's status as main last reported it; undefined while it loads or after a failed read. */
export function lintToolStatus(current: Pick<LintAuditsState, 'status'>, tool: LintTool): LintToolStatus | undefined {
  return current.status.kind === 'ready' ? current.status.status.tools.find((entry) => entry.tool === tool) : undefined;
}

/**
 * Whether Settings gives the tool a tab: every tool main reports. Before the status is read, the tools offered in every
 * project; Oxlint only once main says the project offers it (a Vite project, or one that already has it).
 */
export function offeredLintTool(current: Pick<LintAuditsState, 'status'>, tool: LintTool): boolean {
  if (current.status.kind === 'ready') {
    return current.status.status.tools.some((entry) => entry.tool === tool);
  }
  return tool !== 'oxlint';
}

/** Every silence of every tool's last run, in the tools' order. */
export function allLintSilences(current: Pick<LintAuditsState, 'runs'>): readonly LintSilence[] {
  return LINT_TOOLS.flatMap((tool) => current.runs[tool].silences);
}

/** Every finding of every tool's last run, in the tools' order. */
export function allLintFindings(current: Pick<LintAuditsState, 'runs'>): readonly LintFinding[] {
  return LINT_TOOLS.flatMap((tool) => current.runs[tool].findings);
}
