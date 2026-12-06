// What a dry run shows, shared by the plan dialog and the recommended picker's review: the packages an install adds (at
// their exact versions, with the command), the files and lines that change (the shared "Review changes" view), the
// rules left alone because the project already sets them, and the lines a config written as code needs to read
// Stacki's file. Nothing here writes; the caller decides what is applied.
import type { LintPlan, LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CheckBox } from '../../../ui/CheckBox';
import { CodeBlock, CodeInline } from '../../../ui/CodeBlock';
import { ChangeReview } from '../../../ui/settingsSource/ChangeReview';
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
    <div className="lint-plan-section" data-section="install">
      <span className="lint-plan-heading">{translate('auditsUi.lint.install.heading', { count: install.packages.length })}</span>
      <ul className="lint-plan-list">
        {install.packages.map((entry) => (
          <li key={entry.name}>
            <CodeInline text={entry.name} language="shell" />
            <span className="lint-plan-muted">{entry.version}</span>
          </li>
        ))}
      </ul>
      <CodeBlock text={install.command} language="shell" className="lint-plan-snippet" label={translate('auditsUi.lint.install.command')} />
      <span className="lint-plan-muted">{translate('auditsUi.lint.install.safe')}</span>
    </div>
  );
}

/** One tool's part of the picker's review: what it does, and, when its config needs them, the lines to approve. */
export function LintPlanReview(props: {
  readonly tool: LintTool;
  readonly plan: LintPlan;
  readonly heading: string;
  readonly wiringApproved: boolean;
  readonly onWiring: (choice: 'approved' | 'not-now') => void;
}) {
  const translate = useTranslate();
  const wiring = props.plan.wiring;
  return (
    <section className="lint-picker-group lint-plan-review" aria-label={props.heading}>
      <div className="lint-picker-group-heading">
        <h5>{props.heading}</h5>
      </div>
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
