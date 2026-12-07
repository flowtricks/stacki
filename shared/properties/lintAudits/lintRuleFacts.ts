// What Stacki derives about a rule from the tool and the rule's own name, never from a list of rules: its plugin, its
// category, its priority, and each tool's spelling of a severity. docs/lint-audits.md says how each is chosen.
import { data, type Data } from '../../core/boundary';
import { toRecord } from '../../core/record';
import type { LintCategory, LintPriority, LintSeverity, LintTool } from './lintAuditsTypes';

/** The plugin prefix of a lint rule id: everything before the last `/` (`astro/jsx-a11y/alt-text` → `astro`'s rule `jsx-a11y/alt-text`). */
export function lintRulePlugin(tool: LintTool, ruleId: string): string | undefined {
  if (tool === 'lighthouse') {
    return undefined;
  }
  // ESLint, Oxlint and Stylelint name a plugin's rule `<plugin>/<rule>`; a scoped plugin is `@scope/<rule>` or `@scope/name/<rule>`.
  const first = ruleId.indexOf('/');
  if (first <= 0) {
    return ruleId.startsWith('@') && first < 0 ? ruleId : undefined;
  }
  if (ruleId.startsWith('@')) {
    const second = ruleId.indexOf('/', first + 1);
    return second < 0 ? ruleId.slice(0, first) : ruleId.slice(0, second);
  }
  return ruleId.slice(0, first);
}

const ACCESSIBILITY_PLUGIN = /(^|[^a-z])(a11y|accessibility|axe|aria)([^a-z]|$)/;

/** Lighthouse's own category ids, mapped onto the panel's. `pwa` (removed in Lighthouse 12) reads as best practices. */
function lighthouseCategory(category: string | undefined): LintCategory {
  if (category === 'accessibility') {
    return 'accessibility';
  }
  if (category === 'seo') {
    return 'seo';
  }
  if (category === 'best-practices' || category === 'pwa') {
    return 'best-practices';
  }
  return 'performance';
}

/**
 * The panel group: Lighthouse's own category (`categories:<id>`, or the category whose audits include it); for a lint
 * rule, accessibility when the rule or its plugin is an accessibility one (`jsx-a11y`, `vuejs-accessibility`), else
 * CSS for Stylelint and code for ESLint.
 */
export function lintRuleCategory(tool: LintTool, ruleId: string, lighthouseCategoryId: string | undefined): LintCategory {
  switch (tool) {
    case 'lighthouse':
      return lighthouseCategory(ruleId.startsWith('categories:') ? ruleId.slice('categories:'.length) : lighthouseCategoryId);
    case 'eslint':
    case 'oxlint':
      return ACCESSIBILITY_PLUGIN.test(ruleId.toLowerCase()) ? 'accessibility' : 'code';
    case 'stylelint':
      return ACCESSIBILITY_PLUGIN.test(ruleId.toLowerCase()) ? 'accessibility' : 'css';
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

/**
 * Priority from severity: an error fails the build, so it is high; a warning is medium; off is low. A Lighthouse
 * audit that carries real weight in its category's score (`weight` >= 5 of Lighthouse's own numbers) moves up one.
 */
export function lintPriority(severity: LintSeverity, weight: number | undefined): LintPriority {
  if (severity === 'off') {
    return 'low';
  }
  if (severity === 'error') {
    return 'high';
  }
  return weight !== undefined && weight >= 5 ? 'high' : 'medium';
}

/** ESLint's spelling: 0/1/2 or "off"/"warn"/"error". Anything else is not a severity. */
export function eslintSeverity(value: unknown): LintSeverity | undefined {
  switch (value) {
    case 0:
    case 'off':
      return 'off';
    case 1:
    case 'warn':
      return 'warning';
    case 2:
    case 'error':
      return 'error';
    default:
      return undefined;
  }
}

/** Oxlint's spelling: ESLint's, plus its own "allow" (off) and "deny" (error), which `--print-config` writes. */
export function oxlintSeverity(value: unknown): LintSeverity | undefined {
  switch (value) {
    case 'allow':
      return 'off';
    case 'deny':
      return 'error';
    default:
      return eslintSeverity(value);
  }
}

/**
 * An Oxlint rule as its config writes it, one spelling per rule: a core rule bare (`no-debugger`, never
 * `eslint/no-debugger`), a plugin's rule `<plugin>/<rule>` with the plugin as the config names it (`jsx-a11y`,
 * `react-perf`, `typescript`). `--print-config` writes `jsx_a11y/…` and `react_perf/…`, a report `jsx-a11y(alt-text)`,
 * and a config may say `@typescript-eslint/…`: all of them are the same rule.
 */
export function oxlintRuleId(written: string): string {
  const report = /^([a-z0-9_@/-]+)\((.+)\)$/.exec(written);
  const spelled = report === null ? written : `${report[1] ?? ''}/${report[2] ?? ''}`;
  const slash = spelled.lastIndexOf('/');
  if (slash < 0) {
    return spelled;
  }
  const plugin = spelled.slice(0, slash);
  const rule = spelled.slice(slash + 1);
  if (plugin === 'eslint') {
    return rule;
  }
  if (plugin === '@typescript-eslint') {
    return `typescript/${rule}`;
  }
  return `${plugin.replace(/_/g, '-')}/${rule}`;
}

/** Lighthouse CI's spelling: "off", "warn", "error". */
export function lighthouseSeverity(value: unknown): LintSeverity | undefined {
  switch (value) {
    case 'off':
      return 'off';
    case 'warn':
      return 'warning';
    case 'error':
      return 'error';
    default:
      return undefined;
  }
}

/** How a severity is written back into each tool's config. Stylelint's is in the secondary options (lintRuleEntry.ts). */
export function eslintSeverityText(severity: LintSeverity): 'off' | 'warn' | 'error' {
  return severity === 'warning' ? 'warn' : severity;
}

export function lighthouseSeverityText(severity: LintSeverity): 'off' | 'warn' | 'error' {
  return severity === 'warning' ? 'warn' : severity;
}

/** A Stylelint rule value as written: `null` turns it off; otherwise a primary option, or `[primary, secondary]`. */
export interface StylelintSetting {
  readonly severity: LintSeverity;
  readonly options: readonly Data[];
}

/**
 * Reads a Stylelint rule value: `null` (or `[null]`) is off; `[primary, { severity }]` takes its severity from the
 * secondary options, else from the config's `defaultSeverity`, else error.
 */
export function stylelintSetting(value: unknown, defaultSeverity: LintSeverity): StylelintSetting | undefined {
  // JSON's null is how a Stylelint config writes "off".
  if (value === null || value === undefined) {
    return { severity: 'off', options: [] };
  }
  if (!Array.isArray(value)) {
    return { severity: defaultSeverity, options: [data(value)] };
  }
  const items: readonly unknown[] = value;
  const primary = items[0];
  if (items.length === 0 || primary === null) {
    return { severity: 'off', options: [] };
  }
  const secondary = items[1];
  const declared = toRecord(secondary)?.['severity'];
  const severity = declared === 'warning' ? 'warning' : declared === 'error' ? 'error' : defaultSeverity;
  return { severity, options: items.map(data) };
}
