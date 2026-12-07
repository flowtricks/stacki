// The project's own tools, each in one calm row that says how far it is set up and offers the one next step:
//
// - not installed: Install…, which first shows the packages, their versions and the command, then installs;
// - installed with no config: Add recommended audits (the picker, every row ticked: one click for the default set);
// - a config written as code that does not read Stacki's file yet: Finish setup…, the exact lines as a diff, Approve or
//   Not now (Not now writes nothing and says what is still missing);
// - a config the tool cannot read: the tool's own words, and Open config;
// - Lighthouse CI without Chrome: what it needs, in plain words; nothing is wrong with the project;
// - set up: how many audits it runs, and for Lighthouse CI, Run (it measures built pages, so only when asked).
//
// Oxlint is listed only where main offers it (a Vite project, or one that already has it). Its name carries an (i):
// it reads the scripts of .astro files, not their markup, so markup and accessibility rules need ESLint with
// eslint-plugin-astro; and when its Vite+ lint block is built with code, a second (i) says Stacki only reads it.
//
// A project with none of the tools set up sees one card instead: Add recommended audits, for all three at once. The
// card is an invitation, not a warning; a project that never wants these tools loses nothing.
// In Settings, "Run when the site builds" (BuildGateSection.tsx) sits above each tool's row.
import { useState } from 'react';
import { LINT_GATE_TOOLS, type LintGateTool, type LintTool, type LintToolStatus } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import InfoHint from '../../../ui/InfoHint';
import { PlayIcon, RefreshIcon } from '../../../ui/Icons';
import { Skeleton, SkeletonRows } from '../../../ui/Skeleton';
import { StarIcon } from '../AuditIcons';
import { BuildGateSection } from './BuildGateSection';
import { LintToolLogo } from './LintToolLogo';
import { useLintAuditsState } from './lintAuditsStore';
import { RecommendedPicker } from './RecommendedPicker';
import { SETUP_KEYS, toolName } from './lintText';
import { useLintChange } from './useLintChange';
import { cancelLintTool, runLighthouse } from './useLintAuditRunner';

/** Placeholder rows while the tools are first read: one per tool. */
const TOOL_SKELETON_ROWS = 3;

export function LintToolsSection(props: {
  readonly projectPath: string;
  /** The tools to show; every tool when absent (the panel). */
  readonly tools?: readonly LintTool[];
  /** Offer the one "Add recommended audits" card when no tool is set up (the panel); Settings shows each tool's row. */
  readonly emptyCard: 'card' | 'rows';
  /** Opens a project file as code at its start; absent where a file cannot be opened (Settings). */
  readonly onOpenFile?: (file: string) => void;
}) {
  const translate = useTranslate();
  const lint = useLintAuditsState();
  const [picking, setPicking] = useState<readonly LintTool[] | undefined>(undefined);
  const { dialog, change } = useLintChange(props.projectPath);
  if (lint.status.kind === 'loading') {
    return (
      <div className="lint-tools" aria-busy="true">
        <SkeletonRows count={props.tools?.length ?? TOOL_SKELETON_ROWS} row={() => <Skeleton height="32px" radius="8px" />} />
      </div>
    );
  }
  if (lint.status.kind === 'error') {
    return undefined; // The failure was a toast; Re-audit reads the tools again.
  }
  const tools = lint.status.status.tools.filter((entry) => props.tools === undefined || props.tools.includes(entry.tool));
  const unset = tools.every((entry) => entry.setup.state === 'not-installed' || entry.setup.state === 'no-config');
  const picker = picking !== undefined && <RecommendedPicker projectPath={props.projectPath} tools={picking} onClose={() => setPicking(undefined)} />;
  if (props.emptyCard === 'card' && unset) {
    return (
      <div className="lint-tools">
        <div className="lint-empty-card" data-lint-empty="">
          <span className="lint-empty-icon" aria-hidden="true">
            <StarIcon size={16} />
          </span>
          <span className="lint-empty-text">
            <span className="lint-empty-title">{translate('auditsUi.lint.empty.title')}</span>
            <span className="lint-empty-line">{translate('auditsUi.lint.empty.line')}</span>
            <span className="lint-empty-line">{translate('auditsUi.lint.empty.moved')}</span>
          </span>
          <button type="button" className="primary lint-empty-button" onClick={() => setPicking(tools.map((entry) => entry.tool))}>
            {translate('auditsUi.lint.addRecommended')}
          </button>
        </div>
        {picker}
      </div>
    );
  }
  const finishSetup = (status: LintToolStatus): void => {
    // A rule already in Stacki's file, set again as it is: the plan writes nothing but the lines the config needs.
    const managed = status.audits.find((audit) => audit.source.kind === 'stacki');
    if (managed === undefined) {
      setPicking([status.tool]);
      return;
    }
    void change({
      operation: { kind: 'set-severity', tool: status.tool, ruleId: managed.ruleId, severity: managed.severity },
      title: translate('auditsUi.lint.wiring.title', { tool: toolName(status.tool) }),
      summary: translate('auditsUi.lint.wiring.summary', { tool: toolName(status.tool) }),
      applyLabel: translate('auditsUi.lint.wiring.approve'),
      done: translate('auditsUi.lint.toast.wired', { tool: toolName(status.tool) }),
    });
  };
  // An older setup brought up to date: what its recommended rules need installed first (with its own review), then Stacki's
  // files rewritten for the rules they hold, through the same dry run (the TypeScript parser, the generated folders ignored).
  const update = async (status: LintToolStatus): Promise<void> => {
    const setup = status.setup;
    if (setup.state !== 'needs-update') {
      return;
    }
    const tool = toolName(status.tool);
    if (setup.missingPackages.length > 0) {
      const installed = await change({
        operation: { kind: 'install', tool: status.tool, recommendedIds: setup.recommendedIds },
        title: translate('auditsUi.lint.update.title', { tool }),
        summary: translate('auditsUi.lint.update.installSummary', { tool }),
        applyLabel: translate('auditsUi.lint.install.apply'),
        done: translate('auditsUi.lint.toast.installed', { tool }),
      });
      if (!installed) {
        return;
      }
    }
    const managed = status.audits.find((audit) => audit.source.kind === 'stacki');
    if (managed === undefined) {
      return; // Nothing of Stacki's to rewrite: the install was all it needed.
    }
    await change({
      operation: { kind: 'set-severity', tool: status.tool, ruleId: managed.ruleId, severity: managed.severity },
      title: translate('auditsUi.lint.update.title', { tool }),
      summary: translate('auditsUi.lint.update.summary', { tool }),
      applyLabel: translate('ui.apply'),
      done: translate('auditsUi.lint.toast.updated', { tool }),
    });
  };
  const install = (status: LintToolStatus): void =>
    void change({
      operation: { kind: 'install', tool: status.tool, recommendedIds: [] },
      title: translate('auditsUi.lint.install.title', { tool: toolName(status.tool) }),
      summary: translate('auditsUi.lint.install.summary', { tool: toolName(status.tool) }),
      applyLabel: translate('auditsUi.lint.install.apply'),
      done: translate('auditsUi.lint.toast.installed', { tool: toolName(status.tool) }),
    });
  return (
    <div className="lint-tools">
      {props.emptyCard === 'rows' &&
        tools.flatMap((status) => {
          const gated = gateToolOf(status.tool);
          return gated === undefined ? [] : [<BuildGateSection key={`build-${gated}`} projectPath={props.projectPath} tool={gated} />];
        })}
      {tools.map((status) => (
        <ToolRow
          key={status.tool}
          projectPath={props.projectPath}
          status={status}
          onInstall={() => install(status)}
          onRecommended={() => setPicking([status.tool])}
          onFinishSetup={() => finishSetup(status)}
          onUpdate={() => void update(status)}
          {...(props.onOpenFile === undefined ? {} : { onOpenFile: props.onOpenFile })}
        />
      ))}
      {picker}
      {dialog}
    </div>
  );
}

function ToolRow(props: {
  readonly projectPath: string;
  readonly status: LintToolStatus;
  readonly onInstall: () => void;
  readonly onRecommended: () => void;
  readonly onFinishSetup: () => void;
  readonly onUpdate: () => void;
  readonly onOpenFile?: (file: string) => void;
}) {
  const translate = useTranslate();
  const lint = useLintAuditsState();
  const { status } = props;
  const setup = status.setup;
  const name = toolName(status.tool);
  const run = lint.runs[status.tool];
  const enabled = status.audits.filter((audit) => audit.enabled).length;
  const line = setup.state === 'configured' ? translate('auditsUi.lint.setup.audits', { count: enabled }) : translate(SETUP_KEYS[setup.state]);
  return (
    <div className="lint-tool-row" data-lint-tool={status.tool} data-lint-state={setup.state}>
      <span className="lint-tool-icon" aria-hidden="true">
        <LintToolLogo tool={status.tool} size={14} />
      </span>
      <span className="lint-tool-text">
        <span className="lint-tool-name">
          {name}
          {setup.state === 'needs-chrome' && <InfoHint text={translate('auditsUi.lint.chrome.info')} />}
          {status.tool === 'oxlint' && <InfoHint text={oxlintInfo(status, translate)} />}
        </span>
        <span className="lint-tool-line" data-tooltip={line}>
          {setup.state === 'config-error' && setup.configFile !== undefined ? translate('auditsUi.lint.setup.configErrorIn', { file: setup.configFile }) : line}
        </span>
        {setup.state === 'config-error' && (
          <span className="lint-tool-detail" data-tooltip={setup.detail}>
            {setup.detail}
          </span>
        )}
      </span>
      <ToolAction {...props} running={run.running} />
    </div>
  );
}

function ToolAction(props: {
  readonly projectPath: string;
  readonly status: LintToolStatus;
  readonly running: boolean;
  readonly onInstall: () => void;
  readonly onRecommended: () => void;
  readonly onFinishSetup: () => void;
  readonly onUpdate: () => void;
  readonly onOpenFile?: (file: string) => void;
}) {
  const translate = useTranslate();
  const setup = props.status.setup;
  switch (setup.state) {
    case 'not-installed':
      return (
        <button type="button" className="lint-tool-button" onClick={props.onInstall}>
          {translate('auditsUi.lint.install.button')}
        </button>
      );
    case 'no-config':
      return (
        <button type="button" className="lint-tool-button" onClick={props.onRecommended}>
          {translate('auditsUi.lint.addRecommended')}
        </button>
      );
    case 'needs-wiring':
      return (
        <button type="button" className="lint-tool-button" onClick={props.onFinishSetup}>
          {translate('auditsUi.lint.wiring.button')}
        </button>
      );
    case 'needs-update':
      return (
        <button type="button" className="lint-tool-button" onClick={props.onUpdate}>
          {translate('auditsUi.lint.update.button')}
        </button>
      );
    case 'config-error': {
      const file = setup.configFile;
      const open = props.onOpenFile;
      return file === undefined || open === undefined ? undefined : (
        <button type="button" className="lint-tool-button" onClick={() => open(file)}>
          {translate('auditsUi.lint.openConfig')}
        </button>
      );
    }
    case 'needs-chrome':
      return undefined;
    case 'configured':
      return props.status.tool === 'lighthouse' ? (
        <LighthouseRun projectPath={props.projectPath} running={props.running} />
      ) : (
        <StaticState running={props.running} />
      );
    default: {
      const exhaustive: never = setup;
      return exhaustive;
    }
  }
}

/** Oxlint's (i): what it cannot check in .astro files, after why Stacki only reads a Vite+ lint block built with code. */
function oxlintInfo(status: LintToolStatus, translate: ReturnType<typeof useTranslate>): string {
  const setup = status.setup;
  const astro = translate('auditsUi.lint.oxlint.astroInfo');
  if (setup.state === 'configured' && setup.readOnly === 'vite-lint-code') {
    return `${translate('auditsUi.lint.oxlint.viteCodeInfo', { file: setup.configFile })} ${astro}`;
  }
  return astro;
}

/** The tool when "Run when the site builds" manages it (not Oxlint: LINT_GATE_TOOLS says why). */
function gateToolOf(tool: LintTool): LintGateTool | undefined {
  return LINT_GATE_TOOLS.find((candidate) => candidate === tool);
}

// ESLint, Oxlint and Stylelint run by themselves: a quiet spinner while they do.
function StaticState(props: { readonly running: boolean }) {
  const translate = useTranslate();
  return props.running ? (
    <span className="lint-tool-running" role="status" aria-label={translate('auditsUi.lint.running')} data-tooltip={translate('auditsUi.lint.running')}>
      <RefreshIcon size={12} className="audits-spin" />
    </span>
  ) : undefined;
}

// Lighthouse CI only when asked: Run, and Stop while it measures.
function LighthouseRun(props: { readonly projectPath: string; readonly running: boolean }) {
  const translate = useTranslate();
  if (props.running) {
    return (
      <button type="button" className="lint-tool-button" onClick={() => void cancelLintTool(props.projectPath, 'lighthouse')}>
        <RefreshIcon size={12} className="audits-spin" />
        {translate('auditsUi.lint.lighthouse.stop')}
      </button>
    );
  }
  return (
    <button type="button" className="lint-tool-button" onClick={() => void runLighthouse(props.projectPath, translate)}>
      <PlayIcon size={12} />
      {translate('auditsUi.lint.lighthouse.run')}
    </button>
  );
}
