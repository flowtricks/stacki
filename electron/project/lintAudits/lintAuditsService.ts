// The lint-audits service Desktop's handlers call (docs/lint-audits.md): what each of ESLint, Oxlint, Stylelint and
// Lighthouse CI runs in the project, a run of one tool, and the changes the panel makes to their configs. Every change is a dry
// run first (`plan`: the files and their diffs, nothing written), then written as one step only when the person
// applies the very plan they saw (`apply`), and undone or redone as one step (`revert`), through the app's text-step
// machinery (changeSteps/textSteps.ts: each file only while it holds what was read, read back, put back on failure).
// A config written as code is touched only by an approved wiring step; an install runs only on an apply.
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { err, ok } from '../../../shared/core/result';
import { LINT_AUDITS_LIMITS } from '../../../shared/properties/lintAudits/lintAuditsLimits';
import type {
  LintApplyRequest,
  LintCancelRequest,
  LintPlanRequest,
  LintRevertRequest,
  LintRunRequest,
} from '../../../shared/properties/lintAudits/lintAuditsRequests';
import {
  LINT_TOOLS,
  type LintApplied,
  type LintAuditsStatus,
  type LintFileChange,
  type LintInstallPlan,
  type LintOperation,
  type LintPlan,
  type LintRecommendedState,
  type LintResult,
  type LintRun,
  type LintSetupState,
  type LintTool,
  type LintToolSetup,
  type LintToolStatus,
  type LintWiring,
} from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { chooseLintAuditIcon } from '../../../shared/properties/lintAudits/lintAuditIcon';
import {
  LINT_AUDIT_NAMES_FILE,
  lintAuditNamesText,
  parseLintAuditNames,
  withLintAuditName,
  type LintAuditNames,
} from '../../../shared/properties/lintAudits/lintAuditNames';
import { buildGates, LINT_BUILD_RECORD_FILE } from '../../../shared/properties/lintAudits/lintBuildGate';
import {
  LINT_TOOL_PACKAGE,
  packagesFor,
  RECOMMENDED_AUDITS,
  recommendedAudit,
  type RecommendedAudit,
  VITE_PLUS_PACKAGE,
} from '../../../shared/properties/lintAudits/lintRecommended';
import {
  LINT_MANAGED_FILES,
  lintIncludeFile,
  planRuleOperation,
  projectSetsRule,
  type LintDataEdit,
  type LintRulePlan,
} from '../../../shared/properties/lintAudits/lintRulePlan';
import {
  lighthouseNodeOf,
  parseEslintReport,
  parseLighthouseAssertions,
  parseOxlintReport,
  parseStylelintReport,
  type ToolReport,
} from '../../../shared/properties/lintAudits/lintToolOutput';
import type { LintDataFormat } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { withoutSilence } from '../../../shared/properties/lintAudits/lintSilences';
import { previewOf } from '../../../shared/properties/siteSettings/changePreview';
import { removeTemporary } from '../../lib/removeTemporary';
import { applyTextStep, revertTextStep, TextUndoStore, type TextChange, type TextFilePort } from '../changeSteps/textSteps';
import type { CommandRunner } from '../packages/packageInstaller';
import { packageManagerOf } from '../packageManager';
import { buildGateChanges, buildGateInput } from './lintBuildGateFiles';
import { chromeInstalled, detectTool, installedVersion, type ToolDetection } from './lintDetect';
import { lintInstallPlan, runLintInstall } from './lintInstall';
import { complaintOf, runToolProcess, type ToolProcessOutcome } from './lintProcess';
import { auditsOf, lighthouseMetaOf, lighthouseRunCount, oxlintRunner, readTool, type NodeRunner, type ToolReading } from './lintRead';
import { LintRunCoordinator } from './lintRunCoordinator';
import { scanSilences } from './lintSilenceScan';
import { eslintRunArguments, lighthouseRunArguments, oxlintRunArguments, stylelintRunArguments } from './lintToolCommands';
import { editOxlintLiteral } from './oxlintLiteralConfig';
import { codeWiring, stylelintDataWiring } from './lintWiring';

/** What Desktop gives the service; tests give stand-ins (a fake Node tool, a fake package manager, no Chrome). */
export interface LintAuditsHost {
  readonly nodeBin: () => string | undefined;
  readonly port: (root: string) => TextFilePort;
  /** Key edits of a JSON/YAML/package.json config, in place (electron/properties/lintAudits/lintConfigText.ts). */
  readonly editData: (text: string, format: LintDataFormat, prefix: readonly string[], edits: readonly LintDataEdit[]) => string;
  /** A source file's text with a disable comment written in (electron/properties/lintAudits/lintSilenceWrite.ts). */
  readonly silenceText: (text: string, silence: Extract<LintOperation, { kind: 'silence' }>) => LintResult<string>;
  readonly installRun: CommandRunner;
  readonly chromeInstalled: () => boolean;
  readonly homePath: string;
  readonly now: () => number;
}

export const DEFAULT_LINT_HOST_PARTS = { chromeInstalled: () => chromeInstalled(), homePath: os.homedir(), now: Date.now } as const;

/** A planned change, ready to write: the step, the wiring step the person may approve, and the install. */
interface Prepared {
  readonly plan: LintPlan;
  readonly changes: readonly TextChange[];
  readonly wiringChange: TextChange | undefined;
  readonly install: LintInstallPlan | undefined;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function readOptional(root: string, file: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    return undefined;
  }
}

export class LintAuditsService {
  private readonly undo = new TextUndoStore(LINT_AUDITS_LIMITS.undoEntriesMax);
  private readonly runs = new LintRunCoordinator();

  constructor(private readonly host: LintAuditsHost) {}

  private readonly runNode: NodeRunner = (argv, cwd, deadlineMs, signal) => {
    const node = this.host.nodeBin();
    if (node === undefined) {
      return Promise.resolve<ToolProcessOutcome>({ kind: 'failed', detail: 'node-missing' });
    }
    return runToolProcess({ command: node, argv, cwd, deadlineMs, signal });
  };

  /** A digest of every file whose change would change a plan: each tool's config, Stacki's files and package.json. */
  private revisionOf(root: string, detections: readonly ToolDetection[]): string {
    const parts: string[] = [
      `package.json\n${readOptional(root, 'package.json') ?? ''}`,
      `${LINT_BUILD_RECORD_FILE}\n${readOptional(root, LINT_BUILD_RECORD_FILE) ?? '\u0000missing'}`,
    ];
    for (const detection of detections) {
      const files = [
        detection.config?.file,
        lintIncludeFile(detection.tool),
        detection.tool === 'eslint' ? LINT_MANAGED_FILES.eslint.loader : undefined,
        detection.oxlint?.vitePlusConfig,
      ];
      for (const file of files) {
        if (file !== undefined) {
          parts.push(`${file}\n${readOptional(root, file) ?? '\u0000missing'}`);
        }
      }
    }
    return sha256(parts.join('\n\u0000\n'));
  }

  private detectAll(root: string): readonly ToolDetection[] {
    return LINT_TOOLS.map((tool) => detectTool(root, tool, this.host.homePath));
  }

  async status(root: string): Promise<LintResult<LintAuditsStatus>> {
    const detections = this.detectAll(root);
    // A names file Stacki cannot read renames nothing: every audit shows its own title (a rename then says so).
    const names = namesOf(readOptional(root, LINT_AUDIT_NAMES_FILE)) ?? new Map();
    const all: LintToolStatus[] = [];
    for (const detection of detections) {
      all.push(await this.toolStatus(root, detection, names));
    }
    const setup = setupStates(all.map((entry) => ({ tool: entry.tool, state: entry.setup.state })));
    const manager = packageManagerOf(root, this.host.homePath).manager;
    const build = { manager, gates: buildGates(buildGateInput(root, manager, setup)) };
    // Oxlint is offered only in a Vite project, or where it is already installed or configured (owner's decision): a
    // tool not offered is left out, so nothing in the panel or Settings names it.
    const offered = new Set(detections.filter((detection) => detection.oxlint?.offered !== false).map((detection) => detection.tool));
    const tools = all.filter((entry) => offered.has(entry.tool));
    return ok({ revision: this.revisionOf(root, detections), tools, build });
  }

  private async toolStatus(root: string, detection: ToolDetection, names: LintAuditNames): Promise<LintToolStatus> {
    const reading = await readTool(root, detection, this.runNode, new AbortController().signal);
    const own = names.get(detection.tool);
    const audits = (reading.ok ? auditsOf(reading.value) : []).map((audit) => {
      const name = own?.get(audit.ruleId);
      return name === undefined ? audit : { ...audit, name };
    });
    const recommended = reading.ok ? this.recommendedStates(root, reading.value, detection) : [];
    return { tool: detection.tool, setup: this.setupOf(root, detection, reading), audits, recommended };
  }

  private setupOf(root: string, detection: ToolDetection, reading: LintResult<ToolReading>): LintToolSetup {
    const installed = detection.installed;
    const configFile = detection.config?.file;
    if (installed === undefined) {
      return {
        state: 'not-installed',
        ...(configFile === undefined ? {} : { configFile }),
        install: lintInstallPlan(root, detection.tool, [], { homePath: this.host.homePath, toolPackage: toolPackageOf(detection) }),
      };
    }
    const version = installed.version;
    if (configFile === undefined) {
      return { state: 'no-config', version };
    }
    if (!reading.ok) {
      return { state: 'config-error', version, configFile, detail: reading.error.detail ?? reading.error.code };
    }
    const wiring = detection.managed !== undefined && !detection.managed.referenced ? this.wiringFor(root, detection) : undefined;
    if (wiring !== undefined) {
      return { state: 'needs-wiring', version, configFile, wiring: wiring.wiring };
    }
    // An include written by an older Stacki, or one whose recommended rules miss a package, is used as it is: the project
    // has its own setup, so Stacki never asks to update it (owner's decision). Its next change rewrites the include.
    if (detection.tool === 'lighthouse' && !this.host.chromeInstalled()) {
      return { state: 'needs-chrome', version, configFile };
    }
    const readOnly = detection.oxlint?.readOnly;
    return {
      state: 'configured',
      version,
      configFile,
      ...(detection.managed === undefined ? {} : { managedFile: detection.managed.file }),
      ...(readOnly === undefined ? {} : { readOnly }),
    };
  }

  private recommendedStates(root: string, reading: ToolReading, detection: ToolDetection): readonly LintRecommendedState[] {
    const { model } = reading;
    return RECOMMENDED_AUDITS.filter((entry) => entry.tool === model.tool).map((entry) => {
      const current = model.effective.get(entry.ruleId);
      const set = projectSetsRule(model, entry.ruleId);
      const missingPackages = packagesFor(entry.tool, [entry], toolPackageOf(detection)).filter(
        (needed) => installedVersion(root, needed.name, this.host.homePath) === undefined,
      );
      return {
        id: entry.id,
        tool: entry.tool,
        ruleId: entry.ruleId,
        title: entry.title,
        why: entry.why,
        category: entry.category,
        icon: chooseLintAuditIcon({ tool: entry.tool, ruleId: entry.ruleId, category: entry.category, title: entry.title }).icon,
        state: set ? 'already-set' : 'available',
        ...(set ? { currentSeverity: current?.severity ?? 'off' } : {}),
        severity: entry.severity,
        missingPackages,
      };
    });
  }

  /** The wiring step for a config that does not read Stacki's include yet, with the config's text afterwards. */
  private wiringFor(root: string, detection: ToolDetection): { readonly wiring: LintWiring; readonly change?: TextChange } | undefined {
    const config = detection.config;
    if (config === undefined) {
      return undefined;
    }
    const before = readOptional(root, config.file);
    if (before === undefined) {
      return undefined;
    }
    const tool = detection.tool;
    if (tool === 'oxlint') {
      // Oxlint keeps no include file of Stacki's, so nothing is ever wired.
      return undefined;
    }
    if (config.form === 'code') {
      const step = codeWiring(tool, config.file, before);
      if (step.after === undefined) {
        return { wiring: step.wiring };
      }
      return { wiring: { ...step.wiring, change: previewOf(config.file, before, step.after) }, change: { file: config.file, before, after: step.after } };
    }
    if (tool !== 'stylelint' || config.format === 'jsonc' || config.format === 'vite-lint') {
      // A Lighthouse CI data config and a legacy .eslintrc take rules in place: they never read an include.
      return undefined;
    }
    const step = stylelintDataWiring(config.file, config.format, config.data);
    const after = this.host.editData(before, config.format, step.prefix, [step.edit]);
    return { wiring: { ...step.wiring, change: previewOf(config.file, before, after) }, change: { file: config.file, before, after } };
  }

  // ----- runs -----

  async run(root: string, request: LintRunRequest): Promise<LintResult<LintRun>> {
    const detection = detectTool(root, request.tool, this.host.homePath);
    const installed = detection.installed;
    if (installed === undefined) {
      return err({ code: 'not-installed' });
    }
    if (detection.config === undefined) {
      return err({ code: 'no-config' });
    }
    if (request.tool === 'lighthouse') {
      if (request.scope.kind === 'file') {
        return err({ code: 'unsupported', detail: 'Lighthouse CI measures pages, not files.' });
      }
      if (!this.host.chromeInstalled()) {
        return err({ code: 'needs-chrome' });
      }
    }
    if (this.host.nodeBin() === undefined) {
      return err({ code: 'node-missing' });
    }
    const key = `${root}\u0000${request.tool}`;
    const { runId, signal } = this.runs.start(key);
    const startedAt = this.host.now();
    try {
      const report = await this.runTool(root, request, { entry: installed.entry, config: detection.config }, signal, startedAt);
      // A run a newer one replaced answers `cancelled`, whatever it found: its answer is late.
      if (!this.runs.isCurrent(key, runId)) {
        return err({ code: 'cancelled' });
      }
      if (!report.ok) {
        return report;
      }
      const silences = request.tool === 'lighthouse' ? [] : await scanSilences(root, request.tool, request.scope);
      return ok({
        tool: request.tool,
        scope: request.scope,
        runId,
        findings: report.value.findings,
        silences,
        fileCount: report.value.fileCount,
        tookMs: Math.max(0, this.host.now() - startedAt),
      });
    } finally {
      this.runs.finish(key, runId);
    }
  }

  cancel(root: string, request: LintCancelRequest): LintResult<{ readonly cancelled: boolean }> {
    return ok({ cancelled: this.runs.cancel(`${root}\u0000${request.tool}`) });
  }

  private roots(root: string): readonly string[] {
    try {
      const real = fs.realpathSync.native(root);
      return real === root ? [root] : [root, real];
    } catch {
      return [root];
    }
  }

  private async runTool(
    root: string,
    request: LintRunRequest,
    found: { readonly entry: string; readonly config: NonNullable<ToolDetection['config']> },
    signal: AbortSignal,
    startedAt: number,
  ): Promise<LintResult<ToolReport>> {
    const { entry } = found;
    switch (request.tool) {
      case 'eslint': {
        const outcome = await this.runNode([entry, ...eslintRunArguments(request.scope)], root, request.deadlineMs, signal);
        // ESLint exits 1 when it found problems and 2 when it could not run.
        const stdout = this.stdoutOf(outcome, root, [0, 1]);
        if (!stdout.ok) {
          return stdout;
        }
        return this.parsed(parseEslintReport(jsonOf(stdout.value), this.roots(root)));
      }
      case 'stylelint': {
        const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-stylelint-'));
        const outputFile = path.join(folder, 'report.json');
        try {
          const outcome = await this.runNode([entry, ...stylelintRunArguments(request.scope, outputFile)], root, request.deadlineMs, signal);
          // Stylelint exits 2 when it found problems; 1, 64 and 78 when it could not run.
          const finished = this.stdoutOf(outcome, root, [0, 2]);
          if (!finished.ok) {
            return finished;
          }
          return this.parsed(parseStylelintReport(jsonOf(readOptional(folder, 'report.json') ?? '[]'), this.roots(root)));
        } finally {
          removeTemporary(folder);
        }
      }
      case 'oxlint': {
        const runner = oxlintRunner(detectTool(root, 'oxlint', this.host.homePath));
        const outcome = await this.runNode([entry, ...oxlintRunArguments(request.scope, runner)], root, request.deadlineMs, signal);
        // Oxlint exits 1 when it found errors, and also when it could not read its config (said on stdout, not JSON).
        const stdout = this.stdoutOf(outcome, root, [0, 1]);
        if (!stdout.ok) {
          return stdout;
        }
        const report = jsonOf(stdout.value);
        if (report === undefined) {
          return err({ code: 'failed', detail: complaintOf(stdout.value, root) });
        }
        return this.parsed(parseOxlintReport(report, this.roots(root)));
      }
      case 'lighthouse': {
        const runs = await lighthouseRunCount(root, found.config, (args, cwd, ms, stop) => this.runNode(args, cwd, ms, stop), signal);
        const outcome = await this.runNode([entry, ...lighthouseRunArguments(runs)], root, request.deadlineMs, signal);
        // Lighthouse CI exits 1 when an error-level assertion failed; its results are written either way.
        const finished = this.stdoutOf(outcome, root, [0, 1]);
        if (!finished.ok) {
          return finished;
        }
        return this.lighthouseReport(root, startedAt);
      }
      default: {
        const exhaustive: never = request.tool;
        return exhaustive;
      }
    }
  }

  private stdoutOf(outcome: ToolProcessOutcome, root: string, success: readonly number[]): LintResult<string> {
    switch (outcome.kind) {
      case 'exited':
        return success.includes(outcome.code) ? ok(outcome.stdout) : err({ code: 'failed', detail: complaintOf(outcome.stderr, root) });
      case 'timeout':
        return err({ code: 'timeout' });
      case 'cancelled':
        return err({ code: 'cancelled' });
      case 'failed':
        return err({ code: outcome.detail === 'node-missing' ? 'node-missing' : 'failed', detail: outcome.detail });
      default: {
        const exhaustive: never = outcome;
        return exhaustive;
      }
    }
  }

  private parsed(report: ReturnType<typeof parseEslintReport>): LintResult<ToolReport> {
    return report.ok ? report : err({ code: 'output-invalid', detail: report.error.detail });
  }

  /** Lighthouse CI's results from this run: assertion-results.json and the reports beside it, newer than the start. */
  private lighthouseReport(root: string, startedAt: number): LintResult<ToolReport> {
    const directory = path.join(root, '.lighthouseci');
    const resultsFile = path.join(directory, 'assertion-results.json');
    let fresh = false;
    try {
      fresh = fs.statSync(resultsFile).mtimeMs >= startedAt - 1_000;
    } catch {
      fresh = false;
    }
    if (!fresh) {
      return err({ code: 'failed', detail: 'Lighthouse CI wrote no assertion results. Does the config have ci.assert?' });
    }
    const reports = new Map<string, unknown>();
    for (const name of safeList(directory)) {
      if (/^lhr-\d+(-\d+)?\.json$/.test(name)) {
        const report = jsonOf(readOptional(directory, name) ?? '');
        const record = toRecord(report);
        const page = record?.['finalUrl'] ?? record?.['requestedUrl'];
        if (typeof page === 'string' && !reports.has(page)) {
          reports.set(page, report);
        }
      }
    }
    const parsed = parseLighthouseAssertions(jsonOf(readOptional(directory, 'assertion-results.json') ?? ''), lighthouseMetaOf(root), (auditId, page) =>
      page === undefined ? {} : lighthouseNodeOf(reports.get(page), auditId),
    );
    return this.parsed(parsed);
  }

  // ----- changes -----

  private async prepare(root: string, request: LintPlanRequest): Promise<LintResult<Prepared>> {
    const detections = this.detectAll(root);
    const revision = this.revisionOf(root, detections);
    if (revision !== request.revision) {
      return err({ code: 'changed' });
    }
    const operation = request.operation;
    const detection = detections.find((candidate) => candidate.tool === operation.tool);
    assert(detection !== undefined, 'prepare: every tool is detected');
    if (operation.kind === 'install') {
      const entries: RecommendedAudit[] = [];
      for (const id of operation.recommendedIds) {
        const entry = recommendedAudit(id);
        if (entry === undefined || entry.tool !== operation.tool) {
          return err({ code: 'unknown-recommended', detail: id });
        }
        entries.push(entry);
      }
      const install = lintInstallPlan(root, operation.tool, entries, { homePath: this.host.homePath, toolPackage: toolPackageOf(detection) });
      const digest = sha256(JSON.stringify({ operation, revision, install }));
      return ok({ plan: { operation, revision, digest, changes: [], skipped: [], install }, changes: [], wiringChange: undefined, install });
    }
    if (operation.kind === 'silence' || operation.kind === 'unsilence') {
      return this.prepareSilence(root, revision, operation);
    }
    if (operation.kind === 'set-name') {
      // No tool is run for it: a name is Stacki's own, so the rename is planned at once, whatever state the config is in.
      return this.prepareName(root, revision, operation);
    }
    const reading = await readTool(root, detection, this.runNode, new AbortController().signal);
    if (operation.kind === 'set-build-gate') {
      return this.prepareBuildGate(root, revision, operation, detections, this.setupOf(root, detection, reading).state);
    }
    if (!reading.ok) {
      return reading;
    }
    const planned = planRuleOperation(reading.value.model, operation);
    if (!planned.ok) {
      return planned;
    }
    const changes = this.textChanges(root, planned.value);
    if (!changes.ok) {
      return changes;
    }
    const wiring = planned.value.needsWiring ? this.wiringFor(root, detection) : undefined;
    const previews: LintFileChange[] = changes.value.map((change) => previewOf(change.file, change.before, change.after ?? ''));
    const digest = sha256(JSON.stringify({ operation, revision, changes: changes.value, wiring: wiring?.change ?? wiring?.wiring.snippet }));
    return ok({
      plan: {
        operation,
        revision,
        digest,
        changes: previews,
        skipped: planned.value.skipped,
        ...(wiring === undefined ? {} : { wiring: wiring.wiring }),
      },
      changes: changes.value,
      wiringChange: wiring?.change,
      install: undefined,
    });
  }

  /**
   * Silencing one finding, or taking a silence back: one source file's text, with the tool's own disable comment
   * written in or taken out. Nothing else is read: the comment is the whole change.
   */
  private prepareSilence(root: string, revision: string, operation: Extract<LintOperation, { kind: 'silence' | 'unsilence' }>): LintResult<Prepared> {
    let before: string | undefined;
    try {
      before = this.host.port(root).readText(operation.file);
    } catch {
      return err({ code: 'unreadable', detail: operation.file });
    }
    if (before === undefined) {
      return err({ code: 'changed', detail: operation.file });
    }
    const after = operation.kind === 'silence' ? this.host.silenceText(before, operation) : unsilenced(before, operation);
    if (!after.ok) {
      return after;
    }
    if (after.value === before) {
      return err({ code: 'nothing-to-do' });
    }
    const changes: readonly TextChange[] = [{ file: operation.file, before, after: after.value }];
    const digest = sha256(JSON.stringify({ operation, revision, changes }));
    return ok({
      plan: { operation, revision, digest, changes: [previewOf(operation.file, before, after.value)], skipped: [] },
      changes,
      wiringChange: undefined,
      install: undefined,
    });
  }

  /** Naming an audit, or taking the name back: `.stacki/audit-names.json` alone, created or removed as needed. */
  private prepareName(root: string, revision: string, operation: Extract<LintOperation, { kind: 'set-name' }>): LintResult<Prepared> {
    let before: string | undefined;
    try {
      before = this.host.port(root).readText(LINT_AUDIT_NAMES_FILE);
    } catch {
      return err({ code: 'unreadable', detail: LINT_AUDIT_NAMES_FILE });
    }
    const names = namesOf(before);
    if (names === undefined) {
      // Never written over: the person's file may only need a comma fixed.
      return err({ code: 'unreadable', detail: LINT_AUDIT_NAMES_FILE });
    }
    if (names.get(operation.tool)?.get(operation.ruleId) === operation.name) {
      return err({ code: 'nothing-to-do' });
    }
    const after = lintAuditNamesText(withLintAuditName(names, operation.tool, operation.ruleId, operation.name));
    const changes: readonly TextChange[] = [{ file: LINT_AUDIT_NAMES_FILE, before, after }];
    const digest = sha256(JSON.stringify({ operation, revision, changes }));
    return ok({
      plan: { operation, revision, digest, changes: [previewOf(LINT_AUDIT_NAMES_FILE, before, after ?? '')], skipped: [] },
      changes,
      wiringChange: undefined,
      install: undefined,
    });
  }

  /**
   * Turning a tool's build step on or off: package.json's scripts and Stacki's record, as one step. The other tools'
   * setup comes from their files alone (the one the operation names was read): their state only decides their own gate.
   */
  private prepareBuildGate(
    root: string,
    revision: string,
    operation: Extract<LintPlanRequest['operation'], { kind: 'set-build-gate' }>,
    detections: readonly ToolDetection[],
    toolState: LintSetupState,
  ): LintResult<Prepared> {
    const setup = setupStates(
      detections.map((detection) => ({
        tool: detection.tool,
        state:
          detection.tool === operation.tool
            ? toolState
            : detection.installed === undefined
              ? 'not-installed'
              : detection.config === undefined
                ? 'no-config'
                : 'configured',
      })),
    );
    const manager = packageManagerOf(root, this.host.homePath).manager;
    const planned = buildGateChanges(root, buildGateInput(root, manager, setup), operation.tool, operation.gate, this.host.editData);
    if (!planned.ok) {
      return planned;
    }
    const { changes, kept } = planned.value;
    const previews: LintFileChange[] = changes.map((change) => previewOf(change.file, change.before, change.after ?? ''));
    const digest = sha256(JSON.stringify({ operation, revision, changes }));
    return ok({
      plan: { operation, revision, digest, changes: previews, skipped: [], ...(kept.length === 0 ? {} : { kept }) },
      changes,
      wiringChange: undefined,
      install: undefined,
    });
  }

  private textChanges(root: string, planned: LintRulePlan): LintResult<readonly TextChange[]> {
    const port = this.host.port(root);
    const changes: TextChange[] = [];
    for (const file of planned.files) {
      let before: string | undefined;
      try {
        before = port.readText(file.file);
      } catch {
        return err({ code: 'unreadable', detail: file.file });
      }
      let after: string;
      if (file.kind === 'text') {
        after = file.text;
      } else {
        if (before === undefined) {
          return err({ code: 'changed', detail: file.file });
        }
        const edited = this.editConfig(before, file);
        if (!edited.ok) {
          return edited;
        }
        after = edited.value;
      }
      if (after !== before) {
        changes.push({ file: file.file, before, after });
      }
    }
    return ok(changes);
  }

  /**
   * A data config's key edits: Oxlint's (`.oxlintrc.json` with its comments, a Vite+ `lint` block) through the literal
   * editor, which refuses a path written as code; every other format through the host's span editors.
   */
  private editConfig(before: string, file: Extract<LintRulePlan['files'][number], { kind: 'data' }>): LintResult<string> {
    if (file.format === 'jsonc' || file.format === 'vite-lint') {
      const edited = editOxlintLiteral(before, file.format, file.file, file.prefix, file.edits);
      return edited.ok ? edited : err({ code: 'set-in-code', detail: file.file });
    }
    return ok(this.host.editData(before, file.format, file.prefix, file.edits));
  }

  async plan(root: string, request: LintPlanRequest): Promise<LintResult<LintPlan>> {
    const prepared = await this.prepare(root, request);
    return prepared.ok ? ok(prepared.value.plan) : prepared;
  }

  async apply(root: string, request: LintApplyRequest): Promise<LintResult<LintApplied>> {
    const prepared = await this.prepare(root, request);
    if (!prepared.ok) {
      return prepared;
    }
    if (prepared.value.plan.digest !== request.plan) {
      return err({ code: 'plan-changed' });
    }
    const install = prepared.value.install;
    if (install !== undefined) {
      return this.install(root, install);
    }
    const wiringChange = request.wiring === 'approved' ? prepared.value.wiringChange : undefined;
    const changes = wiringChange === undefined ? prepared.value.changes : [...prepared.value.changes, wiringChange];
    if (changes.length === 0) {
      return err({ code: 'nothing-to-do' });
    }
    const written = this.writeStep(root, changes, 'forward');
    if (!written.ok) {
      return written;
    }
    const undo = this.undo.record({ root, changes });
    const status = await this.status(root);
    return status.ok ? ok({ status: status.value, undo }) : status;
  }

  private async install(root: string, plan: LintInstallPlan): Promise<LintResult<LintApplied>> {
    if (plan.packages.length === 0) {
      return err({ code: 'nothing-to-do' });
    }
    const outcome = await runLintInstall(root, plan, this.host.installRun, {
      signal: AbortSignal.timeout(LINT_AUDITS_LIMITS.installMsMax),
      homePath: this.host.homePath,
    });
    if (outcome.kind !== 'done') {
      return err({ code: 'install-failed', detail: outcome.kind === 'failed' ? outcome.reason : outcome.reason });
    }
    const status = await this.status(root);
    return status.ok ? ok({ status: status.value }) : status;
  }

  private writeStep(root: string, changes: readonly TextChange[], direction: 'forward' | 'back'): LintResult<void> {
    try {
      const port = this.host.port(root);
      const written = direction === 'forward' ? applyTextStep(port, changes) : revertTextStep(port, changes);
      return written.ok ? ok(undefined) : err({ code: written.error === 'filesystem' ? 'filesystem' : 'changed' });
    } catch {
      return err({ code: 'unreadable' });
    }
  }

  async revert(root: string, request: LintRevertRequest): Promise<LintResult<LintApplied>> {
    const step = this.undo.get(request.token);
    if (step === undefined || step.root !== root) {
      return err({ code: 'undo-gone' });
    }
    const written = this.writeStep(root, step.changes, request.direction === 'undo' ? 'back' : 'forward');
    if (!written.ok) {
      return written;
    }
    const status = await this.status(root);
    return status.ok ? ok({ status: status.value, undo: request.token }) : status;
  }
}

function safeList(directory: string): readonly string[] {
  try {
    return fs.readdirSync(directory);
  } catch {
    return [];
  }
}

function jsonOf(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

/** The names the file holds (none when there is no file); undefined when it is not one Stacki can read. */
function namesOf(text: string | undefined): LintAuditNames | undefined {
  if (text === undefined) {
    return new Map();
  }
  try {
    return parseLintAuditNames(jsonOf(text));
  } catch {
    return undefined;
  }
}

/** The file's text with one silence taken out; `changed` when its comment is no longer where the list said. */
function unsilenced(text: string, operation: Extract<LintOperation, { kind: 'unsilence' }>): LintResult<string> {
  const removed = withoutSilence(text, operation);
  return removed.ok ? removed : err({ code: 'changed', detail: operation.file });
}

/** Each tool's setup state by tool; every tool is named once. */
function setupStates(entries: readonly { readonly tool: LintTool; readonly state: LintSetupState }[]): Readonly<Record<LintTool, LintSetupState>> {
  const stateOf = (tool: LintTool): LintSetupState => {
    const found = entries.find((entry) => entry.tool === tool);
    assert(found !== undefined, 'setupStates: every tool has a state');
    return found.state;
  };
  return { eslint: stateOf('eslint'), oxlint: stateOf('oxlint'), stylelint: stateOf('stylelint'), lighthouse: stateOf('lighthouse') };
}

/** The package that is the tool in this project: vite-plus for Oxlint in a Vite+ project, else the tool's own. */
function toolPackageOf(detection: ToolDetection): string {
  return detection.oxlint?.vitePlus === true ? VITE_PLUS_PACKAGE : LINT_TOOL_PACKAGE[detection.tool];
}
