// The audit's auto-fix planner: which findings "Apply" fixes, and what it will do to each. The panel's
// "N fixes ready" count, its Apply button and the (i) list beside the count all read this one plan, so the list
// can never name a fix Apply will not make, or leave one out. Pure, so it is tested without drawing anything.
import { assert } from '../../../shared/core/assert';
import type { AuditCheckId, AuditFinding, AuditFix } from '../../../shared/page/auditFindings';
import type { MessageRef } from '../../../shared/properties/i18n/messageRef';

/** The longest piece of a before or after text a one-line change keeps; the rest ends in an ellipsis. */
export const CHANGE_CHARS_MAX = 48;

/** One pending fix, as the (i) list shows it. */
export interface FixDescription {
  readonly id: string;
  readonly check: AuditCheckId;
  /** Project-relative file the fix writes to. */
  readonly file: string;
  /** The element the fix changes, when the finding names one. */
  readonly element: AuditFinding['element'];
  /** The fix's button words, English and translatable: "Add alt". */
  readonly label: string;
  readonly labelRef: MessageRef | undefined;
  /** What changes, in one line each; an empty side is shown as nothing. */
  readonly change: { readonly before: string; readonly after: string };
  /** The finding, so a click goes where the audit's own row goes. */
  readonly finding: AuditFinding;
}

export interface FixPlan {
  /** Every finding Apply fixes, in the list's order: Apply writes exactly these, and the list describes each one. */
  readonly findings: readonly AuditFinding[];
}

/** The plan for the findings the view says are fixable (each has a fix and none is ignored). */
export function planFixes(fixable: readonly AuditFinding[]): FixPlan {
  assert(
    fixable.every((finding) => finding.fix !== undefined),
    'planFixes: every planned finding has a fix',
  );
  return { findings: fixable };
}

/** One planned fix in words, worked out when its row is drawn, so a plan of thousands costs nothing until it is read. */
export function describeFix(finding: AuditFinding): FixDescription {
  const fix = finding.fix;
  assert(fix !== undefined, 'describeFix: a planned finding has a fix');
  return {
    id: finding.id,
    check: finding.check,
    file: finding.file,
    element: finding.element,
    label: fix.label,
    labelRef: fix.labelRef,
    change: changeLine(fix),
    finding,
  };
}

/** What a fix changes: only the part of the markup that differs. */
export function changeLine(fix: Pick<AuditFix, 'before' | 'after'>): FixDescription['change'] {
  return differing(fix.before, fix.after);
}

const TOKEN_PATTERN = /(\s+|[="'<>/])/;

/** The tokens that differ between two snippets, once the shared start and end are dropped. */
export function differing(before: string, after: string): FixDescription['change'] {
  const left = before.split(TOKEN_PATTERN).filter((token) => token.length > 0);
  const right = after.split(TOKEN_PATTERN).filter((token) => token.length > 0);
  let start = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) {
    start += 1;
  }
  let end = 0;
  while (end < left.length - start && end < right.length - start && left[left.length - 1 - end] === right[right.length - 1 - end]) {
    end += 1;
  }
  const middle = (tokens: readonly string[]): string =>
    clip(
      tokens
        .slice(start, tokens.length - end)
        .join('')
        .trim(),
    );
  return { before: middle(left), after: middle(right) };
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= CHANGE_CHARS_MAX ? flat : `${flat.slice(0, CHANGE_CHARS_MAX - 1)}…`;
}
