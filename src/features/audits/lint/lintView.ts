// What the Audits panel lists of the project's own lint audits, worked out from the tools' findings and their status:
// findings grouped by rule (one tool's rule id), each rule under a priority like Stacki's own rules, counted for the
// category dropdown, filtered by it and by the search. Pure, so the panel's behaviour is tested without drawing it.
// Accessibility, SEO, performance and CSS findings join the panel's own categories (CSS is Design tokens); code and
// best-practice findings have categories of their own, listed in the dropdown only while a tool reports them.
import { assert } from '../../../../shared/core/assert';
import { AUDIT_PRIORITIES, type AuditPriority } from '../../../../shared/page/auditFindings';
import {
  type LintAuditIcon,
  type LintCategory,
  type LintFinding,
  type LintFindingSeverity,
  type LintTool,
  type LintToolStatus,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { AuditFilter, BuiltinAuditFilter, CustomCategoryFilter } from '../auditView';
import { auditDescription, auditTitle, findingPlace } from './lintText';

/** The panel's filters for the two lint categories that have no built-in one. Prefixed so no project category is mistaken for them. */
export const LINT_ONLY_FILTERS = { code: 'category:@lint-code', 'best-practices': 'category:@lint-best-practices' } as const satisfies Record<
  string,
  CustomCategoryFilter
>;
export type LintOnlyCategory = keyof typeof LINT_ONLY_FILTERS;
/** The lint-only categories, in the order the dropdown lists them. */
export const LINT_ONLY_CATEGORIES: readonly LintOnlyCategory[] = ['code', 'best-practices'];

/** The panel filter a lint category belongs to. */
export function lintFilterOf(category: LintCategory): AuditFilter {
  switch (category) {
    case 'accessibility':
    case 'seo':
    case 'performance':
      return category;
    case 'css':
      return 'tokens';
    case 'code':
    case 'best-practices':
      return LINT_ONLY_FILTERS[category];
    default: {
      const exhaustive: never = category;
      return exhaustive;
    }
  }
}

/** One rule of one tool, with the findings it holds now. */
export interface LintRuleGroup {
  /** `lint:<tool>:<ruleId>`: never the same as a built-in rule's key. */
  readonly key: string;
  readonly tool: LintTool;
  readonly ruleId: string;
  readonly priority: AuditPriority;
  readonly icon: LintAuditIcon;
  readonly title: string;
  readonly description: string | undefined;
  readonly docsUrl: string | undefined;
  /** The loudest severity among its findings. */
  readonly severity: LintFindingSeverity;
  readonly findings: readonly LintFinding[];
}

export interface LintViewInput {
  readonly findings: readonly LintFinding[];
  readonly tools: readonly LintToolStatus[];
  readonly filter: AuditFilter;
  readonly search: string;
}

export interface LintView {
  /** Findings in each built-in category (`all`: every one), before the filter and search. */
  readonly counts: Readonly<Record<BuiltinAuditFilter, number>>;
  /** The lint-only categories with findings, in a fixed order, with their counts. */
  readonly lintCategories: readonly { readonly category: LintOnlyCategory; readonly filter: CustomCategoryFilter; readonly count: number }[];
  /** The rules to show under each priority; a priority with none holds an empty list. */
  readonly groups: Readonly<Record<AuditPriority, readonly LintRuleGroup[]>>;
  /** Findings shown after the filter and search. */
  readonly shownCount: number;
}

export function lintView(input: LintViewInput): LintView {
  const counts: Record<BuiltinAuditFilter, number> = { all: 0, accessibility: 0, seo: 0, content: 0, tokens: 0, performance: 0 };
  const lintOnly = new Map<LintOnlyCategory, number>();
  for (const finding of input.findings) {
    counts.all += 1;
    const filter = lintFilterOf(finding.category);
    if (filter === 'accessibility' || filter === 'seo' || filter === 'performance' || filter === 'tokens') {
      counts[filter] += 1;
    } else if (finding.category === 'code' || finding.category === 'best-practices') {
      lintOnly.set(finding.category, (lintOnly.get(finding.category) ?? 0) + 1);
    }
  }
  const words = input.search
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const shown = input.findings.filter((finding) => (input.filter === 'all' || lintFilterOf(finding.category) === input.filter) && matches(finding, words));
  const rules = groupByRule(shown, input.tools);
  const groups: Record<AuditPriority, LintRuleGroup[]> = { high: [], medium: [], low: [] };
  for (const rule of rules) {
    groups[rule.priority].push(rule);
  }
  const grouped = AUDIT_PRIORITIES.reduce((total, priority) => total + groups[priority].reduce((sum, rule) => sum + rule.findings.length, 0), 0);
  assert(grouped === shown.length, 'lintView: every shown finding is in one rule');
  return {
    counts,
    lintCategories: LINT_ONLY_CATEGORIES.flatMap((category) => {
      const count = lintOnly.get(category) ?? 0;
      return count > 0 ? [{ category, filter: LINT_ONLY_FILTERS[category], count }] : [];
    }),
    groups,
    shownCount: shown.length,
  };
}

function matches(finding: LintFinding, words: readonly string[]): boolean {
  if (words.length === 0) {
    return true;
  }
  const haystack = `${finding.ruleId} ${finding.message} ${findingPlace(finding) ?? ''} ${finding.tool}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

/** Findings by tool and rule, in the order they first appear; each rule's title, priority and links from its tool's status. */
export function groupByRule(findings: readonly LintFinding[], tools: readonly LintToolStatus[]): readonly LintRuleGroup[] {
  const byKey = new Map<string, LintFinding[]>();
  for (const finding of findings) {
    const key = `lint:${finding.tool}:${finding.ruleId}`;
    const list = byKey.get(key);
    if (list === undefined) {
      byKey.set(key, [finding]);
    } else {
      list.push(finding);
    }
  }
  return [...byKey].map(([key, list]) => {
    const [first] = list;
    assert(first !== undefined, 'groupByRule: a rule has findings');
    const status = tools.find((entry) => entry.tool === first.tool);
    const audit = status?.audits.find((entry) => entry.ruleId === first.ruleId);
    const recommended = status?.recommended ?? [];
    const severity: LintFindingSeverity = list.some((finding) => finding.severity === 'error') ? 'error' : 'warning';
    return {
      key,
      tool: first.tool,
      ruleId: first.ruleId,
      priority: audit?.priority ?? (severity === 'error' ? 'high' : 'medium'),
      icon: audit?.icon ?? first.icon,
      title: audit === undefined ? first.ruleId : auditTitle(audit, recommended),
      description: audit === undefined ? undefined : auditDescription(audit, recommended),
      docsUrl: audit?.docsUrl ?? first.docsUrl,
      severity,
      findings: list,
    };
  });
}

/** Findings by where they are (a file, or the page Lighthouse measured), in the order the places first appear. */
export function lintByPlace(findings: readonly LintFinding[]): readonly (readonly [string, readonly LintFinding[]])[] {
  const groups = new Map<string, LintFinding[]>();
  for (const finding of findings) {
    const place = finding.file ?? finding.page ?? '';
    const list = groups.get(place);
    if (list === undefined) {
      groups.set(place, [finding]);
    } else {
      list.push(finding);
    }
  }
  return [...groups];
}
