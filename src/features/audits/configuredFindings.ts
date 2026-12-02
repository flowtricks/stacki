// The project's check settings over a list of findings. One function for the run's findings (auditRunner.ts) and for the
// measured speed findings, which are kept across runs and so are configured where they are read (auditStore.ts allFindings).
// Pure and free of React, so the runner stays a plain module.
import { assert } from '../../../shared/core/assert';
import type { AuditFinding } from '../../../shared/page/auditFindings';
import type { AuditFile } from '../../../shared/properties/auditIgnores';

/** The findings with checks turned off dropped and re-prioritised ones carrying their priority. */
export function configuredFindings(findings: readonly AuditFinding[], settings: Pick<AuditFile, 'checks'>): readonly AuditFinding[] {
  const kept = findings.filter((finding) => settings.checks[finding.check]?.enabled !== false);
  const out = kept.map((finding) => {
    const priority = settings.checks[finding.check]?.priority;
    return priority === undefined ? finding : { ...finding, priority };
  });
  assert(out.length <= findings.length, 'configuredFindings: never adds a finding');
  assert(
    out.every((finding) => settings.checks[finding.check]?.enabled !== false),
    'configuredFindings: no finding of a check turned off',
  );
  return out;
}
