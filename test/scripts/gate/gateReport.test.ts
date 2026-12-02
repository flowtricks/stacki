// Goal: the gate report (scripts/gate/gateReport.ts) is the artifact C1 restores: what the gate ran,
// how long each stage took, and the tail of each failure. A red job depends on it, so the reader must
// refuse malformed input at the boundary and every bound must hold.
// Methodology: build a report through the writer, serialize it and parse it back; then break one
// field at a time and pin the parser's refusal. Pin both bounds of the output tail, the stage and
// failure counts, and the byte limit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildGateReport,
  GATE_REPORT_LIMITS,
  GATE_REPORT_SCHEMA,
  outputTail,
  parseGateReport,
  parseGateReportText,
  serializeGateReport,
} from '#dist/scripts/gate/gateReport.js';
import type { GateReportInput, GateStage } from '#dist/scripts/gate/gateReport.js';

const stage = (name: string, status: GateStage['status'], durationMs: number): GateStage => ({ name, status, durationMs, command: `npm test -- ${name}` });

const reportInput = (): GateReportInput => ({
  tree: 'a'.repeat(40),
  startedAt: '2026-12-02T10:00:00.000Z',
  finishedAt: '2026-12-02T10:10:00.000Z',
  builds: [stage('build:contracts', 'passed', 12_300)],
  checks: [stage('eslint', 'passed', 43_000), stage('studio verify', 'skipped', 0)],
  suites: [stage('test/scripts/gate/gateReport.test.ts', 'passed', 2_100)],
  failures: [],
  summary: '4/4 stages passed',
});

const base = (): Record<string, unknown> => ({ schema: GATE_REPORT_SCHEMA, ...reportInput() });

const withField = (field: string, value: unknown): unknown => ({ ...base(), [field]: value });

const withStageField = (index: number, field: string, value: unknown): unknown => ({
  ...base(),
  checks: reportInput().checks.map((entry, entryIndex) => (entryIndex === index ? { ...entry, [field]: value } : entry)),
});

const withFailure = (failure: Record<string, unknown>): unknown => ({ ...base(), failures: [failure] });

const invalid = (input: unknown, expected: string): void => {
  const outcome = parseGateReport(input);
  assert.equal(outcome.kind, 'invalid');
  if (outcome.kind !== 'invalid') {
    return;
  }
  assert.ok(
    outcome.problems.some((problem) => problem.includes(expected)),
    `expected a problem mentioning ${JSON.stringify(expected)}, got:\n${outcome.problems.join('\n')}`,
  );
};

test('a built report serializes and parses back unchanged, skipped included', () => {
  const built = buildGateReport(reportInput());
  const outcome = parseGateReportText(serializeGateReport(built));
  assert.equal(outcome.kind, 'parsed');
  if (outcome.kind !== 'parsed') {
    return;
  }
  assert.deepEqual(outcome.report, built);
  assert.equal(outcome.report.checks[1]?.status, 'skipped');
  assert.notEqual(outcome.report.checks[1]?.status, 'passed');
});

test('outputTail keeps the last lines and the last characters, and never writes an empty tail', () => {
  const lines = Array.from({ length: GATE_REPORT_LIMITS.outputLinesMax + 50 }, (_, index) => `line ${index}`).join('\n');
  const tail = outputTail(lines);
  assert.equal(tail.split('\n').length, GATE_REPORT_LIMITS.outputLinesMax);
  assert.ok(tail.startsWith('line 50'));
  assert.ok(tail.endsWith(`line ${GATE_REPORT_LIMITS.outputLinesMax + 49}`));

  const oneLongLine = 'x'.repeat(GATE_REPORT_LIMITS.outputCharsMax + 500);
  assert.equal(outputTail(oneLongLine).length, GATE_REPORT_LIMITS.outputCharsMax);

  assert.equal(outputTail(''), '(no output)');
  assert.equal(outputTail('   \n'), '(no output)');
});

test('the parser refuses a malformed report and names the field', () => {
  invalid(undefined, 'expected an object');
  invalid([], 'expected an object');
  invalid(withField('extra', true), 'unknown field');
  invalid(withField('schema', 'stacki-gate-report/2'), 'schema');
  invalid(withField('tree', 'not-a-sha'), 'git object id');
  invalid(withField('startedAt', '2026-12-02T10:00:00Z'), 'timestamp');
  invalid(withField('summary', ''), 'non-empty string');
  invalid(withField('builds', 'not an array'), 'expected an array');
  invalid(withStageField(0, 'status', 'flaky'), 'is not one of passed, failed, skipped');
  invalid(withStageField(0, 'durationMs', -1), 'non-negative safe integer');
  invalid(withStageField(0, 'durationMs', 1.5), 'non-negative safe integer');
  invalid(withStageField(0, 'name', 'x'.repeat(GATE_REPORT_LIMITS.textCharsMax + 1)), 'exceeds the');
  invalid(
    withField(
      'suites',
      Array.from({ length: GATE_REPORT_LIMITS.stagesMax + 1 }, () => stage('s', 'passed', 0)),
    ),
    'exceeds the',
  );
  invalid(withFailure({ name: 'eslint', outputTail: 'boom', command: 'npm test -- eslint', extra: 1 }), 'unknown field');
  invalid(withFailure({ name: 'eslint', outputTail: '', command: 'npm test -- eslint' }), 'non-empty string');
  invalid(
    withField(
      'failures',
      Array.from({ length: GATE_REPORT_LIMITS.failuresMax + 1 }, () => ({ name: 'x', outputTail: 'y', command: 'z' })),
    ),
    'exceeds the',
  );
});

test('parseGateReportText refuses invalid JSON and text over the byte limit', () => {
  assert.equal(parseGateReportText('not json').kind, 'invalid');
  const oversized = 'x'.repeat(GATE_REPORT_LIMITS.reportBytesMax + 1);
  const outcome = parseGateReportText(oversized);
  assert.equal(outcome.kind, 'invalid');
  if (outcome.kind !== 'invalid') {
    return;
  }
  assert.ok(outcome.problems.some((problem) => problem.includes('larger than')));
});

test('a report over the byte limit refuses to serialize, and the writer refuses an invalid report', () => {
  const padding = 'x'.repeat(1_100);
  const input: GateReportInput = {
    ...reportInput(),
    suites: Array.from({ length: GATE_REPORT_LIMITS.stagesMax }, () => stage(padding, 'passed', 0)),
  };
  const report = buildGateReport(input);
  assert.throws(() => serializeGateReport(report), /exceeds the 4000000 limit/);
  assert.throws(() => buildGateReport({ ...reportInput(), summary: '' }), /invalid/);
});
