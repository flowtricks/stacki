// Turning audits on and off from the Audits panel. A built-in check is off when `.stacki/audits.json` says
// `checks.<id>.enabled: false`; a custom audit is off when its own `enabled` is false. The panel lists only active audits and
// gathers the ones turned off in a collapsed "Turned off (N)" group at the bottom, each with its switch. Pure, apart from the
// group's open state, which is kept per project in local storage like the panel's category.
import { assert } from '../../../shared/core/assert';
import { AUDIT_CHECK_IDS, type AuditCheckId, type AuditFinding } from '../../../shared/page/auditFindings';
import { withCheckSetting, type AuditFile } from '../../../shared/properties/auditIgnores';
import type { CustomAudit } from '../../../shared/properties/customAudits';
import { configuredFindings } from './configuredFindings';

/** Which audit a switch is about: one of Stacki's own checks, or one of the project's custom audits by id. */
export type AuditRef = { readonly kind: 'builtin'; readonly check: AuditCheckId } | { readonly kind: 'custom'; readonly id: string };

/** An audit in the Turned off group: a built-in check, or a custom audit as the file holds it. */
export type OffAudit = { readonly kind: 'builtin'; readonly check: AuditCheckId } | { readonly kind: 'custom'; readonly audit: CustomAudit };

export type AuditSwitchState = 'on' | 'off';

/** The audits turned off: built-in checks in the order Stacki lists them, then custom audits in the file's order. */
export function turnedOffAudits(file: Pick<AuditFile, 'checks' | 'customAudits'>): readonly OffAudit[] {
  const builtin = AUDIT_CHECK_IDS.filter((check) => file.checks[check]?.enabled === false).map((check): OffAudit => ({ kind: 'builtin', check }));
  const custom = file.customAudits.filter((audit) => !audit.enabled).map((audit): OffAudit => ({ kind: 'custom', audit }));
  const out = [...builtin, ...custom];
  assert(out.length <= AUDIT_CHECK_IDS.length + file.customAudits.length, 'turnedOffAudits: at most every audit');
  return out;
}

/** The file with `target` switched `state`; a built-in check keeps its priority. */
export function withAuditSwitched(file: AuditFile, target: AuditRef, state: AuditSwitchState): AuditFile {
  const enabled = state === 'on';
  if (target.kind === 'builtin') {
    const current = file.checks[target.check] ?? { enabled: true, priority: undefined };
    const next = withCheckSetting(file, target.check, { ...current, enabled });
    assert((next.checks[target.check]?.enabled ?? true) === enabled, 'withAuditSwitched: the check is switched');
    return next;
  }
  assert(
    file.customAudits.some((audit) => audit.id === target.id),
    'withAuditSwitched: the custom audit is in the file',
  );
  const customAudits = file.customAudits.map((audit) => (audit.id === target.id ? { ...audit, enabled } : audit));
  assert(customAudits.length === file.customAudits.length, 'withAuditSwitched: no audit added or removed');
  return { ...file, customAudits };
}

/**
 * The findings of active audits only: a turned-off check's and a turned-off (or deleted) custom audit's findings are dropped
 * at once, before the next run, so a row leaves the list and the header count the moment its switch is turned.
 */
export function activeFindings(findings: readonly AuditFinding[], file: Pick<AuditFile, 'checks' | 'customAudits'>): readonly AuditFinding[] {
  const running = new Set(file.customAudits.filter((audit) => audit.enabled).map((audit) => audit.id));
  const kept = configuredFindings(findings, file).filter((finding) => finding.custom === undefined || running.has(finding.custom.id));
  assert(kept.length <= findings.length, 'activeFindings: never adds a finding');
  assert(
    kept.every((finding) => finding.custom === undefined || running.has(finding.custom.id)),
    'activeFindings: no finding of a custom audit turned off',
  );
  return kept;
}

/** The ref a rule row's switch acts on: its custom audit's id, or its check. */
export function ruleRef(rule: { readonly check: AuditCheckId; readonly custom: { readonly id: string } | undefined }): AuditRef {
  return rule.custom === undefined ? { kind: 'builtin', check: rule.check } : { kind: 'custom', id: rule.custom.id };
}

/** A stable key for an audit in the group and in the leaving set. */
export function auditRefKey(ref: AuditRef): string {
  return ref.kind === 'builtin' ? `builtin:${ref.check}` : `custom:${ref.id}`;
}

/** The ref of an audit in the Turned off group. */
export function offAuditRef(audit: OffAudit): AuditRef {
  return audit.kind === 'builtin' ? { kind: 'builtin', check: audit.check } : { kind: 'custom', id: audit.audit.id };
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
