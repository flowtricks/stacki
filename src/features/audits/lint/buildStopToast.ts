// Why a build Stacki ran stopped, when an audit set to Error stopped it (docs/lint-audits.md, "When the site builds").
// Publish keeps no build output (it may hold credentials, electron/project/publishCommands.ts), so the reason is found
// the way the Audits panel finds it: when a publish fails with the build's npm exit and the project runs ESLint or
// Stylelint in its build, those tools run over the project; if they report Errors, one toast says so, with the first
// findings (rule and file:line) and Open Audits. Nothing else is shown and nothing is appended to a screen: the
// publish dialog's own failure stays as it was. A build that failed for any other reason gets no second toast.
import { useEffect, useRef } from 'react';
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import { LINT_BUILD_TOOLS } from '../../../../shared/properties/lintAudits/lintBuildGate';
import type { LintFinding } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { DesktopPublishState } from '../../../../shared/properties/publishState';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { reportActionToast } from '../../../ui/errorNotices';
import { lintAuditsState } from './lintAuditsStore';
import { findingPlace } from './lintText';
import { refreshLintStatus, runLintTool } from './useLintAuditRunner';

/** Findings named in the toast; the rest are counted ("and 4 more") and listed in the Audits panel. */
const TOAST_FINDINGS_SHOWN = 3;

/** A publish that failed because a command it ran through npm (the build script) exited with an error. */
export function isScriptExitFailure(state: DesktopPublishState): boolean {
  if (state.kind !== 'failed') {
    return false;
  }
  const reference = state.messageRef;
  if (reference === undefined || reference.key !== 'publish.command.exitFailed') {
    return false;
  }
  return reference.params?.['executable'] === 'npm';
}

/** The toast's words: how many rules set to Error are broken, and the first findings with their places. */
export function stoppedBuildText(errors: readonly LintFinding[], translate: Translator): string | undefined {
  if (errors.length === 0) {
    return undefined;
  }
  const rules = new Set(errors.map((finding) => `${finding.tool}\u0000${finding.ruleId}`)).size;
  const shown = errors.slice(0, TOAST_FINDINGS_SHOWN).map((finding) => {
    const place = findingPlace(finding);
    return place === undefined ? finding.ruleId : `${finding.ruleId} (${place})`;
  });
  const rest = errors.length - shown.length;
  const findings = rest > 0 ? `${shown.join(', ')}, ${translate('lintBuild.stoppedMore', { count: rest })}` : shown.join(', ');
  return translate('lintBuild.stopped', { count: rules, findings });
}

/** Runs the tools the build runs and, when they report Errors, says so in a toast; true when it did. */
export async function explainStoppedBuild(projectPath: string, translate: Translator, openAudits: (() => void) | undefined): Promise<boolean> {
  if (lintAuditsState().projectPath !== projectPath) {
    return false;
  }
  if (lintAuditsState().status.kind !== 'ready') {
    await refreshLintStatus(projectPath, translate);
  }
  const status = lintAuditsState().status;
  if (status.kind !== 'ready') {
    return false;
  }
  const gated = LINT_BUILD_TOOLS.filter((tool) => status.status.build.gates[tool].state === 'on');
  if (gated.length === 0) {
    return false;
  }
  await Promise.all(gated.map((tool) => runLintTool(projectPath, tool, { kind: 'project' }, translate)));
  const runs = lintAuditsState().runs;
  const errors = gated.flatMap((tool) => runs[tool].findings.filter((finding) => finding.severity === 'error'));
  const text = stoppedBuildText(errors, translate);
  if (text === undefined) {
    return false;
  }
  reportActionToast(text, 'error', openAudits === undefined ? [] : [{ label: translate('lintBuild.openAudits'), run: openAudits }], {
    key: 'lint-build-stopped',
  });
  return true;
}

/** Watches a publish: when one that was running fails at a script's exit, explains it if an audit stopped the build. */
export function useBuildStopToast(projectPath: string, state: DesktopPublishState, openAudits: (() => void) | undefined): void {
  const translate = useTranslate();
  const previous = useRef<DesktopPublishState['kind']>(state.kind);
  useEffect(() => {
    const was = previous.current;
    previous.current = state.kind;
    if (was === 'running' && isScriptExitFailure(state)) {
      void explainStoppedBuild(projectPath, translate, openAudits);
    }
  }, [projectPath, state, translate, openAudits]);
}
