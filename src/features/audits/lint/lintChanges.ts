// How a change to a project's lint audits is made (docs/lint-audits.md, "Changing audits"): always a dry run first
// (`plan`: the files, their changed lines, what is skipped, the wiring and install plans; nothing written), shown to the
// person, then applied only as that very plan (`apply` with its digest), then a toast with Undo (`revert`). The status
// that comes back replaces the panel's (a rule turned off or removed takes its findings with it at once, Lighthouse CI's
// too), and the static tools run again so their findings follow; a Lighthouse CI audit added waits for Run or Rescan.
// Every failure is a toast in plain words; nothing is appended to a screen. A rename shows no dry run (lintRename.ts).
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import type { LintApplied, LintError, LintOperation, LintPlan, LintResult } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { dismissErrorToast, reportActionToast } from '../../../ui/errorNotices';
import { LINT_AUDITS_TRANSPORT } from './lintAuditsBridge';
import { lintAuditsState, takeLintStatus } from './lintAuditsStore';
import { lintErrorText } from './lintText';
import { clearStaleRuns, rerunStaticTools } from './useLintAuditRunner';

/** How long a toast with Undo stays before it goes by itself, as the panel's other Undo toasts. */
const UNDO_TOAST_MS = 8_000;

/** A failure turned into a value, so a thrown parse or transport error reads like any other failure. */
async function settled<T>(work: () => Promise<LintResult<T>>): Promise<LintResult<T>> {
  try {
    return await work();
  } catch (error: unknown) {
    return { ok: false, error: { code: 'failed', detail: error instanceof Error ? error.message : String(error) } };
  }
}

/** The dry run of `operation` against the status the person is looking at. */
export async function planLintChange(projectPath: string, operation: LintOperation): Promise<LintResult<LintPlan>> {
  const status = lintAuditsState().status;
  if (status.kind !== 'ready') {
    return { ok: false, error: { code: 'changed' } };
  }
  return settled(() => LINT_AUDITS_TRANSPORT.plan(projectPath, { revision: status.status.revision, operation }));
}

/** Writes exactly `plan` (with the wiring only when approved); the new status replaces the panel's. */
export async function applyLintPlan(projectPath: string, plan: LintPlan, wiring: 'approved' | undefined): Promise<LintResult<LintApplied>> {
  const applied = await settled(() =>
    LINT_AUDITS_TRANSPORT.apply(projectPath, {
      revision: plan.revision,
      operation: plan.operation,
      plan: plan.digest,
      ...(wiring === undefined ? {} : { wiring }),
    }),
  );
  if (applied.ok) {
    if (plan.operation.kind !== 'set-name') {
      takeStatus(projectPath, applied.value);
    } else if (lintAuditsState().projectPath === projectPath) {
      // A name changes nothing a tool checks, so nothing runs again.
      takeLintStatus(applied.value.status);
    }
  }
  return applied;
}

/** The status a write answered with, and the static tools run again over what the panel shows. */
export function takeStatus(projectPath: string, applied: LintApplied): void {
  if (lintAuditsState().projectPath !== projectPath) {
    return;
  }
  takeLintStatus(applied.status);
  clearStaleRuns();
  rerunStaticTools(projectPath);
}

/** A failure as a toast, in plain words. */
export function lintFailureToast(error: LintError, translate: Translator): void {
  if (error.code === 'cancelled') {
    return;
  }
  reportActionToast(lintErrorText(error, translate), 'error', []);
}

/**
 * A success toast that offers Undo, which reverts each step (newest first) and then offers Redo. Steps without a token
 * (an install) are not undone here: packages are taken out with the package manager, and the toast says only what was done.
 */
export function undoableToast(projectPath: string, message: string, tokens: readonly string[], translate: Translator): void {
  if (tokens.length === 0) {
    reportActionToast(message, 'success', []);
    return;
  }
  const id = reportActionToast(message, 'success', [
    {
      label: translate('menu.edit.undo'),
      run: async () => {
        if (await revertAll(projectPath, [...tokens].reverse(), 'undo', translate)) {
          const redo = reportActionToast(translate('auditsUi.lint.toast.undone'), 'success', [
            { label: translate('menu.edit.redo'), run: async () => void (await revertAll(projectPath, tokens, 'redo', translate)) },
          ]);
          if (redo !== undefined) {
            setTimeout(() => dismissErrorToast(redo), UNDO_TOAST_MS);
          }
        }
      },
    },
  ]);
  if (id !== undefined) {
    setTimeout(() => dismissErrorToast(id), UNDO_TOAST_MS);
  }
}

async function revertAll(projectPath: string, tokens: readonly string[], direction: 'undo' | 'redo', translate: Translator): Promise<boolean> {
  for (const token of tokens) {
    const reverted = await settled(() => LINT_AUDITS_TRANSPORT.revert(projectPath, token, direction));
    if (!reverted.ok) {
      lintFailureToast(reverted.error, translate);
      return false;
    }
    takeStatus(projectPath, reverted.value);
  }
  return true;
}
