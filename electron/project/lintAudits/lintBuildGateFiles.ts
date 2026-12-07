// The files behind "Run when the site builds" (docs/lint-audits.md, "When the site builds"): package.json's scripts,
// read in file order, and Stacki's record of the scripts it added (`.stacki/build-gate.json`). The decisions are pure
// (shared/properties/lintAudits/lintBuildGate.ts); this reads the two files and turns a plan's edits into the text
// changes the service writes as one step. package.json is edited key by key through the app's JSON span editor, so
// key order, indentation, the trailing newline and every other key stay byte for byte.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { record, text } from '../../../shared/core/boundary';
import { err, ok } from '../../../shared/core/result';
import type { LintDataFormat, LintGateTool, LintPackageManager, LintResult, LintSetupState } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import {
  buildGateRecordText,
  LINT_BUILD_RECORD_FILE,
  parseBuildGateRecord,
  planBuildGate,
  type BuildGateInput,
} from '../../../shared/properties/lintAudits/lintBuildGate';
import type { LintDataEdit } from '../../../shared/properties/lintAudits/lintRulePlan';
import type { LintKeptScript } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import type { TextChange } from '../changeSteps/textSteps';

/** The package.json editor the service was given (lintConfigText.ts). */
export type EditData = (text: string, format: LintDataFormat, prefix: readonly string[], edits: readonly LintDataEdit[]) => string;

function readOptional(root: string, file: string): string | undefined {
  try {
    return fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    return undefined;
  }
}

function jsonOf(source: string): unknown {
  try {
    const parsed: unknown = JSON.parse(source);
    return parsed;
  } catch {
    return undefined;
  }
}

/** package.json's scripts in file order; undefined when there is no package.json Stacki can read. A non-string script is skipped. */
export function scriptsOf(packageText: string | undefined): ReadonlyMap<string, string> | undefined {
  if (packageText === undefined) {
    return undefined;
  }
  const parsed = jsonOf(packageText);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const scripts = new Map<string, string>();
  const field = record(parsed)['scripts'];
  if (typeof field !== 'object' || field === null || Array.isArray(field)) {
    return scripts;
  }
  for (const [name, line] of Object.entries(record(field))) {
    if (typeof line === 'string') {
      scripts.set(name, text(line));
    }
  }
  return scripts;
}

/** Stacki's record; a record that does not parse names nothing, so nothing is taken out on its word. */
export function recordOf(recordText: string | undefined): ReadonlyMap<string, string> {
  if (recordText === undefined) {
    return new Map();
  }
  try {
    return parseBuildGateRecord(jsonOf(recordText));
  } catch {
    return new Map();
  }
}

export function buildGateInput(root: string, manager: LintPackageManager, setup: Readonly<Record<LintGateTool, LintSetupState>>): BuildGateInput {
  return {
    scripts: scriptsOf(readOptional(root, 'package.json')),
    manager,
    record: recordOf(readOptional(root, LINT_BUILD_RECORD_FILE)),
    setup,
  };
}

/** The text changes of turning one tool's build step on or off, and the scripts it leaves. */
export function buildGateChanges(
  root: string,
  input: BuildGateInput,
  tool: LintGateTool,
  gate: 'on' | 'off',
  editData: EditData,
): LintResult<{ readonly changes: readonly TextChange[]; readonly kept: readonly LintKeptScript[] }> {
  const planned = planBuildGate(input, tool, gate);
  if (!planned.ok) {
    return planned;
  }
  const changes: TextChange[] = [];
  const packageBefore = readOptional(root, 'package.json');
  if (packageBefore === undefined) {
    return err({ code: 'changed', detail: 'package.json' });
  }
  const edits: LintDataEdit[] = planned.value.scripts.map((edit) =>
    'remove' in edit ? { path: [edit.name], remove: true } : { path: [edit.name], value: edit.command },
  );
  if (edits.length > 0) {
    const packageAfter = editData(packageBefore, 'package-json', ['scripts'], edits);
    if (packageAfter !== packageBefore) {
      changes.push({ file: 'package.json', before: packageBefore, after: packageAfter });
    }
  }
  const recordBefore = readOptional(root, LINT_BUILD_RECORD_FILE);
  const recordAfter = buildGateRecordText(planned.value.record);
  // Only a step that changes package.json touches the record; a record alone never changes what a build runs.
  if (changes.length > 0 && recordAfter !== recordBefore) {
    changes.push({ file: LINT_BUILD_RECORD_FILE, before: recordBefore, after: recordAfter });
  }
  return ok({ changes, kept: planned.value.kept });
}
