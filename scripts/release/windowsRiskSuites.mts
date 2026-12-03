#!/usr/bin/env node
// Usage (check.yml's `test windows risk (windows-latest)` job, and release:preflight to print them):
//
//   node --experimental-strip-types scripts/release/windowsRiskSuites.mts
//
// The Windows risk set: the suites that failed on Windows only in the 1.4.24 release, each for one of
// the Windows-only bug classes, after the local gate (macOS) was green. They are the release gate's
// only tests on GitHub (check.yml); the full suite runs locally in the pre-push gate and on GitHub
// every night (suite.yml), and never blocks a release. Why these: a Windows-only class cannot be
// caught on a developer's Mac, and each of these suites was red on Windows in run 47010859329 or
// 47029225106 for exactly that reason, so the set is the measured value of a Windows job, not a
// guess. Together they take about two minutes of suite time on the Windows runner (run 47094947943),
// so the job finishes in about five minutes with its install and build.
//
// Rules for the list: every entry names the class and the run that proved it; timing-only failures
// (Chromium frames, races) stay out, because they are the flakes that made the 1.4.24 rounds; a
// suite slower than WINDOWS_RISK_LIMITS.suiteSecondsMax is out, so the job stays fast. The test in
// test/scripts/release/windowsRiskSuites.test.ts holds every rule, and that each name selects exactly
// one real suite.

import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { systemReporter } from './actionsReport.mts';

export const WINDOWS_RISK_LIMITS = {
  suitesMax: 16,
  // The slowest suite measured on the Windows runner may take; projectScale (115 s) is out.
  suiteSecondsMax: 30,
  // The sum of the measured times; the suites run in parallel, so the job's wall time is less.
  totalSecondsMax: 240,
} as const satisfies Record<string, number>;

export const WINDOWS_RISK_CLASSES = ['short-temp-path', 'cmd-shim', 'file-lock', 'file-url-import', 'package-command-caret', 'file-mode'] as const;
export type WindowsRiskClass = (typeof WINDOWS_RISK_CLASSES)[number];

export interface WindowsRiskSuite {
  // The suite's path under test/, without the extension: what `npm test -- <name>` selects.
  readonly name: string;
  readonly riskClass: WindowsRiskClass;
  // Seconds on the Windows runner in run 47094947943 (green), for the job's budget.
  readonly secondsMeasured: number;
  // The first error the 1.4.24 Windows run printed for it.
  readonly evidence: string;
}

export const WINDOWS_RISK_SUITES: readonly WindowsRiskSuite[] = [
  {
    name: 'electron/content/sources/sheetSourceBuild',
    riskClass: 'file-url-import',
    secondsMeasured: 22.3,
    evidence: 'run 47010859329: ERR_UNSUPPORTED_ESM_URL_SCHEME from `--import=C:\\...` (fixed with preloadImportFlag)',
  },
  {
    name: 'electron/content/sources/sheetSourceService',
    riskClass: 'file-lock',
    secondsMeasured: 23.5,
    evidence: 'run 47010859329: EBUSY rmdir of the temporary folder while a runner still worked in it',
  },
  {
    name: 'electron/project/seo/seoGeneratedAstro',
    riskClass: 'short-temp-path',
    secondsMeasured: 7.2,
    evidence: 'run 47010859329: ERR_MODULE_NOT_FOUND under RUNNER~1, the 8.3 temporary path (fixed with longTemporaryFolder)',
  },
  {
    name: 'electron/project/siteSettings/siteSettingsBuild',
    riskClass: 'short-temp-path',
    secondsMeasured: 16,
    evidence: 'run 47010859329: "assets are served under the base" (Astro started in the short path attached no stylesheet)',
  },
  {
    name: 'electron/project/packages/packagesBuild',
    riskClass: 'package-command-caret',
    secondsMeasured: 5,
    evidence: 'run 47010859329: an update was not kept: cmd.exe ate npm\'s `^` range (fixed in ec734b505)',
  },
  {
    name: 'electron/project/packages/packagesService',
    riskClass: 'cmd-shim',
    secondsMeasured: 6.5,
    evidence: 'run 47010859329: an update was not kept: the real npm ran instead of the stand-in .cmd shim (fixed in 56b3274ac)',
  },
  {
    name: 'electron/project/fonts/fontChanges',
    riskClass: 'file-lock',
    secondsMeasured: 1.6,
    evidence: 'runs 47010859329 and 47029225106: a font file Windows would not delete (icacls; e4f9b65c7, d4b099889)',
  },
  {
    name: 'shared/ipc/pageSave',
    riskClass: 'file-lock',
    secondsMeasured: 3,
    evidence: 'run 47010859329: a failed replacement did not report EPERM (held-rename retry, 2fec144d7)',
  },
  {
    name: 'electron/content/sources/rest/restSourceService',
    riskClass: 'file-mode',
    secondsMeasured: 20.2,
    evidence: 'run 47010859329: .env mode expected 384 (0o600), which Windows does not keep',
  },
  {
    name: 'electron/project/deepLink/deepLinkService',
    riskClass: 'short-temp-path',
    secondsMeasured: 5.8,
    evidence: 'run 47010859329: Open with git named the temporary root by its short path (fixed in 8c7e5dba9)',
  },
  {
    name: 'renderer/editor/saveRecovery',
    riskClass: 'file-lock',
    secondsMeasured: 15.5,
    evidence: 'run 47010859329: recovery after a held rename (Windows only; 2fec144d7)',
  },
];

/** The suite names, space separated, after checking the list against its own rules. */
export function windowsRiskArguments(suites: readonly WindowsRiskSuite[]): string {
  assert(suites.length > 0, 'windowsRiskArguments: at least one suite');
  assert(suites.length <= WINDOWS_RISK_LIMITS.suitesMax, 'windowsRiskArguments: the set stays small');
  const names = suites.map((suite) => suite.name);
  assert(new Set(names).size === names.length, 'windowsRiskArguments: no suite twice');
  for (const suite of suites) {
    // A shell word without quoting: the job passes the list through an environment variable.
    assert(/^[a-z][\w/-]{1,150}$/i.test(suite.name), `windowsRiskArguments: ${suite.name} is a plain suite path`);
    assert(suite.secondsMeasured <= WINDOWS_RISK_LIMITS.suiteSecondsMax, `windowsRiskArguments: ${suite.name} is fast enough for the release gate`);
  }
  const totalSeconds = suites.reduce((sum, suite) => sum + suite.secondsMeasured, 0);
  assert(totalSeconds <= WINDOWS_RISK_LIMITS.totalSecondsMax, 'windowsRiskArguments: the set fits its time budget');
  return names.join(' ');
}

function main(): number {
  const reporter = systemReporter(process.env);
  reporter.output('suites', windowsRiskArguments(WINDOWS_RISK_SUITES));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main();
}
