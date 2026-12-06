// One change to a project's lint audits, from any screen: the dry run is planned, shown in the app's dialog
// (LintPlanDialog.tsx), and written only when the person applies it; then a toast says what changed and offers Undo.
// The screen renders `dialog` wherever it keeps its popups. A change that would write nothing (the rule is already
// set) says so in a toast instead of opening an empty dialog.
import { useState, type ReactNode } from 'react';
import type { LintOperation, LintPlan } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { reportActionToast } from '../../../ui/errorNotices';
import { applyLintPlan, lintFailureToast, planLintChange, undoableToast } from './lintChanges';
import { LintPlanDialog, type LintPlanAnswer } from './LintPlanDialog';
import { toolName } from './lintText';

export interface LintChangeRequest {
  readonly operation: LintOperation;
  /** The dialog's title: what is about to happen, in a few words. */
  readonly title: string;
  readonly summary?: string;
  readonly applyLabel: string;
  readonly danger?: boolean;
  /** The toast once it is written. */
  readonly done: string;
}

interface Pending {
  readonly request: LintChangeRequest;
  readonly plan: LintPlan;
  readonly answer: (answer: LintPlanAnswer) => void;
}

export function useLintChange(projectPath: string): { readonly dialog: ReactNode; readonly change: (request: LintChangeRequest) => Promise<boolean> } {
  const translate = useTranslate();
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  const change = async (request: LintChangeRequest): Promise<boolean> => {
    const planned = await planLintChange(projectPath, request.operation);
    if (!planned.ok) {
      lintFailureToast(planned.error, translate);
      return false;
    }
    const plan = planned.value;
    if (plan.changes.length === 0 && plan.wiring === undefined && plan.install === undefined) {
      reportActionToast(plan.skipped.length > 0 ? translate('auditsUi.lint.toast.alreadySet') : translate('auditsUi.lint.error.nothingToDo'), 'info', []);
      return false;
    }
    const answer = await new Promise<LintPlanAnswer>((resolve) => setPending({ request, plan, answer: resolve }));
    setPending(undefined);
    return carryOut(projectPath, plan, answer, request.done, translate);
  };
  const dialog =
    pending === undefined ? undefined : (
      <LintPlanDialog
        title={pending.request.title}
        summary={pending.request.summary}
        plan={pending.plan}
        applyLabel={pending.request.applyLabel}
        danger={pending.request.danger === true}
        onAnswer={pending.answer}
      />
    );
  return { dialog, change };
}

/** Writes what the person chose; true once written. */
export async function carryOut(
  projectPath: string,
  plan: LintPlan,
  answer: LintPlanAnswer,
  done: string,
  translate: ReturnType<typeof useTranslate>,
): Promise<boolean> {
  const tool = toolName(plan.operation.tool);
  switch (answer.kind) {
    case 'cancel':
      return false;
    case 'not-now':
      if (plan.wiring !== undefined) {
        reportActionToast(translate('auditsUi.lint.wiring.missing', { file: plan.wiring.file, managed: plan.wiring.managedFile, tool }), 'info', []);
      }
      return false;
    case 'apply': {
      const applied = await applyLintPlan(projectPath, plan, answer.wiring);
      if (!applied.ok) {
        lintFailureToast(applied.error, translate);
        return false;
      }
      undoableToast(projectPath, done, applied.value.undo === undefined ? [] : [applied.value.undo], translate);
      if (plan.wiring !== undefined && answer.wiring === undefined) {
        reportActionToast(translate('auditsUi.lint.wiring.missing', { file: plan.wiring.file, managed: plan.wiring.managedFile, tool }), 'info', []);
      }
      return true;
    }
    default: {
      const exhaustive: never = answer;
      return exhaustive;
    }
  }
}
