// "Add recommended audits": the recommended list (shared/properties/lintAudits/lintRecommended.ts) for the project's
// tools, grouped by tool and, under each tool, by category (the list is long and has no cap), each row its icon, a plain title, one sentence on why and the severity it is added at. Every
// row the project can add starts ticked, so one click adds the default set; untick what is not wanted. Each addable row's
// severity is a choice (Error or Warning, SeverityTag.tsx), starting at the recommended one; changing it never ticks or
// unticks the row, and the add carries only the choices that differ (`severities`). A rule the project already sets is
// shown "Already set" at its own severity, ticked and disabled: it is never replaced. The footer counts what will be
// added and how many at each severity; the review lists each added rule with the severity it is written at.
//
// Nothing is written until the person has seen the dry run. Review plans each tool's change and shows it (the shared
// plan view: files and lines, what is left alone, and the lines a config written as code needs). A tool that is not
// installed, or a rule whose plugin is missing, is installed first, after its own review; the rules are then planned
// against the installed tools and shown again before Apply writes them. The toast that follows offers Undo.
import { useState } from 'react';
import { LINT_CATEGORIES } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type {
  LintAuditIcon,
  LintFindingSeverity,
  LintPlan,
  LintRecommendedState,
  LintResult,
  LintSeverityChoices,
  LintTool,
  LintToolStatus,
} from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import type { Translator } from '../../../../shared/properties/i18n/messageRef';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CheckBox } from '../../../ui/CheckBox';
import { CloseIcon } from '../../../ui/Icons';
import InfoHint from '../../../ui/InfoHint';
import { LoaderDots } from '../../../ui/LoaderDots';
import Popup from '../../../ui/Popup';
import { SkeletonRows, Skeleton } from '../../../ui/Skeleton';
import { LINT_AUDIT_ICON_COMPONENTS } from '../AuditIcons';
import { applyLintPlan, lintFailureToast, planLintChange, undoableToast } from './lintChanges';
import { useLintAuditsState } from './lintAuditsStore';
import { InstallNote, LintPlanReview } from './LintPlanReview';
import { LintToolLogo } from './LintToolLogo';
import { LINT_CATEGORY_KEYS, SEVERITY_KEYS, toolName } from './lintText';
import { SeverityDropdown, SeverityTag } from './SeverityTag';

/** The severities a recommended rule can be added at: a rule that is not wanted is unticked, so Off is not offered. */
const ADD_SEVERITIES: readonly LintFindingSeverity[] = ['error', 'warning'];

/** Placeholder rows while the plans are made. */
const PLANNING_SKELETON_ROWS = 4;

type Step =
  | { readonly kind: 'choose' }
  | { readonly kind: 'planning' }
  | { readonly kind: 'review'; readonly plans: readonly ToolPlan[]; readonly wiring: ReadonlySet<LintTool> }
  | { readonly kind: 'applying'; readonly installing: boolean };

/** One tool's dry run: its install first, or the rules it adds. */
export interface ToolPlan {
  readonly tool: LintTool;
  readonly kind: 'install' | 'add';
  readonly plan: LintPlan;
  /** The recommended entries picked for this tool. */
  readonly ids: readonly string[];
  /** Their rule ids, to tell what the plan skips from what it adds. */
  readonly ruleIds: readonly string[];
  /** Each picked rule as the review lists it: its icon, title and the severity it is added at. */
  readonly picks: readonly PickedRule[];
}

export interface PickedRule {
  readonly ruleId: string;
  readonly title: string;
  readonly icon: LintAuditIcon;
  readonly severity: LintFindingSeverity;
}

/** An entry's severity in the picker: the person's choice, else the recommended one. */
type SeverityOf = (entry: LintRecommendedState) => LintFindingSeverity;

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
  // Only the rows whose severity was changed; every other row is added at its recommended severity.
  const [chosen, setChosen] = useState<ReadonlyMap<string, LintFindingSeverity>>(new Map());
  const [step, setStep] = useState<Step>({ kind: 'choose' });
  const count = picked.size;
  const severityOf: SeverityOf = (entry) => chosen.get(entry.id) ?? entry.severity;
  const choose = (entry: LintRecommendedState, severity: LintFindingSeverity): void =>
    setChosen((current) => {
      const next = new Map(current);
      if (severity === entry.severity) {
        next.delete(entry.id);
      } else {
        next.set(entry.id, severity);
      }
      return next;
    });
  const pickedEntries = tools.flatMap((entry) => available(entry).filter((item) => picked.has(item.id)));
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
    const plans = await planAll(props.projectPath, tools, picked, severityOf, translate);
    if (plans === undefined) {
      setStep({ kind: 'choose' });
      return;
    }
    setStep({ kind: 'review', plans, wiring: new Set(plans.flatMap((entry) => (entry.plan.wiring?.mode === 'apply' ? [entry.tool] : []))) });
  };
  const apply = async (plans: readonly ToolPlan[], wiring: ReadonlySet<LintTool>, close: () => void): Promise<void> => {
    const installs = plans.filter((entry) => entry.kind === 'install');
    setStep({ kind: 'applying', installing: installs.length > 0 });
    if (installs.length > 0) {
      for (const [position, entry] of installs.entries()) {
        const current = await planAfterEarlierWrites(props.projectPath, entry.plan, position);
        const installed = current.ok ? await applyLintPlan(props.projectPath, current.value, undefined) : current;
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
    for (const [position, entry] of plans.entries()) {
      const current = await planAfterEarlierWrites(props.projectPath, entry.plan, position);
      const applied = current.ok ? await applyLintPlan(props.projectPath, current.value, wiring.has(entry.tool) ? 'approved' : undefined) : current;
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
                    severityOf={severityOf}
                    onSeverity={choose}
                    onToggle={toggle}
                    onPickAll={(ids, change) => setPicked(withAll(picked, ids, change))}
                  />
                ))}
              </div>
              <div className="modal-footer lint-picker-footer">
                <span className="lint-picker-count" role="status">
                  <span className="lint-picker-count-text">{translate('auditsUi.lint.picker.count', { count })}</span>
                  <SeverityCounts severities={pickedEntries.map(severityOf)} />
                </span>
                <button onClick={close}>{translate('ui.cancel')}</button>
                <button className="primary" disabled={count === 0} onClick={() => void review()}>
                  {translate('auditsUi.lint.picker.review')}
                </button>
              </div>
            </>
          )}
          {step.kind === 'applying' && step.installing && (
            // An install runs the package manager and can take minutes, so it says what is happening instead of showing placeholders.
            <div className="modal-body lint-picker-body lint-picker-installing" role="status" aria-busy="true">
              <LoaderDots dotPx={5} />
              <span>{translate('auditsUi.lint.picker.installing')}</span>
            </div>
          )}
          {(step.kind === 'planning' || (step.kind === 'applying' && !step.installing)) && (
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
                    kind={entry.kind}
                    count={entry.kind === 'install' ? entry.ids.length : addedCount(entry)}
                    added={entry.kind === 'add' ? addedPicks(entry) : []}
                    wiringApproved={step.wiring.has(entry.tool)}
                    onWiring={(choice) => setStep({ ...step, wiring: withAll(step.wiring, [entry.tool], choice === 'approved' ? 'add' : 'remove') })}
                  />
                ))}
                <InstallNote plans={step.plans.map((entry) => entry.plan)} />
              </div>
              <div className="modal-footer lint-picker-footer">
                <button onClick={() => setStep({ kind: 'choose' })}>{translate('auditsUi.lint.picker.back')}</button>
                <button className="primary" data-review-apply="" onClick={() => void apply(step.plans, step.wiring, close)}>
                  {applyLabel(step.plans, translate)}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Popup>
  );
}

/**
 * The review's main button says what it does. Installs run first and the rules are shown again after them, so a review
 * with an install says how many packages it installs; one that only adds says how many audits it adds.
 */
function applyLabel(plans: readonly ToolPlan[], translate: Translator): string {
  const installs = plans.filter((entry) => entry.kind === 'install');
  if (installs.length > 0) {
    const packages = installs.reduce((sum, entry) => sum + (entry.plan.install?.packages.length ?? 0), 0);
    return packages > 0 ? translate('auditsUi.lint.picker.installPackages', { count: packages }) : translate('auditsUi.lint.install.apply');
  }
  const added = plans.reduce((sum, entry) => sum + addedCount(entry), 0);
  return added > 0 ? translate('auditsUi.lint.picker.addAudits', { count: added }) : translate('auditsUi.lint.picker.apply');
}

/** How many of a tool's picked rules its plan adds: the picked ones it does not skip (set meanwhile). */
function addedCount(entry: ToolPlan): number {
  return addedPicks(entry).length;
}

/** The picked rules a tool's plan adds, with the severity each is written at. */
function addedPicks(entry: ToolPlan): readonly PickedRule[] {
  const skipped = new Set(entry.plan.skipped.map((item) => item.ruleId));
  return entry.picks.filter((pick) => !skipped.has(pick.ruleId));
}

/** Beside the footer's count: how many will be added at each severity, as the tags (none when nothing is picked). */
function SeverityCounts(props: { readonly severities: readonly LintFindingSeverity[] }) {
  const translate = useTranslate();
  return (
    <>
      {ADD_SEVERITIES.map((severity) => {
        const count = props.severities.filter((candidate) => candidate === severity).length;
        if (count === 0) {
          return undefined;
        }
        return (
          <span key={severity} className="lint-picker-count-tag" data-severity-count={severity} data-tooltip={translate(SEVERITY_KEYS[severity])}>
            <SeverityTag severity={severity} text={String(count)} />
          </span>
        );
      })}
    </>
  );
}

/** The severities an add carries: only the picked entries whose chosen severity differs from the recommended one. */
export function severityChoices(entries: readonly LintRecommendedState[], severityOf: SeverityOf): LintSeverityChoices {
  const choices: Record<string, LintFindingSeverity> = {};
  for (const entry of entries) {
    const severity = severityOf(entry);
    if (severity !== entry.severity) {
      choices[entry.id] = severity;
    }
  }
  return choices;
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
 * The plan to apply for the tool at `position` in one go. The project's revision covers package.json and every tool's
 * config, so each write moves it: a plan made before an earlier write would be refused as "changed meanwhile". The
 * first plan is the one the person reviewed; the later ones are made again from the same operation, against the
 * revision the writes before them left.
 */
async function planAfterEarlierWrites(projectPath: string, reviewed: LintPlan, position: number): Promise<LintResult<LintPlan>> {
  return position === 0 ? { ok: true, value: reviewed } : planLintChange(projectPath, reviewed.operation);
}

/**
 * Each tool's dry run for the picked entries: an install when the tool or a plugin a picked entry needs is missing,
 * else the rules it adds. Undefined after a failure, which was a toast.
 */
async function planAll(
  projectPath: string,
  tools: readonly LintToolStatus[],
  picked: ReadonlySet<string>,
  severityOf: SeverityOf,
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
    // An install writes no rule; the adds are planned again after it, with the severities chosen here.
    const severities = severityChoices(entries, severityOf);
    const planned = await planLintChange(
      projectPath,
      needsInstall
        ? { kind: 'install', tool: status.tool, recommendedIds: ids }
        : Object.keys(severities).length === 0
          ? { kind: 'add-recommended', tool: status.tool, ids }
          : { kind: 'add-recommended', tool: status.tool, ids, severities },
    );
    if (!planned.ok) {
      lintFailureToast(planned.error, translate);
      return undefined;
    }
    plans.push({
      tool: status.tool,
      kind: needsInstall ? 'install' : 'add',
      plan: planned.value,
      ids,
      ruleIds: entries.map((entry) => entry.ruleId),
      picks: entries.map((entry) => ({ ruleId: entry.ruleId, title: entry.title, icon: entry.icon, severity: severityOf(entry) })),
    });
  }
  return plans;
}

function ToolGroup(props: {
  readonly status: LintToolStatus;
  readonly picked: ReadonlySet<string>;
  readonly severityOf: SeverityOf;
  readonly onSeverity: (entry: LintRecommendedState, severity: LintFindingSeverity) => void;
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
        <LintToolLogo tool={props.status.tool} size={16} />
        <span className="lint-picker-group-title">
          <h5>{name}</h5>
          {/* Oxlint reads an .astro file's scripts only: markup rules are ESLint's (eslint-plugin-astro). */}
          {props.status.tool === 'oxlint' && <InfoHint text={translate('auditsUi.lint.oxlint.astroInfo')} />}
        </span>
        {ids.length > 0 && (
          <button type="button" className="audits-link" onClick={() => props.onPickAll(ids, all ? 'remove' : 'add')}>
            {all ? translate('auditsUi.lint.picker.none') : translate('auditsUi.lint.picker.all')}
          </button>
        )}
      </div>
      {recommendedByCategory(props.status.recommended).map(([category, entries]) => (
        <div key={category} className="lint-picker-category" role="group" aria-label={translate(LINT_CATEGORY_KEYS[category])}>
          <h6 className="lint-picker-category-heading">{translate(LINT_CATEGORY_KEYS[category])}</h6>
          {entries.map((entry) => {
            const Icon = LINT_AUDIT_ICON_COMPONENTS[entry.icon];
            const set = entry.state === 'already-set';
            // The severity sits beside the checkbox, not inside it: a dropdown is a button and cannot sit in one.
            return (
              <div key={entry.id} className={`lint-picker-row ${set ? 'set' : ''}`} data-recommended={entry.id}>
                <CheckBox
                  className="lint-picker-check"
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
                </CheckBox>
                {set ? (
                  <SeverityTag
                    severity={entry.currentSeverity ?? 'off'}
                    text={translate('auditsUi.lint.picker.alreadySet', { severity: translate(SEVERITY_KEYS[entry.currentSeverity ?? 'off']) })}
                  />
                ) : (
                  <SeverityDropdown<LintFindingSeverity>
                    ariaLabel={translate('auditsUi.lint.severityFor', { title: entry.title })}
                    value={props.severityOf(entry)}
                    choices={ADD_SEVERITIES}
                    onChange={(severity) => props.onSeverity(entry, severity)}
                  />
                )}
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** A tool's recommended rows by category, in LINT_CATEGORIES order, each category's rows in catalog order; empty categories left out. */
export function recommendedByCategory(
  entries: readonly LintRecommendedState[],
): readonly (readonly [LintRecommendedState['category'], readonly LintRecommendedState[]])[] {
  const groups = LINT_CATEGORIES.map((category) => [category, entries.filter((entry) => entry.category === category)] as const);
  return groups.filter(([, list]) => list.length > 0);
}
