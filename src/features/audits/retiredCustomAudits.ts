// The one word Stacki says about the retired custom audits. An older Stacki let a project write its own regular-expression
// audits under `customAudits` in `.stacki/audits.json`; the project's own ESLint, Stylelint and Lighthouse CI audits replace
// them (docs/lint-audits.md). Nothing runs them, and the next save of the file drops them (shared/properties/auditIgnores.ts),
// so this toast is the only place in the app a person learns both: it is said once per project per session while the file
// still holds some, as a calm info toast: never a line appended to a panel, and never again on every audit run. Both screens that read the file (the Audits panel and Settings → Audits) call it;
// whichever reads it first says it.
import { useEffect } from 'react';
import { hasRetiredCustomAudits, type AuditFile } from '../../../shared/properties/auditIgnores';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { reportActionToast } from '../../ui/errorNotices';

/** Projects already told this session. One entry per project opened, so it grows only with what the person opens. */
const told = new Set<string>();

/** Whether `projectPath` still needs the notice for `file`, marking it told when it does. Exported for the tests. */
export function claimRetiredCustomAuditsNotice(projectPath: string, file: Pick<AuditFile, 'retiredCustomAudits'>): boolean {
  if (!hasRetiredCustomAudits(file)) {
    return false;
  }
  if (told.has(projectPath)) {
    return false;
  }
  told.add(projectPath);
  return true;
}

/** Says once that the custom audits in this project's file no longer run. `file` is undefined while it is still being read. */
export function useRetiredCustomAuditsNotice(projectPath: string, file: Pick<AuditFile, 'retiredCustomAudits'> | undefined): void {
  const translate = useTranslate();
  const retired = file?.retiredCustomAudits;
  useEffect(() => {
    if (projectPath.length === 0) {
      return;
    }
    if (claimRetiredCustomAuditsNotice(projectPath, retired === true ? { retiredCustomAudits: true } : {})) {
      reportActionToast(translate('auditsUi.retiredCustom.toast'), 'info', []);
    }
  }, [projectPath, retired, translate]);
}
