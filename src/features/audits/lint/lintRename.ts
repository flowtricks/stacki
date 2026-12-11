// Renaming a lint audit (docs/lint-audits.md, "Renaming an audit"). Unlike every other change it shows no dry run: it
// writes only Stacki's own `.stacki/audit-names.json`, never the tool's config, so the new name is drawn at once, written
// behind it, and offered back with Undo. A write that fails puts the old name back and says why in a toast.
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import type { LintAudit, LintOperation } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { applyLintPlan, lintFailureToast, planLintChange, undoableToast } from './lintChanges';
import { lintAuditsState, updateLintAuditsState } from './lintAuditsStore';

/** Gives `audit` the name, or its original back when `name` is undefined; `done` is the toast once written. */
export async function renameLintAudit(projectPath: string, audit: LintAudit, name: string | undefined, done: string, translate: Translator): Promise<void> {
  if (name === audit.name) {
    return;
  }
  const operation: LintOperation = { kind: 'set-name', tool: audit.tool, ruleId: audit.ruleId, ...(name === undefined ? {} : { name }) };
  showName(projectPath, audit, name);
  const planned = await planLintChange(projectPath, operation);
  const applied = planned.ok ? await applyLintPlan(projectPath, planned.value, undefined) : planned;
  if (!applied.ok) {
    showName(projectPath, audit, audit.name);
    lintFailureToast(applied.error, translate);
    return;
  }
  undoableToast(projectPath, done, applied.value.undo === undefined ? [] : [applied.value.undo], translate);
}

/** The status the screens draw, with this one audit under `name`. */
function showName(projectPath: string, target: Pick<LintAudit, 'tool' | 'ruleId'>, name: string | undefined): void {
  if (lintAuditsState().projectPath !== projectPath) {
    return;
  }
  updateLintAuditsState((current) => {
    if (current.status.kind !== 'ready') {
      return current;
    }
    const tools = current.status.status.tools.map((tool) =>
      tool.tool === target.tool ? { ...tool, audits: tool.audits.map((audit) => (audit.ruleId === target.ruleId ? renamed(audit, name) : audit)) } : tool,
    );
    return { ...current, status: { kind: 'ready', status: { ...current.status.status, tools } } };
  });
}

function renamed(audit: LintAudit, name: string | undefined): LintAudit {
  const { name: previous, ...unnamed } = audit;
  void previous;
  return name === undefined ? unnamed : { ...unnamed, name };
}
