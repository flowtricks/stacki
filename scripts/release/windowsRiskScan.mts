#!/usr/bin/env node
// Usage (check.yml's policy job, and release:preflight):
//
//   node --experimental-strip-types scripts/release/windowsRiskScan.mts            check against the baseline
//   node --experimental-strip-types scripts/release/windowsRiskScan.mts --write    rewrite the baseline (only ever lower)
//
// A cheap static check for the Windows-only and shared-runner bug classes that failed on GitHub after
// the local gate was green, most of them in the 1.4.24 release. Each rule is a pattern the fix for it
// replaced with a helper; the check stops the old pattern coming back anywhere new. It is a ratchet:
// the counts that exist today are recorded per file in windowsRiskBaseline.json, a file may never
// have more of a pattern than its baseline, and a new file has none. Fixing an old one lowers the
// count; `--write` records that, and refuses to raise any count.
//
// It is a scan of text, not of types, so each rule is narrow (a near miss is in the test) and says
// which helper to use instead. Why not an ESLint rule: the ESLint plugin is a protected file
// (AGENTS.md); docs/release-workflow-approvals.md proposes moving these rules there.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { assert } from '../policy/assert.mts';
import { runChild } from '../policy/child.mts';

export const SCAN_LIMITS = {
  filesMax: 20_000,
  fileBytesMax: 2 * 1024 * 1024,
  findingsShownMax: 40,
  baselineBytesMax: 256 * 1024,
} as const satisfies Record<string, number>;

export const BASELINE_PATH = 'scripts/release/windowsRiskBaseline.json';
export const SCAN_SELF_TEST = 'test/scripts/release/windowsRiskScan.test.ts';

export interface ScanRule {
  readonly id: string;
  readonly pattern: RegExp;
  // A line that matches the pattern and this is not a finding (the helper itself, a comment).
  readonly except: RegExp | undefined;
  readonly applies: (file: string) => boolean;
  // The rule holds only in a file whose text has this too; undefined holds it in every file.
  readonly fileHas: RegExp | undefined;
  readonly instead: string;
}

const SOURCE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const isTest = (file: string): boolean => /^(?:studio\/)?test\//.test(file);

export const SCAN_RULES: readonly ScanRule[] = [
  {
    // 1.4.24, seoGeneratedAstro, siteSettingsBuild, deepLinkService: `fs.realpathSync` keeps Windows'
    // 8.3 short temp path (RUNNER~1); Vite and Desktop use the native long one, and Astro silently drops styles.
    id: 'short-temp-path',
    pattern: /realpathSync\((?:[^)]*\()?[^)]*tmpdir\(/,
    except: undefined,
    applies: (file) => SOURCE.test(file),
    fileHas: undefined,
    instead: 'longTemporaryFolder(prefix) (test/helpers/longTemporaryFolder.ts) or fs.realpathSync.native',
  },
  {
    // 1.4.24, sheetSourceBuild: `--import=C:\...` is a URL with scheme `c:` (ERR_UNSUPPORTED_ESM_URL_SCHEME).
    id: 'import-flag-path',
    pattern: /--import=(?:\$\{|['"`]\s*\+)/,
    except: /href\b|pathToFileURL/,
    applies: (file) => SOURCE.test(file),
    fileHas: undefined,
    instead: 'preloadImportFlag(file) (test/helpers/sheetServer.ts): a file:// URL',
  },
  {
    // 1.4.24, richToolbarChromium: the compositor refuses a capture now and then (UnknownVizError).
    id: 'raw-capture-page',
    pattern: /\.capturePage\(/,
    except: /capturePageRetrying/,
    applies: (file) => isTest(file) && file !== 'test/helpers/capturePage.js',
    fileHas: undefined,
    instead: 'capturePageRetrying(contents, ...) (test/helpers/capturePage.js)',
  },
  {
    // Windows has no `npm` executable, only `npm.cmd`: a spawn without a shell fails with ENOENT there.
    id: 'bare-package-manager-spawn',
    pattern: /\b(?:spawn|spawnSync|execFile|execFileSync)\(\s*['"](?:npm|npx|pnpm|yarn)['"]/,
    except: undefined,
    applies: (file) => SOURCE.test(file),
    fileHas: undefined,
    instead: 'the platform command (npm.cmd on Windows) through the repository\'s Windows command helper',
  },
  {
    // 1.4.38, sanityStudioTypes (full run 52624373240): Windows holds a folder for a moment after the process that ran
    // in it has ended, and the cleanup failed with EBUSY. A file that starts no process of its own is left alone.
    id: 'unretried-folder-removal',
    pattern: /\brm(?:Sync)?\(.*\brecursive: true/,
    except: /\bmaxRetries:/,
    applies: (file) => isTest(file) && SOURCE.test(file),
    fileHas: /\bchild_process\b/,
    instead: 'removeFolder(folder) (test/helpers/removeFolder.ts)',
  },
];

export interface Finding {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/** The findings in one file's text. Pure. */
export function scanText(file: string, text: string): readonly Finding[] {
  assert(text.length <= SCAN_LIMITS.fileBytesMax, `scanText: ${file} is within the size bound`);
  const findings: Finding[] = [];
  const rules = SCAN_RULES.filter((rule) => rule.applies(file) && (rule.fileHas === undefined || rule.fileHas.test(text)));
  if (rules.length === 0) {
    return findings;
  }
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const trimmed = line.trim();
    // A comment that names the old pattern explains it; it does not use it.
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) {
      continue;
    }
    for (const rule of rules) {
      if (rule.pattern.test(line)) {
        if (rule.except === undefined || !rule.except.test(line)) {
          findings.push({ rule: rule.id, file, line: index + 1, text: trimmed.slice(0, 160) });
        }
      }
    }
  }
  return findings;
}

/** rule -> file -> count. */
export type Baseline = Readonly<Record<string, Readonly<Record<string, number>>>>;

export function countFindings(findings: readonly Finding[]): Baseline {
  const counts: Record<string, Record<string, number>> = {};
  for (const rule of SCAN_RULES) {
    counts[rule.id] = {};
  }
  for (const finding of findings) {
    const byFile = counts[finding.rule];
    assert(byFile !== undefined, `countFindings: ${finding.rule} is a known rule`);
    byFile[finding.file] = (byFile[finding.file] ?? 0) + 1;
  }
  // Sorted, so the baseline file diffs cleanly.
  return Object.fromEntries(Object.entries(counts).map(([rule, byFile]) => [rule, Object.fromEntries(Object.entries(byFile).sort(([left], [right]) => left.localeCompare(right)))]));
}

export interface Comparison {
  // Files with more of a pattern than their baseline: these fail.
  readonly regressions: readonly { readonly rule: string; readonly file: string; readonly count: number; readonly allowed: number }[];
  // Files with fewer: `--write` records them.
  readonly improvements: number;
}

export function compareBaseline(current: Baseline, baseline: Baseline): Comparison {
  const regressions: { rule: string; file: string; count: number; allowed: number }[] = [];
  let improvements = 0;
  for (const rule of SCAN_RULES) {
    const now = current[rule.id] ?? {};
    const allowed = baseline[rule.id] ?? {};
    for (const [file, count] of Object.entries(now)) {
      const limit = allowed[file] ?? 0;
      if (count > limit) {
        regressions.push({ rule: rule.id, file, count, allowed: limit });
      }
    }
    for (const [file, limit] of Object.entries(allowed)) {
      if ((now[file] ?? 0) < limit) {
        improvements += 1;
      }
    }
  }
  return { regressions, improvements };
}

function parseObject(value: unknown, label: string): Readonly<Record<string, unknown>> {
  assert(typeof value === 'object', `${label} is an object`);
  assert(value !== null, `${label} is not null`);
  assert(!Array.isArray(value), `${label} is not a list`);
  return Object.fromEntries(Object.entries(value));
}

export function parseBaseline(text: string): Baseline {
  assert(text.length <= SCAN_LIMITS.baselineBytesMax, 'parseBaseline: the baseline is within its bound');
  const parsed: unknown = JSON.parse(text);
  const input = parseObject(parsed, 'parseBaseline: the baseline');
  const result: Record<string, Record<string, number>> = {};
  for (const [rule, byFile] of Object.entries(input)) {
    assert(
      SCAN_RULES.some((candidate) => candidate.id === rule),
      `parseBaseline: ${rule} is a known rule`,
    );
    const counts: Record<string, number> = {};
    for (const [file, count] of Object.entries(parseObject(byFile, `parseBaseline: ${rule} maps files to counts`))) {
      assert(typeof count === 'number', `parseBaseline: ${rule} ${file} is a number`);
      assert(Number.isSafeInteger(count), `parseBaseline: ${rule} ${file} is a whole count`);
      assert(count > 0, `parseBaseline: ${rule} ${file} is positive`);
      counts[file] = count;
    }
    result[rule] = counts;
  }
  return result;
}

/** A rewrite may only lower counts: a raised count would hide a new finding. */
export function loweredOnly(current: Baseline, baseline: Baseline): boolean {
  return compareBaseline(current, baseline).regressions.length === 0;
}

function trackedSources(root: string): readonly string[] {
  const listed = runChild('git', ['ls-files', '--', 'electron', 'shared', 'src', 'scripts', 'test', 'studio/src', 'studio/test', 'studio/scripts'], { cwd: root });
  assert(listed.status === 0, `git ls-files failed: ${listed.stderr}`);
  // The scan's own test holds every pattern as a sample on purpose.
  const files = listed.stdout.split('\n').filter((file) => SOURCE.test(file) && file !== SCAN_SELF_TEST);
  assert(files.length <= SCAN_LIMITS.filesMax, 'trackedSources: the file list is within its bound');
  return files;
}

export function scanRepository(root: string): readonly Finding[] {
  const findings: Finding[] = [];
  for (const file of trackedSources(root)) {
    const absolute = path.join(root, file);
    // A file deleted in the working tree is still listed until it is staged.
    if (!fs.existsSync(absolute)) {
      continue;
    }
    if (fs.statSync(absolute).size > SCAN_LIMITS.fileBytesMax) {
      continue;
    }
    findings.push(...scanText(file, fs.readFileSync(absolute, 'utf8')));
  }
  return findings;
}

function main(argumentsList: readonly string[]): number {
  const root = process.cwd();
  const write = argumentsList.includes('--write');
  const findings = scanRepository(root);
  const current = countFindings(findings);
  const baselineFile = path.join(root, BASELINE_PATH);
  if (write && !fs.existsSync(baselineFile)) {
    // The first baseline records today's counts; every later write may only lower them.
    fs.writeFileSync(baselineFile, `${JSON.stringify(current, undefined, 2)}\n`);
    console.log(`windowsRiskScan: first baseline written (${findings.length} finding(s)).`);
    return 0;
  }
  const baseline = fs.existsSync(baselineFile) ? parseBaseline(fs.readFileSync(baselineFile, 'utf8')) : {};
  const comparison = compareBaseline(current, baseline);
  if (comparison.regressions.length > 0) {
    console.error(`windowsRiskScan: ${comparison.regressions.length} file(s) use a pattern that failed on Windows or a shared runner:`);
    const shown = new Set(comparison.regressions.map((regression) => `${regression.rule} ${regression.file}`));
    for (const finding of findings.filter((candidate) => shown.has(`${candidate.rule} ${candidate.file}`)).slice(0, SCAN_LIMITS.findingsShownMax)) {
      const rule = SCAN_RULES.find((candidate) => candidate.id === finding.rule);
      console.error(`  ${finding.file}:${finding.line} [${finding.rule}] ${finding.text}\n    use ${rule?.instead ?? 'the helper'}`);
    }
    return 1;
  }
  if (write) {
    assert(loweredOnly(current, baseline), 'windowsRiskScan --write only lowers the baseline');
    fs.writeFileSync(baselineFile, `${JSON.stringify(current, undefined, 2)}\n`);
    console.log(`windowsRiskScan: baseline written (${findings.length} known finding(s)).`);
    return 0;
  }
  const lowered = comparison.improvements > 0 ? ` ${comparison.improvements} count(s) went down: run with --write to lock that in.` : '';
  console.log(`windowsRiskScan: no new Windows-risk patterns (${findings.length} known, in the baseline).${lowered}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main(process.argv.slice(2));
}
