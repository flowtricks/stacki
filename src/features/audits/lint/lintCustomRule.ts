// "Your own audit" for a project's tool, as a plain form: what to look for and the message people see, written as the
// tool's own rule (docs/lint-audits.md, "Changing audits"). Each kind is a rule the pinned tool ships, so nothing new is
// installed:
//
// | Tool       | Kind      | What to look for                 | Rule written                                     |
// |------------|-----------|----------------------------------|--------------------------------------------------|
// | Stylelint  | value     | a value in a CSS property        | declaration-property-value-disallowed-list       |
// | Stylelint  | property  | CSS properties                   | property-disallowed-list                         |
// | Stylelint  | unit      | CSS units                        | unit-disallowed-list                             |
// | ESLint     | import    | a package or file people import  | no-restricted-imports                            |
// | ESLint     | global    | a browser global (alert, …)      | no-restricted-globals                            |
// | ESLint     | syntax    | a code pattern (AST selector)    | no-restricted-syntax                             |
// | Oxlint     | import    | a package or file people import  | no-restricted-imports (ESLint's options)         |
// | Oxlint     | global    | a browser global (alert, …)      | no-restricted-globals (ESLint's options)         |
// | Lighthouse | score     | a category's lowest score        | categories:<id> { minScore }                     |
// | any        | rule      | any rule by its name, with JSON  | that rule                                        |
//
// A rule can be set only once, so a second audit of the same kind adds to the rule the project already has
// (`set-options`, the new entry appended, nothing else changed) instead of replacing it; a rule set in code is left
// to its file (`set-in-code`). Pure: the form becomes an operation, tested without drawing anything.
import { data, type Data, type DataRecord } from '../../../../shared/core/boundary';
import { toArray, toRecord } from '../../../../shared/core/record';
import { err, ok, type Result } from '../../../../shared/core/result';
import type { LintAudit, LintFindingSeverity, LintOperation, LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';

export const CUSTOM_RULE_KINDS = {
  eslint: ['import', 'global', 'syntax', 'rule'],
  // Oxlint has ESLint's restricted-imports and restricted-globals rules, not no-restricted-syntax (1.97.0's rule list).
  oxlint: ['import', 'global', 'rule'],
  stylelint: ['value', 'property', 'unit', 'rule'],
  lighthouse: ['score', 'rule'],
} as const;
export type CustomRuleKind = (typeof CUSTOM_RULE_KINDS)[LintTool][number];

/** Lighthouse's own categories, as its assertions name them. */
export const LIGHTHOUSE_CATEGORIES = ['performance', 'accessibility', 'seo', 'best-practices'] as const;
export type LighthouseCategory = (typeof LIGHTHOUSE_CATEGORIES)[number];

export interface CustomRuleForm {
  readonly kind: CustomRuleKind;
  /** What to look for: a property, a list of names, a module, a selector, or a rule's name (kind `rule`). */
  readonly target: string;
  /** The value to avoid (kind `value`), the lowest score in percent (kind `score`), or the options as JSON (kind `rule`). */
  readonly detail: string;
  /** What people see when it is found; empty for the tool's own words. */
  readonly message: string;
  readonly severity: LintFindingSeverity;
  readonly category: LighthouseCategory;
}

export const EMPTY_CUSTOM_RULE_FORM: Omit<CustomRuleForm, 'kind'> = { target: '', detail: '', message: '', severity: 'warning', category: 'performance' };

/** Which field the form refuses, and why, in a key the dialog translates. */
export type CustomRuleProblem =
  { readonly field: 'target'; readonly reason: 'empty' | 'spaces' } | { readonly field: 'detail'; readonly reason: 'empty' | 'score' | 'json' | 'not-list' };

/** The rule a kind writes; for `rule` and `score` it depends on the form. */
export function customRuleId(tool: LintTool, form: Pick<CustomRuleForm, 'kind' | 'target' | 'category'>): string {
  switch (form.kind) {
    case 'value':
      return 'declaration-property-value-disallowed-list';
    case 'property':
      return 'property-disallowed-list';
    case 'unit':
      return 'unit-disallowed-list';
    case 'import':
      return 'no-restricted-imports';
    case 'global':
      return 'no-restricted-globals';
    case 'syntax':
      return 'no-restricted-syntax';
    case 'score':
      return `categories:${form.category}`;
    case 'rule':
      return form.target.trim();
    default: {
      const exhaustive: never = form.kind;
      return `${tool}:${String(exhaustive)}`;
    }
  }
}

/** Comma- or newline-separated names, trimmed, empty ones dropped, each once. */
export function namesOf(text: string): readonly string[] {
  return [
    ...new Set(
      text
        .split(/[,\n]/)
        .map((name) => name.trim())
        .filter((name) => name.length > 0),
    ),
  ];
}

/** The form checked: a problem to show on its field, or what the rule's options are for a new rule. */
export function checkCustomRule(form: CustomRuleForm): Result<readonly Data[], CustomRuleProblem> {
  const target = form.target.trim();
  const message = form.message.trim();
  const secondary: DataRecord | undefined = message.length === 0 ? undefined : { message };
  if (target.length === 0 && form.kind !== 'score') {
    return err({ field: 'target', reason: 'empty' });
  }
  switch (form.kind) {
    case 'value': {
      const value = form.detail.trim();
      if (value.length === 0) {
        return err({ field: 'detail', reason: 'empty' });
      }
      const primary: DataRecord = { [target]: [value] };
      return ok(secondary === undefined ? [primary] : [primary, secondary]);
    }
    case 'property':
    case 'unit': {
      const names = namesOf(target);
      return ok(secondary === undefined ? [[...names]] : [[...names], secondary]);
    }
    case 'import':
      return ok([{ paths: [message.length === 0 ? { name: target } : { name: target, message }] }]);
    case 'global':
      return ok([message.length === 0 ? { name: target } : { name: target, message }]);
    case 'syntax':
      return ok([message.length === 0 ? { selector: target } : { selector: target, message }]);
    case 'score': {
      const percent = Number(form.detail.trim());
      if (form.detail.trim().length === 0 || !Number.isFinite(percent) || percent < 0 || percent > 100) {
        return err({ field: 'detail', reason: 'score' });
      }
      return ok([{ minScore: Math.round(percent) / 100 }]);
    }
    case 'rule': {
      if (/\s/.test(target)) {
        return err({ field: 'target', reason: 'spaces' });
      }
      return parseOptionsText(form.detail);
    }
    default: {
      const exhaustive: never = form.kind;
      return exhaustive;
    }
  }
}

/** A rule's options as the person typed them: a JSON list (empty text is no options). */
export function parseOptionsText(source: string): Result<readonly Data[], CustomRuleProblem> {
  if (source.trim().length === 0) {
    return ok([]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return err({ field: 'detail', reason: 'json' });
  }
  const items = toArray(parsed);
  if (items === undefined) {
    return err({ field: 'detail', reason: 'not-list' });
  }
  try {
    return ok(items.map(data));
  } catch {
    return err({ field: 'detail', reason: 'json' });
  }
}

/**
 * The operation the form makes: a new rule, or, when the project already sets that rule where Stacki may edit it, the
 * rule's options with the new entry added. `existing` is the rule as the project sets it now, if it does.
 */
export function customRuleOperation(
  tool: LintTool,
  form: CustomRuleForm,
  existing: Pick<LintAudit, 'options' | 'source'> | undefined,
): Result<LintOperation, CustomRuleProblem | { readonly field: 'rule'; readonly reason: 'set-in-code' | 'already-set'; readonly file: string }> {
  const checked = checkCustomRule(form);
  if (!checked.ok) {
    return checked;
  }
  const ruleId = customRuleId(tool, form);
  if (existing === undefined) {
    return ok({ kind: 'add-rule', tool, ruleId, severity: form.severity, options: checked.value });
  }
  if (existing.source.kind === 'code') {
    return err({ field: 'rule', reason: 'set-in-code', file: existing.source.file });
  }
  const merged = mergedOptions(form.kind, existing.options, checked.value);
  if (merged === undefined) {
    return err({ field: 'rule', reason: 'already-set', file: existing.source.file });
  }
  return ok({ kind: 'set-options', tool, ruleId, options: merged });
}

/** The rule's options with the new entry added to what the project has; undefined when a kind cannot add to its rule. */
export function mergedOptions(kind: CustomRuleKind, current: readonly Data[], added: readonly Data[]): readonly Data[] | undefined {
  switch (kind) {
    case 'value': {
      // The primary option maps each property to the values it refuses: the new value joins its property's list.
      const primary = toRecord(current[0]) ?? {};
      const addedPrimary = toRecord(added[0]) ?? {};
      const next: Record<string, Data> = Object.fromEntries(Object.entries(primary).map(([property, values]) => [property, data(values)]));
      for (const [property, values] of Object.entries(addedPrimary)) {
        const before = toArray(primary[property]) ?? (primary[property] === undefined ? [] : [primary[property]]);
        const extra = (toArray(values) ?? []).filter((value) => !before.includes(value));
        next[property] = [...before.map(data), ...extra.map(data)];
      }
      return [next, ...current.slice(1), ...(current.length < 2 ? added.slice(1) : [])];
    }
    case 'property':
    case 'unit': {
      const before = toArray(current[0]) ?? (typeof current[0] === 'string' ? [current[0]] : []);
      const extra = (toArray(added[0]) ?? []).filter((name) => !before.includes(name));
      return [[...before.map(data), ...extra.map(data)], ...current.slice(1), ...(current.length < 2 ? added.slice(1) : [])];
    }
    case 'import': {
      const first = toRecord(current[0]);
      const entry = toArray(toRecord(added[0])?.['paths'])?.[0];
      if (first !== undefined && (toArray(first['paths']) !== undefined || toArray(first['patterns']) !== undefined)) {
        const paths = toArray(first['paths']) ?? [];
        return [{ ...first, paths: [...paths.map(data), data(entry)] }, ...current.slice(1)];
      }
      return [...current, data(entry)];
    }
    case 'global':
    case 'syntax':
      return [...current, ...added];
    case 'score':
      return added;
    case 'rule':
      return undefined;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}
