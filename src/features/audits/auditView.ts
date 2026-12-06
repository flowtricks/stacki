// What the Audits panel shows, worked out from the report and the panel's own
// controls: the category filter and its counts, the search, whether ignored
// findings show, and the findings grouped by priority and then by rule. Pure,
// so the panel's behaviour is tested without drawing it. The project's lint audits
// add categories of their own (`category:@lint-code`, lint/lintView.ts), which the
// category dropdown lists after the built-in ones.
import { assert } from '../../../shared/core/assert';
import {
  AUDIT_CHECKS,
  AUDIT_PRIORITIES,
  findingPriority,
  findingsByRule,
  type AuditCategory,
  type AuditFinding,
  type AuditPriority,
  type AuditRuleGroup,
} from '../../../shared/page/auditFindings';
import { planFixes, type FixPlan } from './fixPlan';

export const AUDIT_FILTERS = ['all', 'accessibility', 'seo', 'content', 'tokens', 'performance'] as const;
export type BuiltinAuditFilter = (typeof AUDIT_FILTERS)[number];
/** A category beyond the built-in ones, named by the project's lint audits: `category:@lint-code` (lint/lintView.ts). */
export type ToolCategoryFilter = `category:${string}`;
export type AuditFilter = BuiltinAuditFilter | ToolCategoryFilter;

/** The filter for a category name beyond the built-in ones. */
export function toolCategoryFilter(name: string): ToolCategoryFilter {
  assert(name.length > 0, 'toolCategoryFilter: a category has a name');
  return `category:${name}`;
}

/** The filter a stored or typed value names, or undefined when it names none. */
export function parseAuditFilter(raw: string | undefined): AuditFilter | undefined {
  const builtin = AUDIT_FILTERS.find((filter) => filter === raw);
  if (builtin !== undefined) {
    return builtin;
  }
  return raw !== undefined && raw.startsWith('category:') && raw.length > 'category:'.length ? toolCategoryFilter(raw.slice('category:'.length)) : undefined;
}

export interface AuditViewInput {
  readonly findings: readonly AuditFinding[];
  /** Ids the project ignores. */
  readonly ignored: ReadonlySet<string>;
  readonly filter: AuditFilter;
  readonly search: string;
  readonly showIgnored: boolean;
}

export interface AuditView {
  /** Open (not ignored) findings in each built-in category, before the filter and search. */
  readonly counts: Readonly<Record<BuiltinAuditFilter, number>>;
  /** Open findings by priority, for the summary line. */
  readonly priorities: Readonly<Record<AuditPriority, number>>;
  /** What the list shows: each priority's rules, in order; empty priorities left out. */
  readonly groups: readonly { readonly priority: AuditPriority; readonly rules: readonly AuditRuleGroup[]; readonly count: number }[];
  /** The shown findings with a deterministic fix. */
  readonly fixable: readonly AuditFinding[];
  /** What Apply does to `fixable`: the same findings, described; the panel's list and its Apply both read it. */
  readonly fixPlan: FixPlan;
  readonly shown: readonly AuditFinding[];
  readonly ignoredCount: number;
}

/** A finding's category: its check's. */
export function findingCategory(finding: AuditFinding): AuditCategory {
  return AUDIT_CHECKS[finding.check].category;
}

function matches(finding: AuditFinding, words: readonly string[]): boolean {
  const title = AUDIT_CHECKS[finding.check].title;
  const haystack = `${title} ${finding.file} ${finding.detail} ${finding.element?.tag ?? ''}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function auditView(input: AuditViewInput): AuditView {
  const open = input.findings.filter((finding) => !input.ignored.has(finding.id));
  const count = (wanted: AuditCategory): number => open.filter((finding) => findingCategory(finding) === wanted).length;
  const counts = {
    all: open.length,
    accessibility: count('accessibility'),
    seo: count('seo'),
    content: count('content'),
    tokens: count('tokens'),
    performance: count('performance'),
  };
  assert(counts.accessibility + counts.seo + counts.content + counts.tokens + counts.performance === counts.all, 'auditView: every finding is in one category');
  const priorities = { high: 0, medium: 0, low: 0 };
  for (const finding of open) {
    priorities[findingPriority(finding)] += 1;
  }
  const words = input.search
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const pool = input.showIgnored ? input.findings : open;
  const shown = pool.filter((finding) => (input.filter === 'all' || findingCategory(finding) === input.filter) && matches(finding, words));
  const groups = AUDIT_PRIORITIES.map((priority) => {
    const inPriority = shown.filter((finding) => findingPriority(finding) === priority);
    return { priority, rules: findingsByRule(inPriority), count: inPriority.length };
  }).filter((group) => group.count > 0);
  const fixable = shown.filter((finding) => finding.fix !== undefined && !input.ignored.has(finding.id));
  return {
    counts,
    priorities,
    groups,
    fixable,
    fixPlan: planFixes(fixable),
    shown,
    ignoredCount: input.findings.length - open.length,
  };
}
