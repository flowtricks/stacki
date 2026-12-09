// Silencing one finding of the project's own ESLint, Oxlint or Stylelint (docs/lint-audits.md, "Silencing"), with the
// tool's own mechanism so the command line agrees with Stacki: a disable comment above the line, one at the start of
// the file, or the rule turned off in the config. Each choice is a dry run made as the dialog opens (main places the
// comment, or says there is no safe place), shown as the diff it would write, and applied only as that very plan; a
// toast then offers Undo. Lighthouse CI has no comments: only "everywhere" (its assertion off) is offered.
import { useCallback, useEffect, useState } from 'react';
import {
  LINT_SILENCE_TOOLS,
  type LintFinding,
  type LintOperation,
  type LintPlan,
  type LintResult,
  type LintSilenceTool,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChangeReview } from '../../../ui/settingsSource/ChangeReview';
import { Skeleton } from '../../../ui/Skeleton';
import { SILENCE_SCOPES, SilenceDialog, type SilenceChoice, type SilenceScope } from '../SilenceDialog';
import { applyLintPlan, lintFailureToast, planLintChange, undoableToast } from './lintChanges';
import { lintErrorText, toolName } from './lintText';

export interface LintSilenceTarget {
  readonly finding: LintFinding;
  /** The rule's title as its row shows it. */
  readonly title: string;
}

/** The dialog; `onTurnOff` takes over for a rule whose config needs the wiring step first (the plan dialog asks for it). */
export function LintSilenceDialog(props: {
  readonly projectPath: string;
  readonly target: LintSilenceTarget;
  readonly onTurnOff: () => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const { finding } = props.target;
  const plans = usePlans(props.projectPath, finding);
  const [shown, setShown] = useState<{ readonly scope: SilenceScope; readonly reason: string | undefined }>({ scope: 'spot', reason: undefined });
  const ensure = plans.ensure;
  // Stable, so the dialog tells it only when the choice or the reason really changes.
  const onChoice = useCallback((scope: SilenceScope, reason: string | undefined) => setShown({ scope, reason }), []);
  // The plan for what is shown, asked for a moment after the reason stops changing.
  useEffect(() => {
    const timer = setTimeout(() => void ensure(shown.scope, shown.reason), REASON_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [ensure, shown.scope, shown.reason]);
  const file = finding.file === undefined ? undefined : finding.file.split('/').pop();
  const place = finding.file === undefined ? finding.page : finding.line === undefined ? file : `${file}:${finding.line}`;
  const choices: readonly SilenceChoice[] = SILENCE_SCOPES.map((scope) => ({
    scope,
    label: translate(SCOPE_LABELS[scope]),
    hint: hintOf(scope, finding, translate),
    unavailable: unavailableOf(plans.get(scope, undefined), finding, scope, translate),
    reason: scope === 'everywhere' ? 'not-kept' : 'kept',
  }));
  return (
    <SilenceDialog
      subject={props.target.title}
      place={place}
      choices={choices}
      onChoice={onChoice}
      preview={(scope, reason) => {
        const planned = plans.get(scope, reason) ?? plans.get(scope, undefined);
        if (planned === undefined || planned === 'pending') {
          return (
            <div className="silence-preview" aria-busy="true">
              <Skeleton height="64px" radius="8px" />
            </div>
          );
        }
        return planned.ok ? <ChangeReview changes={planned.value.changes} /> : undefined;
      }}
      onSilence={async (scope, reason) => {
        const planned = await plans.ensure(scope, reason);
        if (!planned.ok) {
          lintFailureToast(planned.error, translate);
          return false;
        }
        if (planned.value.wiring !== undefined) {
          props.onTurnOff();
          return true;
        }
        const applied = await applyLintPlan(props.projectPath, planned.value, undefined);
        if (!applied.ok) {
          lintFailureToast(applied.error, translate);
          return false;
        }
        undoableToast(
          props.projectPath,
          translate('auditsUi.silence.done', { title: props.target.title }),
          applied.value.undo === undefined ? [] : [applied.value.undo],
          translate,
        );
        return true;
      }}
      onClose={props.onClose}
    />
  );
}

/** How long the reason must stay still before its comment is planned again. */
const REASON_SETTLE_MS = 300;

const SCOPE_LABELS = {
  spot: 'auditsUi.silence.scope.spot',
  file: 'auditsUi.silence.scope.file',
  everywhere: 'auditsUi.silence.scope.everywhere',
} as const;

function hintOf(scope: SilenceScope, finding: LintFinding, translate: Translator): string {
  const file = finding.file?.split('/').pop() ?? '';
  switch (scope) {
    case 'spot':
      return translate('auditsUi.silence.hint.spot', { line: finding.line ?? 1, file });
    case 'file':
      return translate('auditsUi.silence.hint.file', { file });
    case 'everywhere':
      return translate('auditsUi.silence.hint.everywhere', { tool: toolName(finding.tool) });
    default: {
      const exhaustive: never = scope;
      return exhaustive;
    }
  }
}

/** Why a choice cannot be had: the tool has no comments, the plan found no safe place, or the rule is set in code. */
function unavailableOf(planned: Planned | undefined, finding: LintFinding, scope: SilenceScope, translate: Translator): string | undefined {
  if (scope !== 'everywhere' && silenceTool(finding) === undefined) {
    return translate('auditsUi.silence.unavailable.tool', { tool: toolName(finding.tool) });
  }
  if (planned === undefined || planned === 'pending' || planned.ok) {
    return undefined;
  }
  const code = planned.error.code;
  if (code === 'unsupported') {
    return translate('auditsUi.silence.unavailable.place');
  }
  if (code === 'set-in-code') {
    return translate('auditsUi.silence.unavailable.code', { file: planned.error.detail ?? '' });
  }
  return code === 'nothing-to-do' ? translate('auditsUi.silence.unavailable.already') : lintErrorText(planned.error, translate);
}

/** The finding's tool when it reads disable comments and the finding has a line to put one at. */
function silenceTool(finding: LintFinding): LintSilenceTool | undefined {
  if (finding.file === undefined || finding.line === undefined) {
    return undefined;
  }
  return LINT_SILENCE_TOOLS.find((tool) => tool === finding.tool);
}

/** The operation a choice writes; undefined when the finding cannot take it. */
function operationOf(finding: LintFinding, scope: SilenceScope, reason: string | undefined): LintOperation | undefined {
  if (scope === 'everywhere') {
    return { kind: 'set-severity', tool: finding.tool, ruleId: finding.ruleId, severity: 'off' };
  }
  const tool = silenceTool(finding);
  if (tool === undefined || finding.file === undefined || finding.line === undefined) {
    return undefined;
  }
  const base = { kind: 'silence', tool, ruleId: finding.ruleId, file: finding.file, line: finding.line, scope: scope === 'spot' ? 'line' : 'file' } as const;
  return reason === undefined ? base : { ...base, reason };
}

type Planned = LintResult<LintPlan> | 'pending';

function keyOf(scope: SilenceScope, reason: string | undefined): string {
  return `${scope}\u0000${reason ?? ''}`;
}

/**
 * The dry runs the dialog has asked for, by choice and reason. Every choice is planned without a reason as it opens,
 * which also says which choices can be had; a reason is planned when it settles, and once more on Silence when it
 * has not been yet. A plan that answers after the dialog closed is dropped.
 */
function usePlans(projectPath: string, finding: LintFinding) {
  const [plans, setPlans] = useState<ReadonlyMap<string, Planned>>(new Map());
  const [store] = useState(() => planStore(projectPath, finding, (key, value) => setPlans((current) => new Map(current).set(key, value))));
  useEffect(() => {
    store.open();
    return store.close;
  }, [store]);
  return { get: (scope: SilenceScope, reason: string | undefined): Planned | undefined => plans.get(keyOf(scope, reason)), ensure: store.ensure };
}

/** The plans asked for, outside React: one request per choice and reason, answered into `onPlanned` while the dialog is open. */
function planStore(projectPath: string, finding: LintFinding, onPlanned: (key: string, value: Planned) => void) {
  const asked = new Map<string, Promise<LintResult<LintPlan>>>();
  let open = false;
  const ensure = (scope: SilenceScope, reason: string | undefined): Promise<LintResult<LintPlan>> => {
    const key = keyOf(scope, reason);
    const pending = asked.get(key);
    if (pending !== undefined) {
      return pending;
    }
    const operation = operationOf(finding, scope, reason);
    const planning: Promise<LintResult<LintPlan>> =
      operation === undefined ? Promise.resolve({ ok: false, error: { code: 'unsupported' } }) : planLintChange(projectPath, operation);
    asked.set(key, planning);
    onPlanned(key, 'pending');
    void planning.then((result) => {
      if (open) {
        onPlanned(key, result);
      }
    });
    return planning;
  };
  return {
    ensure,
    open: (): void => {
      open = true;
      for (const scope of SILENCE_SCOPES) {
        void ensure(scope, undefined);
      }
    },
    close: (): void => {
      open = false;
    },
  };
}
