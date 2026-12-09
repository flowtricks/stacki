// Taking a silence back, in one action (docs/lint-audits.md, "Silencing"): the disable comment loses exactly that
// rule (the whole comment goes when it names no other), or a rule turned off everywhere is turned back on. Each is
// still the plan main computes, applied as that very plan, with a toast that offers Undo. A config written as code
// that must first read Stacki's file cannot be changed in one action: the caller's plan dialog asks for that step.
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import type {
  LintAudit,
  LintFindingSeverity,
  LintOperation,
  LintRecommendedState,
  LintSilence,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { applyLintPlan, lintFailureToast, planLintChange, undoableToast } from './lintChanges';

/** What happened: written, failed (the person was told), or the plan needs the wiring step (the caller asks). */
export type QuickChange = 'written' | 'failed' | 'needs-wiring';

/** Plans `operation` and writes it at once; a toast says `done` and offers Undo. */
export async function quickLintChange(projectPath: string, operation: LintOperation, done: string, translate: Translator): Promise<QuickChange> {
  const planned = await planLintChange(projectPath, operation);
  if (!planned.ok) {
    lintFailureToast(planned.error, translate);
    return 'failed';
  }
  if (planned.value.wiring !== undefined) {
    return 'needs-wiring';
  }
  const applied = await applyLintPlan(projectPath, planned.value, undefined);
  if (!applied.ok) {
    lintFailureToast(applied.error, translate);
    return 'failed';
  }
  undoableToast(projectPath, done, applied.value.undo === undefined ? [] : [applied.value.undo], translate);
  return 'written';
}

/** The operation that takes `silence` back: its rule out of the comments on its lines. */
export function unsilenceOperation(silence: LintSilence): LintOperation {
  const base = { kind: 'unsilence', tool: silence.tool, file: silence.file, lines: silence.lines } as const;
  return silence.ruleId === undefined ? base : { ...base, ruleId: silence.ruleId };
}

/**
 * The severity a rule turned off everywhere comes back at: its recommended one when it is a recommended audit, else
 * Warning, which shows its findings and never stops a build the person did not ask to stop.
 */
export function restoredSeverity(audit: Pick<LintAudit, 'recommendedId'>, recommended: readonly LintRecommendedState[]): LintFindingSeverity {
  const entry = audit.recommendedId === undefined ? undefined : recommended.find((candidate) => candidate.id === audit.recommendedId);
  return entry?.severity ?? 'warning';
}

/**
 * The rules silenced everywhere: turned off in a file the project or Stacki wrote (a data config or Stacki's include),
 * never the many rules a preset in code leaves off.
 */
export function silencedRules(audits: readonly LintAudit[]): readonly LintAudit[] {
  return audits.filter((audit) => audit.severity === 'off' && audit.source.kind !== 'code');
}
