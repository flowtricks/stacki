// The lint-audits replies as the renderer receives them (shared/ipc/lintAuditsChannels.ts): every reply is parsed here
// before a component reads it (docs/contracts.md, "IPC"). A shape main never sends throws: that is a programmer error,
// not an operating failure. Lists are not capped (a project's findings and rules are its content, AGENTS.md rule 11).
import { boolean, count, data, definedFields, list, record, text, type Data } from '../../core/boundary';
import { err, ok } from '../../core/result';
import {
  LINT_AUDIT_ICONS,
  LINT_PACKAGE_MANAGERS,
  LINT_CATEGORIES,
  LINT_DATA_FORMATS,
  LINT_ERROR_CODES,
  LINT_PRIORITIES,
  LINT_READ_ONLY_REASONS,
  LINT_SEVERITIES,
  LINT_SILENCE_KINDS,
  type LintApplied,
  type LintAudit,
  type LintAuditsStatus,
  type LintBuildGate,
  type LintBuildStatus,
  type LintError,
  type LintFileChange,
  type LintFinding,
  type LintFindingSeverity,
  type LintInstallPlan,
  type LintKeptScript,
  type LintPackage,
  type LintPlan,
  type LintRecommendedState,
  type LintResult,
  type LintRun,
  type LintSettingSource,
  type LintSilence,
  type LintSkipped,
  type LintToolSetup,
  type LintToolStatus,
  type LintWiring,
} from './lintAuditsTypes';
import {
  parseLintLine,
  parseLintOperation,
  parseLintProjectFile,
  parseLintRuleId,
  parseLintSeverity,
  parseLintSilenceTool,
  parseLintTool,
} from './lintAuditsRequests';
import { parseLintAuditName } from './lintAuditNames';

function oneOf<T extends string>(values: readonly T[], what: string): (input: unknown) => T {
  return (input) => {
    const found = values.find((value) => value === input);
    if (found === undefined) {
      throw new Error(`Lint audits: unknown ${what}`);
    }
    return found;
  };
}

const category = oneOf(LINT_CATEGORIES, 'category');
const icon = oneOf(LINT_AUDIT_ICONS, 'icon');
const priority = oneOf(LINT_PRIORITIES, 'priority');
const dataFormat = oneOf(LINT_DATA_FORMATS, 'config format');
const readOnlyReason = oneOf(LINT_READ_ONLY_REASONS, 'read-only reason');
const errorCode = oneOf(LINT_ERROR_CODES, 'error code');
const manager = oneOf(LINT_PACKAGE_MANAGERS, 'package manager');

function findingSeverity(input: unknown): LintFindingSeverity {
  const severity = oneOf(LINT_SEVERITIES, 'severity')(input);
  if (severity === 'off') {
    throw new Error('Lint audits: a finding is an error or a warning');
  }
  return severity;
}

function optionalOf<T>(parse: (input: unknown) => T): (input: unknown) => T | undefined {
  return (input) => (input === undefined ? undefined : parse(input));
}

/** A 1-based position. */
function position(input: unknown): number {
  const value = count(input);
  if (value < 1) {
    throw new Error('Lint audits: a position is 1-based');
  }
  return value;
}

function digestText(input: unknown): string {
  const value = text(input);
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new Error('Lint audits: a digest is a sha-256');
  }
  return value;
}

function source(input: unknown): LintSettingSource {
  const value = record(input);
  const file = parseLintProjectFile(value['file']);
  switch (value['kind']) {
    case 'data':
      return { kind: 'data', file, format: dataFormat(value['format']) };
    case 'stacki':
      return { kind: 'stacki', file };
    case 'code':
      return { kind: 'code', file };
    default:
      throw new Error('Lint audits: unknown setting source');
  }
}

export function parseLintAudit(input: unknown): LintAudit {
  const value = record(input);
  const severity = parseLintSeverity(value['severity']);
  const enabled = boolean(value['enabled']);
  if (enabled !== (severity !== 'off')) {
    throw new Error('Lint audits: an audit is enabled exactly when it is not off');
  }
  const options: readonly Data[] = list(data)(value['options']);
  return {
    tool: parseLintTool(value['tool']),
    ruleId: parseLintRuleId(value['ruleId']),
    ...definedFields({ plugin: optionalOf(text)(value['plugin']) }),
    severity,
    enabled,
    options,
    source: source(value['source']),
    category: category(value['category']),
    icon: icon(value['icon']),
    priority: priority(value['priority']),
    title: text(value['title']),
    ...definedFields({
      name: optionalOf(parseLintAuditName)(value['name']),
      description: optionalOf(text)(value['description']),
      docsUrl: optionalOf(webLink)(value['docsUrl']),
      recommendedId: optionalOf(text)(value['recommendedId']),
    }),
    fixable: boolean(value['fixable']),
  };
}

function webLink(input: unknown): string {
  const value = text(input);
  if (!/^https?:\/\/\S+$/.test(value)) {
    throw new Error('Lint audits: a docs link is http or https');
  }
  return value;
}

export function parseLintFinding(input: unknown): LintFinding {
  const value = record(input);
  return {
    tool: parseLintTool(value['tool']),
    ruleId: parseLintRuleId(value['ruleId']),
    severity: findingSeverity(value['severity']),
    message: text(value['message']),
    ...definedFields({
      file: optionalOf(parseLintProjectFile)(value['file']),
      line: optionalOf(position)(value['line']),
      column: optionalOf(position)(value['column']),
      endLine: optionalOf(position)(value['endLine']),
      endColumn: optionalOf(position)(value['endColumn']),
    }),
    fixable: boolean(value['fixable']),
    ...definedFields({
      page: optionalOf(text)(value['page']),
      selector: optionalOf(text)(value['selector']),
      snippet: optionalOf(text)(value['snippet']),
      measured: optionalOf(text)(value['measured']),
      docsUrl: optionalOf(webLink)(value['docsUrl']),
    }),
    category: category(value['category']),
    icon: icon(value['icon']),
  };
}

function lintPackage(input: unknown): LintPackage {
  const value = record(input);
  return { name: text(value['name']), version: text(value['version']) };
}

function installPlan(input: unknown): LintInstallPlan {
  const value = record(input);
  if (value['section'] !== 'devDependencies') {
    throw new Error('Lint audits: tools install as dev dependencies');
  }
  return { manager: manager(value['manager']), section: 'devDependencies', packages: list(lintPackage)(value['packages']), command: text(value['command']) };
}

function wiring(input: unknown): LintWiring {
  const value = record(input);
  const mode = value['mode'];
  if (mode !== 'apply' && mode !== 'manual') {
    throw new Error('Lint audits: wiring is applied or manual');
  }
  return {
    file: parseLintProjectFile(value['file']),
    managedFile: parseLintProjectFile(value['managedFile']),
    snippet: text(value['snippet']),
    mode,
    ...definedFields({ change: optionalOf(fileChange)(value['change']) }),
  };
}

function setup(input: unknown): LintToolSetup {
  const value = record(input);
  const configFile = optionalOf(parseLintProjectFile)(value['configFile']);
  switch (value['state']) {
    case 'not-installed':
      return { state: 'not-installed', ...definedFields({ configFile }), install: installPlan(value['install']) };
    case 'no-config':
      return { state: 'no-config', version: text(value['version']) };
    case 'configured':
      return {
        state: 'configured',
        version: text(value['version']),
        configFile: parseLintProjectFile(value['configFile']),
        ...definedFields({
          managedFile: optionalOf(parseLintProjectFile)(value['managedFile']),
          readOnly: optionalOf(readOnlyReason)(value['readOnly']),
        }),
      };
    case 'needs-wiring':
      return { state: 'needs-wiring', version: text(value['version']), configFile: parseLintProjectFile(value['configFile']), wiring: wiring(value['wiring']) };
    case 'needs-chrome':
      return { state: 'needs-chrome', version: text(value['version']), ...definedFields({ configFile }) };
    case 'config-error':
      return { state: 'config-error', version: text(value['version']), ...definedFields({ configFile }), detail: text(value['detail']) };
    default:
      throw new Error('Lint audits: unknown setup state');
  }
}

function recommended(input: unknown): LintRecommendedState {
  const value = record(input);
  const state = value['state'];
  if (state !== 'available' && state !== 'already-set') {
    throw new Error('Lint audits: a recommended audit is available or already set');
  }
  return {
    id: text(value['id']),
    tool: parseLintTool(value['tool']),
    ruleId: parseLintRuleId(value['ruleId']),
    title: text(value['title']),
    why: text(value['why']),
    category: category(value['category']),
    icon: icon(value['icon']),
    state,
    ...definedFields({ currentSeverity: optionalOf(parseLintSeverity)(value['currentSeverity']) }),
    severity: findingSeverity(value['severity']),
    missingPackages: list(lintPackage)(value['missingPackages']),
  };
}

function toolStatus(input: unknown): LintToolStatus {
  const value = record(input);
  return {
    tool: parseLintTool(value['tool']),
    setup: setup(value['setup']),
    audits: list(parseLintAudit)(value['audits']),
    recommended: list(recommended)(value['recommended']),
  };
}

/** A package.json script's name: one line of visible text. */
function scriptName(input: unknown): string {
  const value = text(input);
  if (value.length === 0) {
    throw new Error('Lint audits: a script has a name');
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('Lint audits: a script name is one line');
  }
  return value;
}

/** A command line as package.json holds it: one line. */
function commandLine(input: unknown): string {
  const value = text(input);
  if (value.length === 0) {
    throw new Error('Lint audits: a command is not empty');
  }
  if (/[\n\r\u0000]/.test(value)) {
    throw new Error('Lint audits: a command is one line');
  }
  return value;
}

function buildGate(input: unknown): LintBuildGate {
  const value = record(input);
  switch (value['state']) {
    case 'on':
      return { state: 'on', ...definedFields({ script: optionalOf(scriptName)(value['script']) }), removable: boolean(value['removable']) };
    case 'off':
      return { state: 'off' };
    case 'partly':
      return {
        state: 'partly',
        reason: oneOf(['script-missing', 'pre-script-skipped'] as const, 'partly reason')(value['reason']),
        script: scriptName(value['script']),
      };
    case 'manual': {
      const script = record(value['script']);
      return {
        state: 'manual',
        reason: oneOf(['no-build', 'complex-build'] as const, 'manual reason')(value['reason']),
        script: { name: scriptName(script['name']), command: commandLine(script['command']), exists: boolean(script['exists']) },
        run: commandLine(value['run']),
      };
    }
    case 'unavailable':
      return {
        state: 'unavailable',
        reason: oneOf(['not-installed', 'no-config', 'config-error', 'no-package-json'] as const, 'unavailable reason')(value['reason']),
      };
    default:
      throw new Error('Lint audits: unknown build step state');
  }
}

export function parseLintBuildStatus(input: unknown): LintBuildStatus {
  const value = record(input);
  const gates = record(value['gates']);
  return {
    manager: manager(value['manager']),
    gates: { eslint: buildGate(gates['eslint']), stylelint: buildGate(gates['stylelint']), lighthouse: buildGate(gates['lighthouse']) },
  };
}

export function parseLintAuditsStatus(input: unknown): LintAuditsStatus {
  const value = record(input);
  return { revision: digestText(value['revision']), tools: list(toolStatus)(value['tools']), build: parseLintBuildStatus(value['build']) };
}

function keptScript(input: unknown): LintKeptScript {
  const value = record(input);
  return { script: scriptName(value['script']), reason: oneOf(['changed', 'used'] as const, 'kept reason')(value['reason']) };
}

/** One rule a disable comment silences. Its reason is the person's text as written: any line, never capped (rule 11). */
export function parseLintSilence(input: unknown): LintSilence {
  const value = record(input);
  const lines = list(parseLintLine)(value['lines']);
  if (lines.length === 0) {
    throw new Error('Lint audits: a silence is on at least one line');
  }
  const fromLine = parseLintLine(value['fromLine']);
  const toLine = optionalOf(parseLintLine)(value['toLine']);
  if (toLine !== undefined && toLine < fromLine) {
    throw new Error('Lint audits: a silence ends after it starts');
  }
  return {
    tool: parseLintSilenceTool(value['tool']),
    file: parseLintProjectFile(value['file']),
    kind: oneOf(LINT_SILENCE_KINDS, 'silence kind')(value['kind']),
    lines,
    fromLine,
    ...definedFields({ ruleId: optionalOf(parseLintRuleId)(value['ruleId']), reason: optionalOf(text)(value['reason']), toLine }),
  };
}

export function parseLintRun(input: unknown): LintRun {
  const value = record(input);
  const scopeValue = record(value['scope']);
  const scope = scopeValue['kind'] === 'file' ? { kind: 'file' as const, file: parseLintProjectFile(scopeValue['file']) } : { kind: 'project' as const };
  if (scopeValue['kind'] !== 'file' && scopeValue['kind'] !== 'project') {
    throw new Error('Lint audits: a run read the project or one file');
  }
  return {
    tool: parseLintTool(value['tool']),
    scope,
    runId: count(value['runId']),
    findings: list(parseLintFinding)(value['findings']),
    silences: list(parseLintSilence)(value['silences']),
    fileCount: count(value['fileCount']),
    tookMs: count(value['tookMs']),
  };
}

function fileChange(input: unknown): LintFileChange {
  const value = record(input);
  return {
    file: parseLintProjectFile(value['file']),
    line: position(value['line']),
    removed: list(text)(value['removed']),
    added: list(text)(value['added']),
    more: count(value['more']),
    created: boolean(value['created']),
  };
}

function skipped(input: unknown): LintSkipped {
  const value = record(input);
  if (value['reason'] !== 'already-set') {
    throw new Error('Lint audits: a rule is skipped because it is already set');
  }
  return { ruleId: parseLintRuleId(value['ruleId']), reason: 'already-set', severity: parseLintSeverity(value['severity']) };
}

export function parseLintPlan(input: unknown): LintPlan {
  const value = record(input);
  return {
    operation: parseLintOperation(value['operation']),
    revision: digestText(value['revision']),
    digest: digestText(value['digest']),
    changes: list(fileChange)(value['changes']),
    skipped: list(skipped)(value['skipped']),
    ...definedFields({
      wiring: optionalOf(wiring)(value['wiring']),
      install: optionalOf(installPlan)(value['install']),
      kept: optionalOf(list(keptScript))(value['kept']),
    }),
  };
}

export function parseLintApplied(input: unknown): LintApplied {
  const value = record(input);
  const undo = optionalOf(text)(value['undo']);
  if (undo !== undefined && !/^[0-9a-f-]{8,64}$/.test(undo)) {
    throw new Error('Lint audits: an undo token is the one main gave');
  }
  return { status: parseLintAuditsStatus(value['status']), ...definedFields({ undo }) };
}

export function parseLintCancelled(input: unknown): { readonly cancelled: boolean } {
  return { cancelled: boolean(record(input)['cancelled']) };
}

function lintError(input: unknown): LintError {
  const value = record(input);
  return { code: errorCode(value['code']), ...definedFields({ detail: optionalOf(text)(value['detail']) }) };
}

/** Any lint-audits reply: `{ ok: true, value }` parsed by `parseValue`, or `{ ok: false, error }`. */
export function parseLintResult<T>(input: unknown, parseValue: (value: unknown) => T): LintResult<T> {
  const value = record(input);
  if (value['ok'] === true) {
    return ok(parseValue(value['value']));
  }
  if (value['ok'] === false) {
    return err(lintError(value['error']));
  }
  throw new Error('Lint audits: a reply says ok or not');
}
