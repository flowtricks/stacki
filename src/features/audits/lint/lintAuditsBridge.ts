// The lint audits' transport (docs/lint-audits.md, shared/ipc/lintAuditsChannels.ts): the six channels, each request
// checked by its payload parser before it leaves and each reply parsed by the contract's reply parsers before the panel
// or Settings reads it. A reply shape main never sends throws (a programmer error); an operating failure is a value.
import { parseIpcPayload } from '../../../../shared/ipc/ipcPayloads';
import {
  parseLintApplied,
  parseLintAuditsStatus,
  parseLintCancelled,
  parseLintPlan,
  parseLintResult,
  parseLintRun,
} from '../../../../shared/properties/lintAudits/lintAuditsReplies';
import type { LintApplyRequest, LintPlanRequest, LintRunRequest } from '../../../../shared/properties/lintAudits/lintAuditsRequests';
import type { LintApplied, LintAuditsStatus, LintPlan, LintResult, LintRun, LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';

/** What the lint audits ask of main. */
export interface LintAuditsTransport {
  readonly status: (projectPath: string) => Promise<LintResult<LintAuditsStatus>>;
  readonly run: (projectPath: string, request: LintRunRequest) => Promise<LintResult<LintRun>>;
  readonly cancel: (projectPath: string, tool: LintTool) => Promise<LintResult<{ readonly cancelled: boolean }>>;
  readonly plan: (projectPath: string, request: LintPlanRequest) => Promise<LintResult<LintPlan>>;
  readonly apply: (projectPath: string, request: LintApplyRequest) => Promise<LintResult<LintApplied>>;
  readonly revert: (projectPath: string, token: string, direction: 'undo' | 'redo') => Promise<LintResult<LintApplied>>;
}

export const LINT_AUDITS_TRANSPORT: LintAuditsTransport = {
  status: async (projectPath) =>
    parseLintResult(await window.avb.lintAuditsStatus(parseIpcPayload('lintAudits:status', { projectPath })), parseLintAuditsStatus),
  run: async (projectPath, request) =>
    parseLintResult(await window.avb.runLintAudits(parseIpcPayload('lintAudits:run', { projectPath, request })), parseLintRun),
  cancel: async (projectPath, tool) =>
    parseLintResult(await window.avb.cancelLintAudits(parseIpcPayload('lintAudits:cancel', { projectPath, request: { tool } })), parseLintCancelled),
  plan: async (projectPath, request) =>
    parseLintResult(await window.avb.planLintAudits(parseIpcPayload('lintAudits:plan', { projectPath, request })), parseLintPlan),
  apply: async (projectPath, request) =>
    parseLintResult(await window.avb.applyLintAudits(parseIpcPayload('lintAudits:apply', { projectPath, request })), parseLintApplied),
  revert: async (projectPath, token, direction) =>
    parseLintResult(await window.avb.revertLintAudits(parseIpcPayload('lintAudits:revert', { projectPath, request: { token, direction } })), parseLintApplied),
};
