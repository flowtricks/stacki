// The lint-audits requests as main receives them (shared/ipc/lintAuditsChannels.ts): every field checked before a
// handler reads it. Rule ids and options are the project's own and are not capped (AGENTS.md rule 11); they must
// only be well formed. A deadline is the caller's, inside the bounds the outside world sets (lintAuditsLimits.ts).
import { data, list, record, text, type Data } from '../../core/boundary';
import { parseLintAuditName } from './lintAuditNames';
import { LINT_AUDITS_LIMITS } from './lintAuditsLimits';
import {
  LINT_GATE_TOOLS,
  LINT_SILENCE_SCOPES,
  LINT_SILENCE_TOOLS,
  LINT_SEVERITIES,
  LINT_TOOLS,
  type LintFindingSeverity,
  type LintOperation,
  type LintRunScope,
  type LintSeverity,
  type LintSeverityChoices,
  type LintSilenceScope,
  type LintSilenceTool,
  type LintTool,
} from './lintAuditsTypes';

export interface LintRunRequest {
  readonly tool: LintTool;
  readonly scope: LintRunScope;
  /** How long the run may take before it is stopped (`timeout`). */
  readonly deadlineMs: number;
}

export interface LintCancelRequest {
  readonly tool: LintTool;
}

export interface LintPlanRequest {
  readonly revision: string;
  readonly operation: LintOperation;
}

export interface LintApplyRequest extends LintPlanRequest {
  /** The digest of the plan the person was shown. */
  readonly plan: string;
  /** The person approved the change to their config written as code (`LintPlan.wiring`); without it that file is never touched. */
  readonly wiring?: 'approved';
}

export interface LintRevertRequest {
  readonly token: string;
  readonly direction: 'undo' | 'redo';
}

export function parseLintTool(input: unknown): LintTool {
  const tool = LINT_TOOLS.find((candidate) => candidate === input);
  if (tool === undefined) {
    throw new Error('Lint audits: unknown tool');
  }
  return tool;
}

export function parseLintSeverity(input: unknown): LintSeverity {
  const severity = LINT_SEVERITIES.find((candidate) => candidate === input);
  if (severity === undefined) {
    throw new Error('Lint audits: unknown severity');
  }
  return severity;
}

function findingSeverity(input: unknown): LintFindingSeverity {
  const severity = parseLintSeverity(input);
  if (severity === 'off') {
    throw new Error('Lint audits: a rule is added switched on');
  }
  return severity;
}

/** A rule or audit id as a config writes it: one line of visible text. */
export function parseLintRuleId(input: unknown): string {
  const value = text(input);
  if (value.length === 0) {
    throw new Error('Lint audits: a rule id is not empty');
  }
  if (/[\s\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Lint audits: a rule id is one word');
  }
  return value;
}

/** A recommended entry's id (lintRecommended.ts): lower-case words joined by dashes. */
function recommendedId(input: unknown): string {
  const value = text(input);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)) {
    throw new Error('Lint audits: a recommended id is lower-case words joined by dashes');
  }
  return value;
}

function recommendedIds(input: unknown): readonly string[] {
  const ids = list(recommendedId)(input);
  if (new Set(ids).size !== ids.length) {
    throw new Error('Lint audits: a recommended id is named once');
  }
  return ids;
}

/**
 * The severities chosen for an add: an object from recommended id to `error` or `warning`, naming only ids the add
 * names. An add carries at most one choice per id, so the map is bounded by `ids` (no fixed cap: rule 11).
 */
function severityChoices(input: unknown, ids: readonly string[]): LintSeverityChoices {
  const value = record(input);
  const choices: Record<string, LintFindingSeverity> = {};
  for (const [id, severity] of Object.entries(value)) {
    if (!ids.includes(recommendedId(id))) {
      throw new Error('Lint audits: a severity is chosen only for an audit the add names');
    }
    choices[id] = findingSeverity(severity);
  }
  return choices;
}

/** A tool that reads disable comments: Lighthouse CI has none. */
export function parseLintSilenceTool(input: unknown): LintSilenceTool {
  const tool = LINT_SILENCE_TOOLS.find((candidate) => candidate === input);
  if (tool === undefined) {
    throw new Error('Lint audits: this tool has no disable comments');
  }
  return tool;
}

/** A rule a disable comment can name: one word, and no comma, which would split the comment's list. */
export function parseLintSilenceRuleId(input: unknown): string {
  const ruleId = parseLintRuleId(input);
  if (ruleId.includes(',')) {
    throw new Error('Lint audits: a silenced rule has no comma');
  }
  return ruleId;
}

/** A 1-based line. */
export function parseLintLine(input: unknown): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 1) {
    throw new Error('Lint audits: a line is a whole number from 1');
  }
  return input;
}

/** A silence's reason: one line of text with nothing that ends a comment early (lintSilences.ts silenceReason). */
export function parseLintSilenceReason(input: unknown): string {
  const value = text(input);
  if (value.trim().length === 0) {
    throw new Error('Lint audits: a reason is left out rather than empty');
  }
  if (/[\r\n\u2028\u2029]/.test(value)) {
    throw new Error('Lint audits: a reason is one line');
  }
  if (/\*\/|--!?>/.test(value)) {
    throw new Error('Lint audits: a reason never ends its comment');
  }
  return value;
}

function silenceScope(input: unknown): LintSilenceScope {
  const scope = LINT_SILENCE_SCOPES.find((candidate) => candidate === input);
  if (scope === undefined) {
    throw new Error('Lint audits: a silence reaches its line or its file');
  }
  return scope;
}

function silenceLines(input: unknown): readonly number[] {
  const lines = list(parseLintLine)(input);
  if (lines.length === 0) {
    throw new Error('Lint audits: a silence is on at least one line');
  }
  return lines;
}

function options(input: unknown): readonly Data[] {
  return list(data)(input);
}

/** A project-relative file: `/`-separated, inside the project, never a parent's. */
export function parseLintProjectFile(input: unknown): string {
  const value = text(input);
  if (value.length === 0) {
    throw new Error('Lint audits: a file is named');
  }
  if (value.includes('\0') || value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    throw new Error('Lint audits: a file is project-relative and /-separated');
  }
  if (value.split('/').some((part) => part === '..' || part === '.' || part === '')) {
    throw new Error('Lint audits: a file stays inside the project');
  }
  return value;
}

function scope(input: unknown): LintRunScope {
  const value = record(input);
  const kind = value['kind'];
  if (kind === 'project') {
    return { kind };
  }
  if (kind === 'file') {
    return { kind, file: parseLintProjectFile(value['file']) };
  }
  throw new Error('Lint audits: a run reads the project or one file');
}

function deadline(input: unknown): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input)) {
    throw new Error('Lint audits: a deadline is whole milliseconds');
  }
  if (input < LINT_AUDITS_LIMITS.deadlineMsMin) {
    throw new Error('Lint audits: a deadline leaves the tool time to start');
  }
  if (input > LINT_AUDITS_LIMITS.deadlineMsMax) {
    throw new Error('Lint audits: a deadline is at most half an hour');
  }
  return input;
}

function token(input: unknown): string {
  const value = text(input);
  if (!/^[0-9a-f-]{8,64}$/.test(value)) {
    throw new Error('Lint audits: an undo token is the one main gave');
  }
  return value;
}

function digestText(input: unknown): string {
  const value = text(input);
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new Error('Lint audits: a revision or plan digest is a sha-256');
  }
  return value;
}

export function parseLintOperation(input: unknown): LintOperation {
  const value = record(input);
  const tool = parseLintTool(value['tool']);
  const kind = value['kind'];
  switch (kind) {
    case 'silence': {
      const reason = value['reason'];
      const base = {
        kind,
        tool: parseLintSilenceTool(tool),
        ruleId: parseLintSilenceRuleId(value['ruleId']),
        file: parseLintProjectFile(value['file']),
        line: parseLintLine(value['line']),
        scope: silenceScope(value['scope']),
      } as const;
      return reason === undefined ? base : { ...base, reason: parseLintSilenceReason(reason) };
    }
    case 'unsilence': {
      const ruleId = value['ruleId'];
      const base = { kind, tool: parseLintSilenceTool(tool), file: parseLintProjectFile(value['file']), lines: silenceLines(value['lines']) } as const;
      return ruleId === undefined ? base : { ...base, ruleId: parseLintSilenceRuleId(ruleId) };
    }
    case 'add-recommended': {
      const ids = recommendedIds(value['ids']);
      if (ids.length === 0) {
        throw new Error('Lint audits: add names at least one recommended audit');
      }
      const severities = value['severities'];
      return severities === undefined ? { kind, tool, ids } : { kind, tool, ids, severities: severityChoices(severities, ids) };
    }
    case 'set-severity':
      return { kind, tool, ruleId: parseLintRuleId(value['ruleId']), severity: parseLintSeverity(value['severity']) };
    case 'set-options':
      return { kind, tool, ruleId: parseLintRuleId(value['ruleId']), options: options(value['options']) };
    case 'add-rule':
      return { kind, tool, ruleId: parseLintRuleId(value['ruleId']), severity: findingSeverity(value['severity']), options: options(value['options']) };
    case 'remove-rule':
      return { kind, tool, ruleId: parseLintRuleId(value['ruleId']) };
    case 'set-name': {
      const name = value['name'];
      const base = { kind, tool, ruleId: parseLintRuleId(value['ruleId']) } as const;
      return name === undefined ? base : { ...base, name: parseLintAuditName(name) };
    }
    case 'install':
      return { kind, tool, recommendedIds: recommendedIds(value['recommendedIds']) };
    case 'set-build-gate': {
      const gate = value['gate'];
      if (gate !== 'on' && gate !== 'off') {
        throw new Error('Lint audits: the build step is turned on or off');
      }
      // Oxlint has no build step of Stacki's (LINT_GATE_TOOLS says why).
      const gated = LINT_GATE_TOOLS.find((candidate) => candidate === tool);
      if (gated === undefined) {
        throw new Error('Lint audits: this tool has no build step');
      }
      return { kind, tool: gated, gate };
    }
    default:
      throw new Error('Lint audits: unknown operation');
  }
}

export function parseLintRunRequest(input: unknown): LintRunRequest {
  const value = record(input);
  return { tool: parseLintTool(value['tool']), scope: scope(value['scope']), deadlineMs: deadline(value['deadlineMs']) };
}

export function parseLintCancelRequest(input: unknown): LintCancelRequest {
  return { tool: parseLintTool(record(input)['tool']) };
}

export function parseLintPlanRequest(input: unknown): LintPlanRequest {
  const value = record(input);
  return { revision: digestText(value['revision']), operation: parseLintOperation(value['operation']) };
}

export function parseLintApplyRequest(input: unknown): LintApplyRequest {
  const value = record(input);
  const wiring = value['wiring'];
  if (wiring !== undefined && wiring !== 'approved') {
    throw new Error('Lint audits: wiring is approved or left out');
  }
  const base = { revision: digestText(value['revision']), operation: parseLintOperation(value['operation']), plan: digestText(value['plan']) };
  return wiring === undefined ? base : { ...base, wiring };
}

export function parseLintRevertRequest(input: unknown): LintRevertRequest {
  const value = record(input);
  const direction = value['direction'];
  if (direction !== 'undo' && direction !== 'redo') {
    throw new Error('Lint audits: a revert is undo or redo');
  }
  return { token: token(value['token']), direction };
}
