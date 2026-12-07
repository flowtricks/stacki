// Keeps the project's own lint audits current, on the same triggers as Stacki's static audits (useAuditRunner.ts): when
// the project, the scope (Site / This page), the open file, its saved checksum or files on disk change, and on Re-audit.
// ESLint, Oxlint and Stylelint run debounced, each tool never twice at once (main stops a tool's older run when a newer one
// starts, and this side drops any answer that is not the newest), over the whole project or only the open file.
// Lighthouse CI measures built pages, so it runs only when the person asks (runLighthouse). The tools' setup is read
// once per project, again on Re-audit and when a config file changes on disk; a change made from Stacki brings its own.
import { useEffect, useRef } from 'react';
import { LINT_TOOLS, type LintRunScope, type LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { onFilesChanged } from '../../../ipc/appBridge';
import { reportActionToast } from '../../../ui/errorNotices';
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { relativeTo } from '../auditScope';
import { auditState, useAuditState } from '../auditStore';
import { LINT_AUDITS_TRANSPORT } from './lintAuditsBridge';
import { lintAuditsState, lintToolStatus, resetLintAuditsState, updateLintAuditsState, updateLintRun, useLintAuditsState } from './lintAuditsStore';
import { lintErrorText, toolName } from './lintText';

/** How long the static tools wait after the last trigger, as the built-in audit does. */
const DEBOUNCE_MS = 800;
/** A static tool's deadline: a large project's whole-site lint takes a while, never this long. */
export const STATIC_RUN_DEADLINE_MS = 10 * 60_000;
/** Lighthouse CI's deadline: it builds and measures pages, which takes minutes on a slow site. */
export const LIGHTHOUSE_DEADLINE_MS = 20 * 60_000;

/** The tools that run on every trigger (Oxlint only where the project offers it: toolRuns); Lighthouse CI is on demand only. */
const STATIC_TOOLS: readonly LintTool[] = ['eslint', 'oxlint', 'stylelint'];

// The newest run of each tool: a reply for an older one, arriving late, is dropped.
const newestRun: Record<LintTool, number> = { eslint: 0, oxlint: 0, stylelint: 0, lighthouse: 0 };
// The newest status read: an older read's answer never replaces a newer one's.
let newestStatus = 0;

export interface LintAuditRunnerInput {
  readonly projectPath: string;
  /** The open file, absolute. */
  readonly openPath: string | undefined;
  /** The open page's saved checksum: a save moves it. */
  readonly saved: string | undefined;
}

export function useLintAuditRunner(input: LintAuditRunnerInput): void {
  const translate = useTranslate();
  const { projectPath, openPath, saved } = input;
  const { scope, request } = useAuditState();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef({ ...input, translate });
  latest.current = { ...input, translate };
  const lintStatus = useLintAuditsState().status;
  // The tools' revision once read: a new one (a config changed) runs the tools again.
  const status = lintStatus.kind === 'ready' ? lintStatus.status.revision : undefined;
  const firstRequest = useRef<number | undefined>(request);

  useEffect(() => {
    resetLintAuditsState(projectPath);
    firstRequest.current = undefined;
    void refreshLintStatus(projectPath, latest.current.translate);
  }, [projectPath]);

  useEffect(() => {
    // Re-audit reads the tools' setup again too; the first value is the project's opening read above.
    if (firstRequest.current === undefined) {
      firstRequest.current = request;
      return;
    }
    if (firstRequest.current !== request) {
      firstRequest.current = request;
      void refreshLintStatus(projectPath, latest.current.translate);
    }
  }, [projectPath, request]);

  useEffect(() => {
    const schedule = (): void => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        context = { openPath: latest.current.openPath, translate: latest.current.translate };
        rerunStaticTools(latest.current.projectPath);
      }, DEBOUNCE_MS);
    };
    schedule();
    const off = onFilesChanged((event) => {
      if (event.files.some(isToolConfigFile)) {
        void refreshLintStatus(latest.current.projectPath, latest.current.translate);
        return; // The new status starts the runs again (its revision is a trigger).
      }
      schedule();
    });
    return () => {
      off();
      clearTimeout(timer.current);
    };
  }, [projectPath, scope, request, saved, openPath, status]);
}

// What the runner last ran with, so a change made from Settings or a dialog runs the tools as the panel would.
let context: { readonly openPath: string | undefined; readonly translate: Translator } | undefined;

/** ESLint, Oxlint and Stylelint over what the panel shows now: the whole project, or the open file on This page. */
export function rerunStaticTools(projectPath: string): void {
  const now = context;
  if (now === undefined) {
    return; // The runner has not started: it runs the tools itself when it does.
  }
  const scope: LintRunScope =
    auditState().scope === 'page' && now.openPath !== undefined ? { kind: 'file', file: relativeTo(projectPath, now.openPath) } : { kind: 'project' };
  for (const tool of STATIC_TOOLS) {
    void runLintTool(projectPath, tool, scope, now.translate);
  }
}

/** A config, Stacki's include or package.json changed on disk: the tools' setup may have changed. */
export function isToolConfigFile(file: string): boolean {
  const name = file.split(/[\\/]/).pop() ?? file;
  return /^(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.[a-z]+)?|eslint\.stacki\.(json|mjs)|\.oxlintrc\.jsonc?|oxlint\.config\.m?ts|vite\.config\.[cm]?[jt]s|stylelint\.config\.[cm]?[jt]s|\.stylelintrc(\.[a-z]+)?|stylelint\.stacki\.json|\.?lighthouserc(\.[a-z]+)?|lighthouserc\.stacki\.json|package\.json)$/.test(
    name,
  );
}

/** Reads the tools' setup again; a failure is a toast and keeps what was shown. */
export async function refreshLintStatus(projectPath: string, translate: Translator): Promise<void> {
  newestStatus += 1;
  const mine = newestStatus;
  let read;
  try {
    read = await LINT_AUDITS_TRANSPORT.status(projectPath);
  } catch (error: unknown) {
    read = { ok: false as const, error: { code: 'failed' as const, detail: error instanceof Error ? error.message : String(error) } };
  }
  if (mine !== newestStatus || lintAuditsState().projectPath !== projectPath) {
    return;
  }
  if (read.ok) {
    updateLintAuditsState((current) => ({ ...current, status: { kind: 'ready', status: read.value } }));
    return;
  }
  const failure = read.error;
  updateLintAuditsState((current) => (current.status.kind === 'ready' ? current : { ...current, status: { kind: 'error', error: failure } }));
  if (failure.code !== 'no-project') {
    reportActionToast(translate('auditsUi.lint.toast.statusFailed', { error: lintErrorText(failure, translate) }), 'error', [], { key: 'lint-audits:status' });
  }
}

/** Whether a tool runs now: installed, with a config the tool reads. A Lighthouse CI run also needs Chrome. */
export function toolRuns(tool: LintTool): boolean {
  const status = lintToolStatus(lintAuditsState(), tool);
  const setup = status?.setup.state;
  return setup === 'configured' || setup === 'needs-wiring' || setup === 'needs-update';
}

/** Runs one tool; an answer that is not the newest run's is dropped, and a failure is said once as a toast. */
export async function runLintTool(projectPath: string, tool: LintTool, scope: LintRunScope, translate: Translator): Promise<void> {
  if (!toolRuns(tool)) {
    updateLintRun(tool, (current) => (current.findings.length === 0 && !current.running ? current : { ...current, running: false, findings: [] }));
    return;
  }
  newestRun[tool] += 1;
  const mine = newestRun[tool];
  updateLintRun(tool, (current) => ({ ...current, running: true }));
  let answer;
  try {
    answer = await LINT_AUDITS_TRANSPORT.run(projectPath, {
      tool,
      scope,
      deadlineMs: tool === 'lighthouse' ? LIGHTHOUSE_DEADLINE_MS : STATIC_RUN_DEADLINE_MS,
    });
  } catch (error: unknown) {
    answer = { ok: false as const, error: { code: 'failed' as const, detail: error instanceof Error ? error.message : String(error) } };
  }
  if (mine !== newestRun[tool] || lintAuditsState().projectPath !== projectPath) {
    return; // A newer run of this tool started, or the project changed: this answer is late.
  }
  if (answer.ok) {
    const run = answer.value;
    updateLintRun(tool, () => ({ running: false, findings: run.findings, finishedAt: Date.now(), problem: undefined }));
    return;
  }
  const failure = answer.error;
  updateLintRun(tool, (current) => ({ ...current, running: false, problem: failure.code === 'cancelled' ? current.problem : failure }));
  if (failure.code !== 'cancelled') {
    reportActionToast(translate('auditsUi.lint.toast.runFailed', { tool: toolName(tool), error: lintErrorText(failure, translate) }), 'error', [], {
      key: `lint-audits:run:${tool}`,
    });
  }
}

/** Lighthouse CI over the project's pages, on demand. */
export function runLighthouse(projectPath: string, translate: Translator): Promise<void> {
  return runLintTool(projectPath, 'lighthouse', { kind: 'project' }, translate);
}

/** Stops a tool's run; its answer comes back `cancelled` and is dropped. */
export async function cancelLintTool(projectPath: string, tool: LintTool): Promise<void> {
  newestRun[tool] += 1;
  updateLintRun(tool, (current) => ({ ...current, running: false }));
  try {
    await LINT_AUDITS_TRANSPORT.cancel(projectPath, tool);
  } catch {
    // Nothing to stop is the same as stopped.
  }
}

/** Every tool's findings dropped, for a tool whose setup changed so far it no longer runs. */
export function clearStaleRuns(): void {
  for (const tool of LINT_TOOLS) {
    if (!toolRuns(tool)) {
      updateLintRun(tool, (current) => (current.findings.length === 0 ? current : { ...current, findings: [], problem: undefined }));
    }
  }
}
