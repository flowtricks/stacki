// Settings → Audits, at the top of a tool's tab: "Run when the site builds" (docs/lint-audits.md, "When the site
// builds"). One switch and one plain sentence: with it on, the project's own `build` script runs the tool first, so an
// audit set to Error stops a build (Stacki's Publish where it builds, or the host's build); Warnings are shown and pass.
// Lighthouse CI is never put in the build (it needs a built site, a server and Chrome): its switch only adds a script a
// CI can run, and the card says so.
//
// The states: On (and the command the build runs first), Off, Partly (mixed switch and why), Needs manual setup (the
// exact lines to add, highlighted, and where), Not available (what to do first, with the setup row's own next step).
// Every change is the app's dry run (the plan dialog shows package.json's lines), then a toast with Undo.
import { useState } from 'react';
import type { LintBuildGate, LintPlan, LintTool } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { packageManagerLabel } from '../../../../shared/properties/packageManager';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { reportActionToast } from '../../../ui/errorNotices';
import { CodeBlock, CodeInline } from '../../../ui/CodeBlock';
import { Switch } from '../../../ui/Switch';
import { scriptRunner } from '../../../../shared/properties/lintAudits/lintBuildGate';
import { useLintAuditsState } from './lintAuditsStore';
import { lintFailureToast, planLintChange } from './lintChanges';
import { LintPlanDialog, type LintPlanAnswer } from './LintPlanDialog';
import { toolName } from './lintText';
import { carryOut } from './useLintChange';
import './buildGate.css';

interface Pending {
  readonly plan: LintPlan;
  readonly gate: 'on' | 'off';
  readonly answer: (answer: LintPlanAnswer) => void;
}

export function BuildGateSection(props: {
  readonly projectPath: string;
  readonly tool: LintTool;
  /** The setup row's next step (Install…, Add recommended audits), offered when the tool is not set up yet. */
  readonly setUp?: { readonly label: string; readonly run: () => void };
}) {
  const translate = useTranslate();
  const lint = useLintAuditsState();
  const [pending, setPending] = useState<Pending | undefined>(undefined);
  if (lint.status.kind !== 'ready') {
    return undefined; // The tool rows draw their skeleton while the status loads.
  }
  const build = lint.status.status.build;
  const gate = build.gates[props.tool];
  const tool = toolName(props.tool);
  const lighthouse = props.tool === 'lighthouse';
  const toggle = async (next: 'on' | 'off'): Promise<void> => {
    const planned = await planLintChange(props.projectPath, { kind: 'set-build-gate', tool: props.tool, gate: next });
    if (!planned.ok) {
      lintFailureToast(planned.error, translate);
      return;
    }
    if (planned.value.changes.length === 0) {
      reportActionToast(translate('auditsUi.lint.error.nothingToDo'), 'info', []);
      return;
    }
    const answer = await new Promise<LintPlanAnswer>((resolve) => setPending({ plan: planned.value, gate: next, answer: resolve }));
    setPending(undefined);
    const done = lighthouse
      ? translate(next === 'on' ? 'lintBuild.done.lighthouseOn' : 'lintBuild.done.lighthouseOff')
      : translate(next === 'on' ? 'lintBuild.done.on' : 'lintBuild.done.off', { tool });
    await carryOut(props.projectPath, planned.value, answer, done, translate);
  };
  const checked = gate.state === 'on';
  const locked = gate.state === 'on' && !gate.removable;
  const switchable = gate.state === 'off' || gate.state === 'partly' || (gate.state === 'on' && gate.removable);
  const lockedTip = locked ? lockedText(gate, props.tool, translate) : undefined;
  return (
    <section className="lint-build" data-lint-build={props.tool} data-lint-build-state={gate.state}>
      <div className="lint-build-head">
        <span className="lint-build-text">
          <span className="lint-build-title">{translate(lighthouse ? 'lintBuild.lighthouse.title' : 'lintBuild.title')}</span>
          <span className="lint-build-line">{translate(lighthouse ? 'lintBuild.lighthouse.line' : 'lintBuild.line')}</span>
        </span>
        <span className="lint-build-switch" {...(lockedTip === undefined ? {} : { 'data-tooltip': lockedTip })}>
          <Switch
            label={lighthouse ? translate('lintBuild.lighthouse.switch') : translate('lintBuild.switch', { tool })}
            checked={checked}
            mixed={gate.state === 'partly'}
            disabled={!switchable || pending !== undefined}
            onToggle={() => void toggle(checked ? 'off' : 'on')}
          />
        </span>
      </div>
      <GateDetail gate={gate} tool={props.tool} manager={build.manager} {...(props.setUp === undefined ? {} : { setUp: props.setUp })} />
      {pending !== undefined && (
        <LintPlanDialog
          title={planTitle(props.tool, pending.gate, translate)}
          summary={<PlanSummary plan={pending.plan} tool={props.tool} gate={pending.gate} />}
          plan={pending.plan}
          applyLabel={translate(pending.gate === 'on' ? 'lintBuild.plan.on' : 'lintBuild.plan.off')}
          onAnswer={pending.answer}
        />
      )}
    </section>
  );
}

function planTitle(tool: LintTool, gate: 'on' | 'off', translate: ReturnType<typeof useTranslate>): string {
  if (tool === 'lighthouse') {
    return translate(gate === 'on' ? 'lintBuild.plan.lighthouseOnTitle' : 'lintBuild.plan.lighthouseOffTitle');
  }
  return translate(gate === 'on' ? 'lintBuild.plan.onTitle' : 'lintBuild.plan.offTitle', { tool: toolName(tool) });
}

function PlanSummary(props: { readonly plan: LintPlan; readonly tool: LintTool; readonly gate: 'on' | 'off' }) {
  const translate = useTranslate();
  const kept = props.plan.kept ?? [];
  const first =
    props.tool === 'lighthouse'
      ? translate('lintBuild.plan.lighthouseSummary')
      : translate(props.gate === 'on' ? 'lintBuild.plan.onSummary' : 'lintBuild.plan.offSummary');
  return (
    <>
      {first}
      {kept.map((entry) => (
        <span key={entry.script} className="lint-build-kept">
          {translate(entry.reason === 'changed' ? 'lintBuild.plan.kept.changed' : 'lintBuild.plan.kept.used', { script: entry.script })}
        </span>
      ))}
    </>
  );
}

function lockedText(gate: Extract<LintBuildGate, { state: 'on' }>, tool: LintTool, translate: ReturnType<typeof useTranslate>): string {
  if (tool === 'lighthouse') {
    return translate('lintBuild.lighthouse.locked', { script: gate.script ?? 'build' });
  }
  if (gate.script === 'prebuild') {
    return translate('lintBuild.onPrebuild', { tool: toolName(tool) });
  }
  return gate.script === undefined
    ? translate('lintBuild.lockedDirect', { tool: toolName(tool) })
    : translate('lintBuild.locked', { tool: toolName(tool), script: gate.script });
}

/** The line under the switch: what the build runs, why it is partly on, the lines to add, or what to do first. */
function GateDetail(props: {
  readonly gate: LintBuildGate;
  readonly tool: LintTool;
  readonly manager: Parameters<typeof scriptRunner>[0];
  readonly setUp?: { readonly label: string; readonly run: () => void };
}) {
  const translate = useTranslate();
  const { gate } = props;
  const tool = toolName(props.tool);
  switch (gate.state) {
    case 'off':
      return undefined;
    case 'on': {
      if (!gate.removable) {
        return <p className="lint-build-detail">{lockedText(gate, props.tool, translate)}</p>;
      }
      if (gate.script === undefined) {
        return <p className="lint-build-detail">{translate('lintBuild.onDirect', { tool })}</p>;
      }
      return (
        <p className="lint-build-detail">
          {translate(props.tool === 'lighthouse' ? 'lintBuild.lighthouse.on' : 'lintBuild.on')}{' '}
          <CodeInline text={`${scriptRunner(props.manager)} ${gate.script}`} language="shell" />
        </p>
      );
    }
    case 'partly':
      return (
        <p className="lint-build-detail">
          {gate.reason === 'script-missing'
            ? translate('lintBuild.partly.scriptMissing', { script: gate.script })
            : translate('lintBuild.partly.preScript', { tool, manager: packageManagerLabel(props.manager) })}
        </p>
      );
    case 'manual':
      return (
        <div className="lint-build-manual">
          <p className="lint-build-detail">
            {gate.reason === 'no-build' ? translate('lintBuild.manual.noBuild', { tool }) : translate('lintBuild.manual.complex', { tool })}
          </p>
          {!gate.script.exists && (
            <>
              <p className="lint-build-detail">{translate('lintBuild.manual.addScript')}</p>
              <CodeBlock className="lint-build-code" text={`${JSON.stringify(gate.script.name)}: ${JSON.stringify(gate.script.command)}`} language="json" />
            </>
          )}
          <p className="lint-build-detail">{translate('lintBuild.manual.runFirst')}</p>
          <CodeBlock className="lint-build-code" text={`${gate.run} &&`} language="shell" />
        </div>
      );
    case 'unavailable': {
      const setUp = props.setUp;
      return (
        <div className="lint-build-first">
          <p className="lint-build-detail">{unavailableText(gate.reason, tool, translate)}</p>
          {setUp !== undefined && gate.reason !== 'no-package-json' && gate.reason !== 'config-error' && (
            <button type="button" className="lint-tool-button" onClick={setUp.run}>
              {setUp.label}
            </button>
          )}
        </div>
      );
    }
    default: {
      const exhaustive: never = gate;
      return exhaustive;
    }
  }
}

function unavailableText(reason: Extract<LintBuildGate, { state: 'unavailable' }>['reason'], tool: string, translate: ReturnType<typeof useTranslate>): string {
  switch (reason) {
    case 'not-installed':
      return translate('lintBuild.unavailable.notInstalled', { tool });
    case 'no-config':
      return translate('lintBuild.unavailable.noConfig', { tool });
    case 'config-error':
      return translate('lintBuild.unavailable.configError', { tool });
    case 'no-package-json':
      return translate('lintBuild.unavailable.noPackageJson');
    default: {
      const exhaustive: never = reason;
      return exhaustive;
    }
  }
}
