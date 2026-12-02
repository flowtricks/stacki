// The small status marks a package's one-line row carries, only when something needs a look: a security warning,
// a package warning (a missing peer, another Node.js), an update, not installed, and "no direct use found". The
// order is the order of urgency, and the row's group comes from the same facts ("Needs attention" holds every row
// with one of the first four). Pure.
import { assert } from '../../../shared/core/assert';
import type { Advisory, AdvisorySeverity, PackageRow } from '../../../shared/properties/packages/packagesContract';
import { ADVISORY_SEVERITIES } from '../../../shared/properties/packages/packagesContract';

export type RowMark =
  | { readonly kind: 'security'; readonly count: number; readonly severity: AdvisorySeverity }
  | { readonly kind: 'warning'; readonly count: number }
  | { readonly kind: 'update'; readonly update: 'small' | 'major'; readonly version: string }
  | { readonly kind: 'not-installed' }
  /** No use found in the project's files: never "unused", which Stacki cannot know. */
  | { readonly kind: 'no-use' };

export function rowMarks(row: PackageRow, advisories: readonly Advisory[]): readonly RowMark[] {
  const marks: RowMark[] = [];
  const own = advisories.filter((advisory) => advisory.package === row.name);
  if (own.length > 0) {
    const severity = ADVISORY_SEVERITIES[Math.max(...own.map((advisory) => ADVISORY_SEVERITIES.indexOf(advisory.severity)))];
    assert(severity !== undefined, 'rowMarks: the worst severity is a known one');
    marks.push({ kind: 'security', count: own.length, severity });
  }
  const warnings = row.warnings.filter((warning) => warning.kind !== 'not-installed').length;
  if (warnings > 0) {
    marks.push({ kind: 'warning', count: warnings });
  }
  if (row.latest.kind === 'checked' && (row.latest.update === 'small' || row.latest.update === 'major')) {
    marks.push({ kind: 'update', update: row.latest.update, version: row.latest.version });
  }
  if (row.installed === undefined) {
    marks.push({ kind: 'not-installed' });
  }
  // The "Not recognized" group already means no use was found, so its rows do not repeat it.
  if (row.uses.length === 0 && row.group !== 'unknown') {
    marks.push({ kind: 'no-use' });
  }
  assert(marks.length <= 5, 'rowMarks: at most one mark of each kind');
  return marks;
}

/** A row belongs in "Needs attention" when it has anything but the quiet "no use found". */
export function needsAttention(marks: readonly RowMark[]): boolean {
  return marks.some((mark) => mark.kind !== 'no-use');
}
