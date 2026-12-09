// Reads what each tool runs in a project (docs/lint-audits.md, "Reading a project's audits"): the effective rules come
// from the tool itself (`eslint --print-config`, `oxlint --print-config` (through `vp lint` in a Vite+ project),
// `stylelint --print-config`, and for a Lighthouse CI config written as
// code, the config as Node loads it), never from parsing a config written as code. The descriptions and links come
// from the tools too: ESLint's rule meta, a Lighthouse report's audit titles. Category, icon and priority are derived.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { err, ok, type Result } from '../../../shared/core/result';
import { toRecord } from '../../../shared/core/record';
import { chooseLintAuditIcon } from '../../../shared/properties/lintAudits/lintAuditIcon';
import { LINT_AUDITS_LIMITS } from '../../../shared/properties/lintAudits/lintAuditsLimits';
import type { LintAudit, LintError, LintSettingSource, LintTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { recommendedFor } from '../../../shared/properties/lintAudits/lintRecommended';
import { lintPriority, lintRuleCategory, lintRulePlugin } from '../../../shared/properties/lintAudits/lintRuleFacts';
import { includeRuleIds, includeRuleSetting, placementOf, type LintConfigModel } from '../../../shared/properties/lintAudits/lintRulePlan';
import {
  parseEslintPrintConfig,
  parseEslintRuleDescriptions,
  parseLighthouseAssertionsConfig,
  parseLighthouseReport,
  parseOxlintPrintConfig,
  parseOxlintRules,
  parseStylelintPrintConfig,
  type LighthouseAuditMeta,
  type ToolRuleMeta,
  type ToolRuleSetting,
} from '../../../shared/properties/lintAudits/lintToolOutput';
import { parseConfigText, type ToolDetection } from './lintDetect';
import { complaintOf, type ToolProcessOutcome } from './lintProcess';
import {
  ESLINT_DESCRIBE_SCRIPT,
  eslintPrintConfigArguments,
  LIGHTHOUSE_CONFIG_SCRIPT,
  oxlintPrintConfigArguments,
  oxlintRulesArguments,
  REPRESENTATIVE_FILES,
  stylelintPrintConfigArguments,
} from './lintToolCommands';

/** Runs Node with these arguments in the project; the service gives it the resolved Node and a deadline. */
export type NodeRunner = (argv: readonly string[], cwd: string, deadlineMs: number, signal: AbortSignal) => Promise<ToolProcessOutcome>;

/** What one tool runs, read for the panel and for planning a change. */
export interface ToolReading {
  readonly model: LintConfigModel;
  readonly meta: ReadonlyMap<string, ToolRuleMeta>;
  readonly lighthouse: ReadonlyMap<string, LighthouseAuditMeta>;
}

type ReadResult<T> = Result<T, LintError>;

function outputOf(outcome: ToolProcessOutcome, root: string): ReadResult<string> {
  switch (outcome.kind) {
    case 'exited':
      return outcome.code === 0 ? ok(outcome.stdout) : err({ code: 'unreadable', detail: complaintOf(outcome.stderr, root) });
    case 'timeout':
      return err({ code: 'timeout' });
    case 'cancelled':
      return err({ code: 'cancelled' });
    case 'failed':
      return err({ code: 'failed', detail: outcome.detail });
    default: {
      const exhaustive: never = outcome;
      return exhaustive;
    }
  }
}

function jsonOf(stdout: string): unknown {
  const trimmed = stdout.trim();
  // ESLint prints `undefined` for a file no config object matches: no rules apply there.
  if (trimmed === 'undefined' || trimmed.length === 0) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed;
  } catch {
    return undefined;
  }
}

async function printedRules(
  root: string,
  detection: ToolDetection,
  run: NodeRunner,
  signal: AbortSignal,
): Promise<ReadResult<{ readonly rules: ReadonlyMap<string, ToolRuleSetting>; readonly defaultSeverity: 'error' | 'warning' }>> {
  const installed = detection.installed;
  if (installed === undefined || detection.tool === 'lighthouse' || detection.tool === 'oxlint') {
    return ok({ rules: new Map(), defaultSeverity: 'error' });
  }
  const tool = detection.tool;
  const rules = new Map<string, ToolRuleSetting>();
  let defaultSeverity: 'error' | 'warning' = 'error';
  for (const file of REPRESENTATIVE_FILES[tool]) {
    const argv = tool === 'eslint' ? eslintPrintConfigArguments(file) : stylelintPrintConfigArguments(file);
    const output = outputOf(await run([installed.entry, ...argv], root, LINT_AUDITS_LIMITS.readMsMax, signal), root);
    if (!output.ok) {
      return output;
    }
    const json = jsonOf(output.value);
    const parsed = tool === 'eslint' ? parseEslintPrintConfig(json) : parseStylelintPrintConfig(json);
    if (!parsed.ok) {
      return err({ code: 'output-invalid', detail: parsed.error.detail });
    }
    defaultSeverity = parsed.value.defaultSeverity;
    for (const [ruleId, setting] of parsed.value.rules) {
      if (!rules.has(ruleId)) {
        rules.set(ruleId, setting);
      }
    }
  }
  return ok({ rules, defaultSeverity });
}

async function eslintDescriptions(root: string, run: NodeRunner, signal: AbortSignal): Promise<ReadonlyMap<string, ToolRuleMeta>> {
  const argv = ['--input-type=module', '-e', ESLINT_DESCRIBE_SCRIPT, ...REPRESENTATIVE_FILES.eslint];
  const output = outputOf(await run(argv, root, LINT_AUDITS_LIMITS.readMsMax, signal), root);
  // Descriptions are words for the panel; a project whose ESLint cannot describe its rules still lists them by id.
  const parsed = output.ok ? parseEslintRuleDescriptions(jsonOf(output.value)) : undefined;
  return parsed?.ok === true ? parsed.value : new Map();
}

/** How Oxlint runs here: its own binary, or Vite+'s `vp lint`. */
export function oxlintRunner(detection: ToolDetection): 'oxlint' | 'vite-plus' {
  return detection.oxlint?.vitePlus === true ? 'vite-plus' : 'oxlint';
}

/**
 * Oxlint's effective rules (`--print-config`, every rule its categories turn on written out) and its words for them
 * (`--rules --format json`: the docs link and whether it fixes). Oxlint prints a config it cannot read on stdout, so a
 * failure's words are taken from either stream.
 */
async function oxlintRules(
  root: string,
  detection: ToolDetection,
  run: NodeRunner,
  signal: AbortSignal,
): Promise<ReadResult<{ readonly rules: ReadonlyMap<string, ToolRuleSetting>; readonly meta: ReadonlyMap<string, ToolRuleMeta> }>> {
  const installed = detection.installed;
  if (installed === undefined) {
    return ok({ rules: new Map(), meta: new Map() });
  }
  const runner = oxlintRunner(detection);
  const printed = await run([installed.entry, ...oxlintPrintConfigArguments(runner)], root, LINT_AUDITS_LIMITS.readMsMax, signal);
  const output = outputOf(printed.kind === 'exited' && printed.code !== 0 ? { ...printed, stderr: `${printed.stderr}\n${printed.stdout}` } : printed, root);
  if (!output.ok) {
    return output;
  }
  const parsed = parseOxlintPrintConfig(jsonOf(output.value));
  if (!parsed.ok) {
    return err({ code: 'output-invalid', detail: parsed.error.detail });
  }
  const listed = outputOf(await run([installed.entry, ...oxlintRulesArguments(runner)], root, LINT_AUDITS_LIMITS.readMsMax, signal), root);
  // The list is words for the panel; a project whose Oxlint cannot list its rules still shows them by id.
  const described = listed.ok ? parseOxlintRules(jsonOf(listed.value)) : undefined;
  return ok({ rules: parsed.value.rules, meta: described?.ok === true ? described.value : new Map() });
}

/** Lighthouse's words for its audits, from the newest report a run left in `.lighthouseci/`. */
export function lighthouseMetaOf(root: string): ReadonlyMap<string, LighthouseAuditMeta> {
  const directory = path.join(root, '.lighthouseci');
  let newest: { readonly file: string; readonly time: number } | undefined;
  try {
    for (const name of fs.readdirSync(directory)) {
      if (/^lhr-\d+(-\d+)?\.json$/.test(name)) {
        const time = fs.statSync(path.join(directory, name)).mtimeMs;
        if (newest === undefined || time > newest.time) {
          newest = { file: path.join(directory, name), time };
        }
      }
    }
  } catch {
    return new Map();
  }
  if (newest === undefined) {
    return new Map();
  }
  const parsed = parseLighthouseReport(jsonOf(fs.readFileSync(newest.file, 'utf8')));
  return parsed.ok ? parsed.value : new Map();
}

/** Whether the project's Lighthouse CI config says how many times each page is measured; unreadable counts as saying so. */
export async function lighthouseRunCount(
  root: string,
  config: NonNullable<ToolDetection['config']>,
  run: NodeRunner,
  signal: AbortSignal,
): Promise<'configured' | 'unset'> {
  const data = await lighthouseConfigData(root, config, run, signal);
  if (!data.ok) {
    return 'configured';
  }
  const collect = toRecord(toRecord(toRecord(data.value)?.['ci'])?.['collect']);
  return collect?.['numberOfRuns'] === undefined ? 'unset' : 'configured';
}

async function lighthouseConfigData(
  root: string,
  config: NonNullable<ToolDetection['config']>,
  run: NodeRunner,
  signal: AbortSignal,
): Promise<ReadResult<unknown>> {
  if (config.form === 'data') {
    return ok(config.data);
  }
  const output = outputOf(await run(['--input-type=module', '-e', LIGHTHOUSE_CONFIG_SCRIPT, config.file], root, LINT_AUDITS_LIMITS.readMsMax, signal), root);
  return output.ok ? ok(jsonOf(output.value)) : output;
}

async function lighthouseRules(
  root: string,
  detection: ToolDetection,
  run: NodeRunner,
  signal: AbortSignal,
): Promise<ReadResult<ReadonlyMap<string, ToolRuleSetting>>> {
  const config = detection.config;
  if (config === undefined) {
    return ok(new Map());
  }
  const data = await lighthouseConfigData(root, config, run, signal);
  if (!data.ok) {
    return data;
  }
  const parsed = parseLighthouseAssertionsConfig(data.value);
  return parsed.ok ? ok(parsed.value.rules) : err({ code: 'output-invalid', detail: parsed.error.detail });
}

/** ESLint plugin prefixes the project's own rules use: a rule of a plugin proves the config loads it. */
function eslintPluginsOf(rules: ReadonlyMap<string, ToolRuleSetting>): ReadonlySet<string> {
  const plugins = new Set<string>();
  for (const ruleId of rules.keys()) {
    const plugin = lintRulePlugin('eslint', ruleId);
    if (plugin !== undefined) {
      plugins.add(plugin);
    }
  }
  return plugins;
}

/** Reads one tool's effective rules and their words. A tool that is not installed reads as no rules. */
export async function readTool(root: string, detection: ToolDetection, run: NodeRunner, signal: AbortSignal): Promise<ReadResult<ToolReading>> {
  const managedData = detection.managed === undefined ? undefined : parseConfigText(detection.managed.text, 'json');
  let effective: ReadonlyMap<string, ToolRuleSetting> = new Map();
  let defaultSeverity: 'error' | 'warning' = 'error';
  let meta: ReadonlyMap<string, ToolRuleMeta> = new Map();
  let lighthouse: ReadonlyMap<string, LighthouseAuditMeta> = new Map();
  if (detection.tool === 'lighthouse') {
    const rules = await lighthouseRules(root, detection, run, signal);
    if (!rules.ok) {
      return rules;
    }
    effective = rules.value;
    lighthouse = lighthouseMetaOf(root);
  } else if (detection.tool === 'oxlint') {
    if (detection.config !== undefined) {
      const rules = await oxlintRules(root, detection, run, signal);
      if (!rules.ok) {
        return rules;
      }
      effective = rules.value.rules;
      meta = rules.value.meta;
    }
  } else if (detection.installed !== undefined && detection.config !== undefined) {
    const printed = await printedRules(root, detection, run, signal);
    if (!printed.ok) {
      return printed;
    }
    effective = printed.value.rules;
    defaultSeverity = printed.value.defaultSeverity;
    meta = detection.tool === 'eslint' ? await eslintDescriptions(root, run, signal) : new Map();
  }
  const model: LintConfigModel = {
    tool: detection.tool,
    config: detection.config,
    eslintSystem: detection.eslintSystem,
    managed: detection.managed === undefined ? undefined : { file: detection.managed.file, data: managedData, referenced: detection.managed.referenced },
    effective,
    stylelintDefaultSeverity: defaultSeverity,
    eslintPlugins: eslintPluginsOf(effective),
    ...(detection.oxlint?.vitePlusConfig === undefined ? {} : { vitePlusConfig: detection.oxlint.vitePlusConfig }),
  };
  return ok({ model, meta, lighthouse });
}

function settingSource(model: LintConfigModel, ruleId: string): LintSettingSource {
  const placement = placementOf(model, ruleId);
  switch (placement.kind) {
    case 'data':
      return { kind: 'data', file: placement.config.file, format: placement.config.format };
    case 'stacki':
      return { kind: 'stacki', file: placement.file };
    case 'code':
    case 'none':
      return { kind: 'code', file: model.config?.file ?? 'package.json' };
    default: {
      const exhaustive: never = placement;
      return exhaustive;
    }
  }
}

/** Every audit one tool runs, in the tool's order, then the include's rules it does not read yet. */
export function auditsOf(reading: ToolReading): readonly LintAudit[] {
  const { model } = reading;
  const settings = new Map(model.effective);
  // Rules written in Stacki's include that the tool does not read yet (the config is not wired) are listed too.
  for (const ruleId of includeRuleIds(model)) {
    const written = includeRuleSetting(model, ruleId);
    if (!settings.has(ruleId) && written !== undefined) {
      settings.set(ruleId, written);
    }
  }
  return [...settings].map(([ruleId, setting]) => auditOf(reading, ruleId, setting));
}

function auditOf(reading: ToolReading, ruleId: string, setting: ToolRuleSetting): LintAudit {
  const { model } = reading;
  const tool: LintTool = model.tool;
  const known = reading.lighthouse.get(ruleId);
  const meta = reading.meta.get(ruleId);
  const category = lintRuleCategory(tool, ruleId, known?.category);
  const plugin = lintRulePlugin(tool, ruleId);
  const recommended = recommendedFor(tool, ruleId, setting.options);
  const title = known?.title ?? meta?.description ?? ruleId;
  const description = tool === 'lighthouse' ? known?.description : undefined;
  const icon = chooseLintAuditIcon({
    tool,
    ruleId,
    category,
    ...(plugin === undefined ? {} : { plugin }),
    // A recommended entry's plain title is Stacki's own words for that rule, so it may pick the icon too.
    title: recommended?.title ?? title,
  }).icon;
  return {
    tool,
    ruleId,
    ...(plugin === undefined ? {} : { plugin }),
    severity: setting.severity,
    enabled: setting.severity !== 'off',
    options: setting.options,
    source: settingSource(model, ruleId),
    category,
    icon,
    priority: lintPriority(setting.severity, known?.weight),
    title,
    ...(description === undefined ? {} : { description }),
    ...(meta?.docsUrl === undefined ? {} : { docsUrl: meta.docsUrl }),
    fixable: meta?.fixable ?? false,
    ...(recommended === undefined ? {} : { recommendedId: recommended.id }),
  };
}
