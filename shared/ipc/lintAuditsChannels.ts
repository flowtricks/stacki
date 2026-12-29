// The lint-audits channels (docs/lint-audits.md, docs/contracts.md "Lint audits"): what each carries and answers.
// ipcPayloads.ts and ipcResults.ts read only this file, so Studio, which vendors the payloads and has no Audits panel,
// carries no more of the contract than the types, the request parsers and their bounds. The reply parsers are in
// shared/properties/lintAudits/lintAuditsReplies.ts, for the renderer's bridge.
import { object, pathText } from '../core/boundary';
import {
  parseLintApplyRequest,
  parseLintCancelRequest,
  parseLintPlanRequest,
  parseLintRevertRequest,
  parseLintRunRequest,
} from '../properties/lintAudits/lintAuditsRequests';
import type { LintApplied, LintAuditsStatus, LintPlan, LintResult, LintRun } from '../properties/lintAudits/lintAuditsTypes';

const project = { projectPath: pathText };

export const LINT_AUDITS_PAYLOADS = {
  // Which tools the project has, how far each is set up, every rule each runs and the recommended audits.
  'lintAudits:status': object({ ...project }),
  // One tool over the project or one file; a new run of the same tool stops the one before (`cancelled`).
  'lintAudits:run': object({ ...project, request: parseLintRunRequest }),
  'lintAudits:cancel': object({ ...project, request: parseLintCancelRequest }),
  // A dry run of one change, then the change itself (only the plan the person saw), and its undo and redo.
  'lintAudits:plan': object({ ...project, request: parseLintPlanRequest }),
  'lintAudits:apply': object({ ...project, request: parseLintApplyRequest }),
  'lintAudits:revert': object({ ...project, request: parseLintRevertRequest }),
} as const;

export interface LintAuditsResults {
  readonly 'lintAudits:status': LintResult<LintAuditsStatus>;
  readonly 'lintAudits:run': LintResult<LintRun>;
  readonly 'lintAudits:cancel': LintResult<{ readonly cancelled: boolean }>;
  readonly 'lintAudits:plan': LintResult<LintPlan>;
  readonly 'lintAudits:apply': LintResult<LintApplied>;
  readonly 'lintAudits:revert': LintResult<LintApplied>;
}
