// Turning audits on and off from the Audits panel. A check is off when `.stacki/audits.json` says
// `checks.<id>.enabled: false`. The panel lists only active audits and gathers the ones turned off in a collapsed
// "Turned off (N)" group at the bottom, each with its switch. Pure, apart from the group's open state, which is kept
// per project in local storage like the panel's category.
import { assert } from '../../../shared/core/assert';
import { AUDIT_CHECK_IDS, type AuditCheckId, type AuditFinding } from '../../../shared/page/auditFindings';
import { withCheckSetting, type AuditFile } from '../../../shared/properties/auditIgnores';
import { configuredFindings } from './configuredFindings';

export type AuditSwitchState = 'on' | 'off';

/** The checks turned off, in the order Stacki lists them. */
export function turnedOffAudits(file: Pick<AuditFile, 'checks'>): readonly AuditCheckId[] {
  const off = AUDIT_CHECK_IDS.filter((check) => file.checks[check]?.enabled === false);
  assert(off.length <= AUDIT_CHECK_IDS.length, 'turnedOffAudits: at most every check');
  return off;
}

/** The file with `check` switched `state`; the check keeps its priority. */
export function withAuditSwitched(file: AuditFile, check: AuditCheckId, state: AuditSwitchState): AuditFile {
  const enabled = state === 'on';
  const current = file.checks[check] ?? { enabled: true, priority: undefined };
  const next = withCheckSetting(file, check, { ...current, enabled });
  assert((next.checks[check]?.enabled ?? true) === enabled, 'withAuditSwitched: the check is switched');
  return next;
}

/**
 * The findings of active checks only: a turned-off check's findings are dropped at once, before the next run, so a row
 * leaves the list and the header count the moment its switch is turned.
 */
export function activeFindings(findings: readonly AuditFinding[], file: Pick<AuditFile, 'checks'>): readonly AuditFinding[] {
  const kept = configuredFindings(findings, file);
  assert(kept.length <= findings.length, 'activeFindings: never adds a finding');
  return kept;
}

const OFF_OPEN_KEY = 'stacki.audits.turnedOffOpen';

/** Whether this project's Turned off group was left open; closed by default and when storage is blocked. */
export function storedOffOpen(projectPath: string): boolean {
  assert(projectPath.length > 0, 'storedOffOpen: a project path');
  try {
    return localStorage.getItem(`${OFF_OPEN_KEY}:${projectPath}`) === 'open';
  } catch {
    return false; // Storage blocked: closed, as a new project starts.
  }
}

export function storeOffOpen(projectPath: string, state: 'open' | 'closed'): void {
  assert(projectPath.length > 0, 'storeOffOpen: a project path');
  try {
    localStorage.setItem(`${OFF_OPEN_KEY}:${projectPath}`, state);
  } catch {
    // A choice that cannot be kept lasts this session only.
  }
}
