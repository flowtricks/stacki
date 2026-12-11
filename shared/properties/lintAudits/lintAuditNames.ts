// `.stacki/audit-names.json`: the names the person gave the project's lint audits (Settings → Audits, a row's ⋯ →
// Rename…). A tracked project file, so a team sees the same names:
// `{ "version": 1, "names": { "eslint": { "lumos/grid-breakpoints": "Grid breakpoints" } } }`.
// It only renames what Stacki shows: the tool's config is never touched and the rule id stays beside the name. Names
// are the person's content, never capped (AGENTS.md rule 11).
import { record, text } from '../../core/boundary';
import { LINT_TOOLS, type LintTool } from './lintAuditsTypes';

export const LINT_AUDIT_NAMES_FILE = '.stacki/audit-names.json';

/** Tool → rule id → the person's name for it. */
export type LintAuditNames = ReadonlyMap<LintTool, ReadonlyMap<string, string>>;

/** A name as it is kept: one line of text, with no space around it. */
export function parseLintAuditName(input: unknown): string {
  const value = text(input);
  if (value.trim().length === 0) {
    throw new Error('Lint audits: a name is left out rather than empty');
  }
  if (value !== value.trim()) {
    throw new Error('Lint audits: a name has no space around it');
  }
  if (/[\u0000-\u001f\u007f\u2028\u2029]/.test(value)) {
    throw new Error('Lint audits: a name is one line');
  }
  return value;
}

export function parseLintAuditNames(input: unknown): LintAuditNames {
  const file = record(input);
  if (file['version'] !== 1) {
    throw new Error('Audit names: unknown version');
  }
  const names = new Map<LintTool, ReadonlyMap<string, string>>();
  for (const [key, rules] of Object.entries(record(file['names']))) {
    const tool = LINT_TOOLS.find((candidate) => candidate === key);
    if (tool === undefined) {
      throw new Error('Audit names: unknown tool');
    }
    names.set(tool, new Map(Object.entries(record(rules)).map(([ruleId, name]) => [ruleId, parseLintAuditName(name)])));
  }
  return names;
}

/** `names` with one audit renamed, or back to its own name when `name` is left out. */
export function withLintAuditName(names: LintAuditNames, tool: LintTool, ruleId: string, name: string | undefined): LintAuditNames {
  const rules = new Map(names.get(tool));
  if (name === undefined) {
    rules.delete(ruleId);
  } else {
    rules.set(ruleId, name);
  }
  const next = new Map(names);
  if (rules.size === 0) {
    next.delete(tool);
  } else {
    next.set(tool, rules);
  }
  return next;
}

/** The file's text, or undefined when no audit is renamed (the file is removed). */
export function lintAuditNamesText(names: LintAuditNames): string | undefined {
  if (names.size === 0) {
    return undefined;
  }
  const tools = Object.fromEntries([...names].map(([tool, rules]) => [tool, Object.fromEntries(rules)]));
  return `${JSON.stringify({ version: 1, names: tools }, undefined, 2)}\n`;
}
