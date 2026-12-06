// "Add recommended audits": the recommended list (shared/properties/lintAudits/lintRecommended.ts) for the project's
// tools, grouped by tool, each row its icon, a plain title, one sentence on why and the severity it is added at. Every
// row the project can add starts ticked, so one click adds the default set; untick what is not wanted. A rule the
// project already sets is shown "Already set" at its own severity, ticked and disabled: it is never replaced.
//
// Nothing is written until the person has seen the dry run. Review plans each tool's change and shows it (the shared
// plan view: files and lines, what is left alone, and the lines a config written as code needs). A tool that is not
// installed, or a rule whose plugin is missing, is installed first, after its own review; the rules are then planned
// against the installed tools and shown again before Apply writes them. The toast that follows offers Undo.
import { useState } from 'react';
import type { LintPlan, LintRecommendedState, LintTool, LintToolStatus } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CheckBox } from '../../../ui/CheckBox';
import { CloseIcon } from '../../../ui/Icons';
import Popup from '../../../ui/Popup';
import { SkeletonRows, Skeleton } from '../../../ui/Skeleton';
import { CUSTOM_AUDIT_ICON_COMPONENTS } from '../AuditIcons';
import { applyLintPlan, lintFailureToast, planLintChange, undoableToast } from './lintChanges';
import { useLintAuditsState } from './lintAuditsStore';
import { LintPlanReview } from './LintPlanReview';
import { SEVERITY_KEYS, toolName } from './lintText';

/** Placeholder rows while the plans are made. */
const PLANNING_SKELETON_ROWS = 4;

type Step =
  | { readonly kind: 'choose' }
  | { readonly kind: 'planning' }
  | { readonly kind: 'review'; readonly plans: readonly ToolPlan[]; readonly wiring: ReadonlySet<LintTool> }
  | { readonly kind: 'applying' };

/** One tool's dry run: its install first, or the rules it adds. */
export interface ToolPlan {
  readonly tool: LintTool;
  readonly kind: 'install' | 'add';
  readonly plan: LintPlan;
  /** The recommended entries picked for this tool. */
  readonly ids: readonly string[];
  /** Their rule ids, to tell what the plan skips from what it adds. */
  readonly ruleIds: readonly string[];
}

export function RecommendedPicker(props: {
  readonly projectPath: string;
  /** The tools to offer; every tool when absent. */
  readonly tools?: readonly LintTool[];
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const lint = useLintAuditsState();
  const tools = (lint.status.kind === 'ready' ? lint.status.status.tools : []).filter(
    (entry) => (props.tools === undefined || props.tools.includes(entry.tool)) && entry.recommended.length > 0,
  );
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(tools.flatMap((entry) => available(entry).map((item) => item.id))));
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const count = picked.size;
  const toggle = (id: string): void =>
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  const review = async (): Promise<void> => {
    setStep({ kind: 'planning' });
    const plans = await planAll(props.projectPath, tools, picked, translate);
    if (plans === undefined) {
      setStep({ kind: 'choose' });
      return;
    }
    setStep({ kind: 'review', plans, wiring: new Set(plans.flatMap((entry) => (entry.plan.wiring?.mode === 'apply' ? [entry.tool] : []))) });
  };
  const apply = async (plans: readonly ToolPlan[], wiring: ReadonlySet<LintTool>, close: () => void): Promise<void> => {
    setStep({ kind: 'applying' });
    const installs = plans.filter((entry) => entry.kind === 'install');
    if (installs.length > 0) {
      for (const entry of installs) {
        const installed = await applyLintPlan(props.projectPath, entry.plan, undefined);
        if (!installed.ok) {
          lintFailureToast(installed.error, translate);
          setStep({ kind: 'review', plans, wiring });
          return;
        }
      }
      // The tools are installed: the rules are planned against them and shown again before anything else is written.
      await review();
      return;
    }
    const tokens: string[] = [];
    let added = 0;
    for (const entry of plans) {
      const applied = await applyLintPlan(props.projectPath, entry.plan, wiring.has(entry.tool) ? 'approved' : undefined);
      if (!applied.ok) {
        lintFailureToast(applied.error, translate);
        break;
      }
      if (applied.value.undo !== undefined) {
        tokens.push(applied.value.undo);
      }
      added += addedCount(entry);
    }
    if (tokens.length > 0) {
      undoableToast(props.projectPath, translate('auditsUi.lint.toast.added', { count: added }), tokens, translate);
    }
    close();
  };
  return (
    <Popup className="modal lint-picker-dialog" label={translate('auditsUi.lint.picker.title')} onClose={props.onClose}>
      {({ close }) => (
        <>
          <div className="modal-header lint-picker-header">
            <h4>{translate('auditsUi.lint.picker.title')}</h4>
            <button type="button" className="ghost" aria-label={translate('ui.close')} data-tooltip={translate('ui.close')} onClick={close}>
              <CloseIcon size={13} />
            </button>
          </div>
          {step.kind === 'choose' && (
            <>
              <div className="modal-body lint-picker-body">
                <p className="lint-plan-summary">{translate('auditsUi.lint.picker.intro')}</p>
                {tools.map((entry) => (
                  <ToolGroup
                    key={entry.tool}
                    status={entry}
                    picked={picked}
                    onToggle={toggle}
                    onPickAll={(ids, change) => setPicked(withAll(picked, ids, change))}
                  />
                ))}
              </div>
              <div className="modal-footer lint-picker-footer">
                <span className="lint-picker-count" role="status">
                  {translate('auditsUi.lint.picker.count', { count })}
                </span>
                <button onClick={close}>{translate('ui.cancel')}</button>
                <button className="primary" disabled={count === 0} onClick={() => void review()}>
                  {translate('auditsUi.lint.picker.review')}
                </button>
              </div>
            </>
          )}
          {(step.kind === 'planning' || step.kind === 'applying') && (
            <div className="modal-body lint-picker-body" aria-busy="true">
              <SkeletonRows count={PLANNING_SKELETON_ROWS} row={() => <Skeleton height="28px" radius="8px" />} />
            </div>
          )}
          {step.kind === 'review' && (
            <>
              <div className="modal-body lint-picker-body">
                {step.plans.map((entry) => (
                  <LintPlanReview
                    key={`${entry.tool}:${entry.kind}`}
                    tool={entry.tool}
                    plan={entry.plan}
                    heading={
                      entry.kind === 'install'
                        ? translate('auditsUi.lint.picker.installFirst', { tool: toolName(entry.tool), count: entry.ids.length })
                        : translate('auditsUi.lint.picker.adds', { tool: toolName(entry.tool), count: addedCount(entry) })
                    }
                    wiringApproved={step.wiring.has(entry.tool)}
                    onWiring={(choice) => setStep({ ...step, wiring: withAll(step.wiring, [entry.tool], choice === 'approved' ? 'add' : 'remove') })}
                  />
                ))}
              </div>
              <div className="modal-footer lint-picker-footer">
                <button onClick={() => setStep({ kind: 'choose' })}>{translate('auditsUi.lint.picker.back')}</button>
                <button className="primary" onClick={() => void apply(step.plans, step.wiring, close)}>
                  {step.plans.some((entry) => entry.kind === 'install') ? translate('auditsUi.lint.install.apply') : translate('auditsUi.lint.picker.apply')}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Popup>
  );
}

/** How many of a tool's picked rules its plan adds: the picked ones it does not skip (set meanwhile). */
function addedCount(entry: ToolPlan): number {
  const skipped = new Set(entry.plan.skipped.map((item) => item.ruleId));
  return entry.ruleIds.filter((ruleId) => !skipped.has(ruleId)).length;
}

/** The entries of a tool the project can add. */
function available(status: LintToolStatus): readonly LintRecommendedState[] {
  return status.recommended.filter((entry) => entry.state === 'available');
}

function withAll<T>(current: ReadonlySet<T>, values: readonly T[], change: 'add' | 'remove'): ReadonlySet<T> {
  const next = new Set(current);
  for (const value of values) {
    if (change === 'add') {
      next.add(value);
    } else {
      next.delete(value);
    }
  }
  return next;
}

/**
 * Each tool's dry run for the picked entries: an install when the tool or a plugin a picked entry needs is missing,
 * else the rules it adds. Undefined after a failure, which was a toast.
 */
async function planAll(
  projectPath: string,
  tools: readonly LintToolStatus[],
  picked: ReadonlySet<string>,
  translate: Translator,
): Promise<readonly ToolPlan[] | undefined> {
  const plans: ToolPlan[] = [];
  for (const status of tools) {
    const entries = status.recommended.filter((entry) => picked.has(entry.id) && entry.state === 'available');
    const ids = entries.map((entry) => entry.id);
    if (ids.length === 0) {
      continue;
    }
    const needsInstall =
      status.setup.state === 'not-installed' || status.recommended.some((entry) => ids.includes(entry.id) && entry.missingPackages.length > 0);
    const planned = await planLintChange(
      projectPath,
      needsInstall ? { kind: 'install', tool: status.tool, recommendedIds: ids } : { kind: 'add-recommended', tool: status.tool, ids },
    );
    if (!planned.ok) {
      lintFailureToast(planned.error, translate);
      return undefined;
    }
    plans.push({ tool: status.tool, kind: needsInstall ? 'install' : 'add', plan: planned.value, ids, ruleIds: entries.map((entry) => entry.ruleId) });
  }
  return plans;
}

function ToolGroup(props: {
  readonly status: LintToolStatus;
  readonly picked: ReadonlySet<string>;
  readonly onToggle: (id: string) => void;
  readonly onPickAll: (ids: readonly string[], change: 'add' | 'remove') => void;
}) {
  const translate = useTranslate();
  const ids = available(props.status).map((entry) => entry.id);
  const all = ids.length > 0 && ids.every((id) => props.picked.has(id));
  const name = toolName(props.status.tool);
  return (
    <section className="lint-picker-group" aria-label={name}>
      <div className="lint-picker-group-heading">
        <h5>{name}</h5>
        {ids.length > 0 && (
          <button type="button" className="audits-link" onClick={() => props.onPickAll(ids, all ? 'remove' : 'add')}>
            {all ? translate('auditsUi.lint.picker.none') : translate('auditsUi.lint.picker.all')}
          </button>
        )}
      </div>
      {props.status.recommended.map((entry) => {
        const Icon = CUSTOM_AUDIT_ICON_COMPONENTS[entry.icon];
        const set = entry.state === 'already-set';
        return (
          <CheckBox
            key={entry.id}
            className="lint-picker-row"
            label={entry.title}
            checked={set || props.picked.has(entry.id)}
            disabled={set}
            onToggle={() => props.onToggle(entry.id)}
          >
            <span className="lint-picker-icon" aria-hidden="true">
              <Icon size={14} />
            </span>
            <span className="lint-picker-text">
              <span className="lint-picker-title">{entry.title}</span>
              <span className="lint-picker-why">{entry.why}</span>
            </span>
            <span className={`lint-severity-chip ${set ? 'set' : entry.severity}`}>
              {set
                ? translate('auditsUi.lint.picker.alreadySet', { severity: translate(SEVERITY_KEYS[entry.currentSeverity ?? 'off']) })
                : translate(SEVERITY_KEYS[entry.severity])}
            </span>
          </CheckBox>
        );
      })}
    </section>
  );
}
