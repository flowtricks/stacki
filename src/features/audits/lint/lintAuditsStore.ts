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

const IDLE_RUN: LintToolRunState = { running: false, findings: [], finishedAt: undefined, problem: undefined };

function idleRuns(): Readonly<Record<LintTool, LintToolRunState>> {
  return { eslint: IDLE_RUN, oxlint: IDLE_RUN, stylelint: IDLE_RUN, lighthouse: IDLE_RUN };
}

const INITIAL: LintAuditsState = { projectPath: undefined, status: { kind: 'loading' }, runs: idleRuns() };
let state: LintAuditsState = INITIAL;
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
  updateLintAuditsState(() => ({ projectPath, status: { kind: 'loading' }, runs: idleRuns() }));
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

/** Every finding of every tool's last run, in the tools' order. */
export function allLintFindings(current: Pick<LintAuditsState, 'runs'>): readonly LintFinding[] {
  return LINT_TOOLS.flatMap((tool) => current.runs[tool].findings);
}
