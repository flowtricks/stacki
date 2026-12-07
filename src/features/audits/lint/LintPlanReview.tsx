// What a dry run shows, shared by the plan dialog and the recommended picker's review: the packages an install adds (at
// their exact versions; the command folded behind "Show command", since it repeats the list), the files and lines that
// change (the shared "Review changes" view), the rules left alone because the project already sets them, and the lines
// a config written as code needs to read Stacki's file. The note on how an install is kept safe is said once, under
// every tool (InstallNote), never per tool. Nothing here writes; the caller decides what is applied.
import InfoHint from '../../../ui/InfoHint';
import { useState } from 'react';
import type { LintPlan, LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { LINT_AUDIT_ICON_COMPONENTS } from '../AuditIcons';
import type { PickedRule } from './RecommendedPicker';
import { SeverityTag } from './SeverityTag';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CheckBox } from '../../../ui/CheckBox';
import { CodeBlock, CodeInline } from '../../../ui/CodeBlock';
import { ChevronRightIcon } from '../../../ui/Icons';
import { ChangeReview } from '../../../ui/settingsSource/ChangeReview';
import { LintToolLogo } from './LintToolLogo';
import { SEVERITY_KEYS, toolName } from './lintText';

/** The plan's install, changes and skipped rules; the wiring too when `wiring` says how to show it. */
export function PlanContents(props: { readonly plan: LintPlan; readonly wiring: 'show' | 'hide' }) {
  const translate = useTranslate();
  const { plan } = props;
  const tool = plan.operation.tool;
  return (
    <>
      {plan.install !== undefined && <InstallSummary plan={plan} />}
      {plan.changes.length > 0 && <ChangeReview changes={plan.changes} />}
      {plan.skipped.length > 0 && (
        <div className="lint-plan-section" data-section="skipped">
          <span className="lint-plan-heading">{translate('auditsUi.lint.plan.skipped', { count: plan.skipped.length })}</span>
          <ul className="lint-plan-list">
            {plan.skipped.map((entry) => (
              <li key={entry.ruleId}>
                <CodeInline text={entry.ruleId} language="json" />
                <span className="lint-plan-muted">{translate('auditsUi.lint.plan.keeps', { severity: translate(SEVERITY_KEYS[entry.severity]) })}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {props.wiring === 'show' && plan.wiring !== undefined && <WiringContents tool={tool} plan={plan} />}
    </>
  );
}

/** The lines a config written as code needs, as a diff when Stacki can add them, or as a snippet the person adds. */
export function WiringContents(props: { readonly tool: LintTool; readonly plan: LintPlan }) {
  const translate = useTranslate();
  const wiring = props.plan.wiring;
  if (wiring === undefined) {
    return undefined;
  }
  const tool = toolName(props.tool);
  return (
    <div className="lint-plan-section lint-plan-wiring" data-section="wiring">
      <span className="lint-plan-heading">
        {wiring.mode === 'apply'
          ? translate('auditsUi.lint.wiring.heading', { file: wiring.file, tool })
          : translate('auditsUi.lint.wiring.manualHeading', { file: wiring.file, tool })}
      </span>
      {wiring.mode === 'apply' && wiring.change !== undefined ? (
        <ChangeReview changes={[wiring.change]} />
      ) : (
        <CodeBlock text={wiring.snippet} filename={wiring.file} className="lint-plan-snippet" label={wiring.file} />
      )}
      <span className="lint-plan-muted">{translate('auditsUi.lint.wiring.why', { managed: wiring.managedFile, tool })}</span>
    </div>
  );
}

function InstallSummary(props: { readonly plan: LintPlan }) {
  const translate = useTranslate();
  const install = props.plan.install;
  if (install === undefined) {
    return undefined;
  }
  return (
    <div className="lint-plan-section lint-plan-install" data-section="install">
      <span className="lint-plan-subheading">{translate('auditsUi.lint.install.heading', { count: install.packages.length })}</span>
      <ul className="lint-plan-packages">
        {install.packages.map((entry) => (
          <li key={entry.name} data-package={entry.name}>
            <CodeInline text={entry.name} language="shell" className="lint-plan-package" />
            <span className="lint-plan-version">{entry.version}</span>
          </li>
        ))}
      </ul>
      <CommandDisclosure command={install.command} />
    </div>
  );
}

/** The install command, folded: it repeats the list above, so it opens only for someone who wants to read or copy it. */
function CommandDisclosure(props: { readonly command: string }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="lint-plan-disclosure" aria-expanded={open} data-command-toggle="" onClick={() => setOpen(!open)}>
        <ChevronRightIcon size={12} />
        {open ? translate('auditsUi.lint.install.hideCommand') : translate('auditsUi.lint.install.showCommand')}
      </button>
      {open && <CodeBlock text={props.command} language="shell" className="lint-plan-command" label={translate('auditsUi.lint.install.command')} />}
    </>
  );
}

/**
 * How an install is kept safe, said once under every plan that installs (none when nothing installs). It is the (i)
 * tooltip, not a paragraph: a notice appended to a dialog is a toast or a tooltip (the owner's rule).
 */
export function InstallNote(props: { readonly plans: readonly LintPlan[] }) {
  const translate = useTranslate();
  if (!props.plans.some((plan) => plan.install !== undefined)) {
    return undefined;
  }
  return (
    <div className="lint-plan-safety" data-install-note="">
      <InfoHint text={translate('auditsUi.lint.install.safe')} />
    </div>
  );
}

/**
 * One tool's part of the picker's review: a header (the tool's mark and name, how many audits, and "Installs first"
 * when it installs before it adds), the rules it adds, each at the severity it is written at, then what it does, and,
 * when its config needs them, the lines to approve.
 */
export function LintPlanReview(props: {
  readonly tool: LintTool;
  readonly plan: LintPlan;
  /** An install runs first and adds nothing yet; an add writes the rules. */
  readonly kind: 'install' | 'add';
  /** The audits this tool adds, now or after its install. */
  readonly count: number;
  /** The rules this plan adds (none for an install, which writes no rule). */
  readonly added: readonly PickedRule[];
  readonly wiringApproved: boolean;
  readonly onWiring: (choice: 'approved' | 'not-now') => void;
}) {
  const translate = useTranslate();
  const wiring = props.plan.wiring;
  const name = toolName(props.tool);
  return (
    <section className="lint-plan-review" aria-label={name} data-review-tool={props.tool} data-review-kind={props.kind}>
      <div className="lint-plan-tool-heading">
        <LintToolLogo tool={props.tool} size={20} />
        <h5>{name}</h5>
        <span className="lint-plan-chip" data-audit-count={props.count}>
          {translate('auditsUi.lint.picker.auditCount', { count: props.count })}
        </span>
        {props.kind === 'install' && (
          <span className="lint-plan-status" data-installs-first="">
            {translate('auditsUi.lint.picker.installsFirst')}
          </span>
        )}
      </div>
      {props.added.length > 0 && (
        <ul className="lint-plan-added" data-section="added">
          {props.added.map((rule) => {
            const Icon = LINT_AUDIT_ICON_COMPONENTS[rule.icon];
            return (
              <li key={rule.ruleId} data-added-rule={rule.ruleId}>
                <span className="lint-picker-icon" aria-hidden="true">
                  <Icon size={14} />
                </span>
                <span className="lint-plan-added-title" data-tooltip={rule.ruleId}>
                  {rule.title}
                </span>
                <SeverityTag severity={rule.severity} />
              </li>
            );
          })}
        </ul>
      )}
      <PlanContents plan={props.plan} wiring={wiring?.mode === 'apply' ? 'hide' : 'show'} />
      {wiring?.mode === 'apply' && (
        <>
          <WiringContents tool={props.tool} plan={props.plan} />
          <CheckBox
            className="lint-plan-approve"
            label={translate('auditsUi.lint.wiring.approveFile', { file: wiring.file })}
            checked={props.wiringApproved}
            onToggle={() => props.onWiring(props.wiringApproved ? 'not-now' : 'approved')}
          />
        </>
      )}
    </section>
  );
}
