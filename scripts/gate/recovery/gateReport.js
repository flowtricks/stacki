'use strict';
// The gate report (docs/verification/evidence.md §5): `npm test -- --report=<path>`
// writes what the gate ran, how long it took and how to reproduce each failure,
// so a red job can be read without scrolling a log and a green job leaves a
// record of its suites.
//
// The report is a boundary value like the verify report: versioned, bounded, and
// parsed before anything reads it. The writer validates through the reader for
// the same reason: a field this module would refuse to read can never be written.
Object.defineProperty(exports, '__esModule', { value: true });
exports.GATE_STAGE_STATUSES = exports.GATE_REPORT_LIMITS = exports.GATE_REPORT_SCHEMA = void 0;
exports.outputTail = outputTail;
exports.buildGateReport = buildGateReport;
exports.serializeGateReport = serializeGateReport;
exports.parseGateReportText = parseGateReportText;
exports.parseGateReport = parseGateReport;
exports.GATE_REPORT_SCHEMA = 'stacki-gate-report/1';
exports.GATE_REPORT_LIMITS = {
  /** Command names and their arithmetic. The gate runs about 1600 suites. */
  stagesMax: 4_000,
  /** Failures kept in full; the rest are counted in the summary. */
  failuresMax: 200,
  /** Lines of a failed command's output kept as its tail. */
  outputLinesMax: 200,
  /** Characters of a failed command's output kept as its tail. */
  outputCharsMax: 8_000,
  /** Characters in a command's name or reproduction line. */
  textCharsMax: 2_000,
  /** Bytes of report.json; a reader refuses a larger report. */
  reportBytesMax: 4_000_000,
};
exports.GATE_STAGE_STATUSES = ['passed', 'failed', 'skipped'];
const SHA = /^[0-9a-f]{7,64}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const STAGE_KEYS = new Set(['name', 'status', 'durationMs', 'command']);
const FAILURE_KEYS = new Set(['name', 'outputTail', 'command']);
const REPORT_KEYS = new Set(['schema', 'tree', 'startedAt', 'finishedAt', 'builds', 'checks', 'suites', 'failures', 'summary']);
/** The last `outputLinesMax` lines of a failed command, bounded in characters too. */
function outputTail(output) {
  const lines = output.split('\n').slice(-exports.GATE_REPORT_LIMITS.outputLinesMax);
  const tail = lines.join('\n');
  if (tail.length <= exports.GATE_REPORT_LIMITS.outputCharsMax) {
    return tail;
  }
  return tail.slice(tail.length - exports.GATE_REPORT_LIMITS.outputCharsMax);
}
function buildGateReport(input) {
  const candidate = { schema: exports.GATE_REPORT_SCHEMA, ...input };
  const outcome = parseGateReport(candidate);
  if (outcome.kind === 'invalid') {
    throw new Error(`buildGateReport: the report it built is invalid:\n  ${outcome.problems.join('\n  ')}`);
  }
  return outcome.report;
}
function serializeGateReport(report) {
  const text = `${JSON.stringify(report, undefined, 2)}\n`;
  const bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > exports.GATE_REPORT_LIMITS.reportBytesMax) {
    throw new Error(`serializeGateReport: ${bytes} bytes exceeds the ${exports.GATE_REPORT_LIMITS.reportBytesMax} limit`);
  }
  return text;
}
function parseGateReportText(text) {
  if (Buffer.byteLength(text, 'utf8') > exports.GATE_REPORT_LIMITS.reportBytesMax) {
    return { kind: 'invalid', problems: [`gate report: larger than ${exports.GATE_REPORT_LIMITS.reportBytesMax} bytes`] };
  }
  let input;
  try {
    input = JSON.parse(text);
  } catch (error) {
    return { kind: 'invalid', problems: [`gate report: not valid JSON (${String(error)})`] };
  }
  return parseGateReport(input);
}
function parseGateReport(input) {
  const problems = [];
  if (!isRecord(input)) {
    return { kind: 'invalid', problems: ['gate report: expected an object'] };
  }
  for (const key of Object.keys(input)) {
    if (!REPORT_KEYS.has(key)) {
      problems.push(`gate report.${key}: unknown field`);
    }
  }
  if (input['schema'] !== exports.GATE_REPORT_SCHEMA) {
    problems.push(`gate report.schema: expected "${exports.GATE_REPORT_SCHEMA}"`);
  }
  const tree = readText(input['tree'], 'gate report.tree', problems);
  if (tree !== undefined && !SHA.test(tree)) {
    problems.push('gate report.tree: expected a git object id');
  }
  const startedAt = readTimestamp(input['startedAt'], 'gate report.startedAt', problems);
  const finishedAt = readTimestamp(input['finishedAt'], 'gate report.finishedAt', problems);
  const builds = readStages(input['builds'], 'gate report.builds', problems);
  const checks = readStages(input['checks'], 'gate report.checks', problems);
  const suites = readStages(input['suites'], 'gate report.suites', problems);
  const failures = readFailures(input['failures'], problems);
  const summary = readText(input['summary'], 'gate report.summary', problems);
  if (problems.length > 0) {
    return { kind: 'invalid', problems };
  }
  // Every field below already produced a problem when it was missing, so these
  // checks hold by construction; they are written out so the result is typed
  // without an assertion (AGENTS.md §2: parse, do not claim).
  if (tree === undefined || startedAt === undefined || finishedAt === undefined || summary === undefined) {
    return { kind: 'invalid', problems: ['gate report: a required field is missing'] };
  }
  return { kind: 'parsed', report: { schema: exports.GATE_REPORT_SCHEMA, tree, startedAt, finishedAt, builds, checks, suites, failures, summary } };
}
function readStages(input, where, problems) {
  if (!Array.isArray(input)) {
    problems.push(`${where}: expected an array`);
    return [];
  }
  if (input.length > exports.GATE_REPORT_LIMITS.stagesMax) {
    problems.push(`${where}: ${input.length} entries exceeds the ${exports.GATE_REPORT_LIMITS.stagesMax} limit`);
    return [];
  }
  const stages = [];
  for (const [index, entry] of input.entries()) {
    const entryWhere = `${where}[${index}]`;
    if (!isRecord(entry)) {
      problems.push(`${entryWhere}: expected an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!STAGE_KEYS.has(key)) {
        problems.push(`${entryWhere}.${key}: unknown field`);
      }
    }
    const name = readText(entry['name'], `${entryWhere}.name`, problems);
    const status = readChoice(entry['status'], `${entryWhere}.status`, problems);
    const durationMs = readInteger(entry['durationMs'], `${entryWhere}.durationMs`, problems);
    const command = readText(entry['command'], `${entryWhere}.command`, problems);
    if (name === undefined || status === undefined || durationMs === undefined || command === undefined) {
      continue;
    }
    stages.push({ name, status, durationMs, command });
  }
  return stages;
}
function readFailures(input, problems) {
  if (!Array.isArray(input)) {
    problems.push('gate report.failures: expected an array');
    return [];
  }
  if (input.length > exports.GATE_REPORT_LIMITS.failuresMax) {
    problems.push(`gate report.failures: ${input.length} entries exceeds the ${exports.GATE_REPORT_LIMITS.failuresMax} limit`);
    return [];
  }
  const failures = [];
  for (const [index, entry] of input.entries()) {
    const where = `gate report.failures[${index}]`;
    if (!isRecord(entry)) {
      problems.push(`${where}: expected an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!FAILURE_KEYS.has(key)) {
        problems.push(`${where}.${key}: unknown field`);
      }
    }
    const name = readText(entry['name'], `${where}.name`, problems);
    const outputTailText = readText(entry['outputTail'], `${where}.outputTail`, problems);
    const command = readText(entry['command'], `${where}.command`, problems);
    if (name === undefined || outputTailText === undefined || command === undefined) {
      continue;
    }
    failures.push({ name, outputTail: outputTailText, command });
  }
  return failures;
}
function readText(input, where, problems) {
  if (typeof input !== 'string') {
    problems.push(`${where}: expected a string`);
    return undefined;
  }
  if (input.trim().length === 0) {
    problems.push(`${where}: expected a non-empty string`);
    return undefined;
  }
  if (input.length > exports.GATE_REPORT_LIMITS.textCharsMax) {
    problems.push(`${where}: ${input.length} characters exceeds the ${exports.GATE_REPORT_LIMITS.textCharsMax} limit`);
    return undefined;
  }
  return input;
}
function readTimestamp(input, where, problems) {
  if (typeof input !== 'string' || !TIMESTAMP.test(input)) {
    problems.push(`${where}: expected an ISO 8601 UTC timestamp with milliseconds`);
    return undefined;
  }
  return input;
}
function readInteger(input, where, problems) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < 0) {
    problems.push(`${where}: expected a non-negative safe integer`);
    return undefined;
  }
  return input;
}
function readChoice(input, where, problems) {
  if (typeof input !== 'string') {
    problems.push(`${where}: expected one of ${exports.GATE_STAGE_STATUSES.join(', ')}`);
    return undefined;
  }
  const status = exports.GATE_STAGE_STATUSES.find((candidate) => candidate === input);
  if (status === undefined) {
    problems.push(`${where}: "${input}" is not one of ${exports.GATE_STAGE_STATUSES.join(', ')}`);
  }
  return status;
}
function isRecord(value) {
  return value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value);
}
