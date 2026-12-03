// Goal: check.yml's Windows risk set stays the small, fast, measured set it was chosen as: each entry
// names one real suite (no more, no fewer), a Windows-only bug class and the 1.4.24 run that proved
// it, and the whole set fits its time budget, so the release gate stays about five minutes.
// Methodology: the real suite list from the gate's own discovery and selection (the same code
// `npm test -- <names>` runs), the list's own rule checks on good and broken lists, and the output
// line the workflow reads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { discoverTestFiles, selectSuites, suitesFor } from '#dist/scripts/gate/testDiscovery.js';
import { recordingReporter } from '../../../scripts/release/actionsReport.mts';
import { WINDOWS_RISK_CLASSES, WINDOWS_RISK_LIMITS, WINDOWS_RISK_SUITES, windowsRiskArguments, type WindowsRiskSuite } from '../../../scripts/release/windowsRiskSuites.mts';

const realSuites = suitesFor(discoverTestFiles(process.cwd()));

test('every entry selects exactly one real suite, the one it names', () => {
  for (const entry of WINDOWS_RISK_SUITES) {
    const { selected, unmatched } = selectSuites(realSuites, [entry.name]);
    assert.deepEqual(unmatched, [], `${entry.name} matches a suite`);
    assert.deepEqual(
      selected.map((suite) => suite.name),
      [entry.name],
      `${entry.name} selects only itself (a path query is a prefix)`,
    );
  }
  const all = selectSuites(realSuites, windowsRiskArguments(WINDOWS_RISK_SUITES).split(' '));
  assert.equal(all.selected.length, WINDOWS_RISK_SUITES.length);
});

test('every entry has a Windows-only class and its evidence from the 1.4.24 runs', () => {
  for (const entry of WINDOWS_RISK_SUITES) {
    assert.ok(WINDOWS_RISK_CLASSES.includes(entry.riskClass), entry.name);
    assert.match(entry.evidence, /run(?:s)? 470\d{8}/, `${entry.name} names the run that proved it`);
    assert.doesNotMatch(entry.name, /Chromium$/, 'Chromium timing probes are the flakes that made the rounds; they stay out');
  }
  const covered = new Set(WINDOWS_RISK_SUITES.map((entry) => entry.riskClass));
  for (const riskClass of ['short-temp-path', 'cmd-shim', 'file-lock', 'file-url-import', 'package-command-caret'] as const) {
    assert.ok(covered.has(riskClass), `the set covers ${riskClass}`);
  }
});

test('the list checks its own rules, and the workflow gets one plain line', () => {
  const line = windowsRiskArguments(WINDOWS_RISK_SUITES);
  assert.doesNotMatch(line, /[\n"'$`;&|]/, 'nothing a shell would read as more than words');
  const { reporter, report } = recordingReporter();
  reporter.output('suites', line);
  assert.equal(report.outputs.get('suites'), line);
  const sample: WindowsRiskSuite = { name: 'shared/ipc/pageSave', riskClass: 'file-lock', secondsMeasured: 3, evidence: 'run 47010859329' };
  assert.throws(() => windowsRiskArguments([]), /Assertion failed: windowsRiskArguments: at least one suite/);
  assert.throws(() => windowsRiskArguments([sample, sample]), /no suite twice/);
  assert.throws(() => windowsRiskArguments([{ ...sample, name: 'a; rm -rf /' }]), /is a plain suite path/);
  assert.throws(() => windowsRiskArguments([{ ...sample, secondsMeasured: WINDOWS_RISK_LIMITS.suiteSecondsMax + 1 }]), /fast enough/);
  const heavy = Array.from({ length: 10 }, (_, index) => ({ ...sample, name: `suite${index}`, secondsMeasured: WINDOWS_RISK_LIMITS.suiteSecondsMax }));
  assert.throws(() => windowsRiskArguments(heavy), /fits its time budget/);
  assert.throws(() => windowsRiskArguments(Array.from({ length: WINDOWS_RISK_LIMITS.suitesMax + 1 }, (_, index) => ({ ...sample, name: `s${index}`, secondsMeasured: 1 }))), /stays small/);
});
