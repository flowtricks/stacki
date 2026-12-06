// Never two runs of one tool at once in one project (docs/lint-audits.md, "Running the tools"), the way the Audits
// panel's own runner works (useAuditRunner): a new run stops the one before it, and an answer that arrives for a run
// that is no longer the newest is dropped, so a late, older report can never replace a newer one. The run ids only grow.
import { assert } from '../../../shared/core/assert';

interface ActiveRun {
  readonly runId: number;
  readonly controller: AbortController;
}

export class LintRunCoordinator {
  private nextRunId = 1;
  // One entry per project and tool that has a run in flight; an entry leaves when its run finishes or is replaced.
  private readonly active = new Map<string, ActiveRun>();

  /** Starts a run for `key`, stopping the one in flight. */
  start(key: string): { readonly runId: number; readonly signal: AbortSignal } {
    this.active.get(key)?.controller.abort();
    const runId = this.nextRunId;
    this.nextRunId += 1;
    const controller = new AbortController();
    this.active.set(key, { runId, controller });
    return { runId, signal: controller.signal };
  }

  /** Whether `runId` is still the newest run for `key`: only then is its answer given to the panel. */
  isCurrent(key: string, runId: number): boolean {
    return this.active.get(key)?.runId === runId;
  }

  /** Ends `runId`; a run that was replaced leaves the newer one in place. */
  finish(key: string, runId: number): void {
    assert(runId < this.nextRunId, 'LintRunCoordinator: a run that finishes was started');
    if (this.isCurrent(key, runId)) {
      this.active.delete(key);
    }
  }

  /** Stops the run in flight for `key`; false when there was none. */
  cancel(key: string): boolean {
    const run = this.active.get(key);
    if (run === undefined) {
      return false;
    }
    run.controller.abort();
    this.active.delete(key);
    return true;
  }
}
