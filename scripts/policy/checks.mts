// The checks every gate runs, in one place: the git hooks and every agent
// harness call these functions, so a human commit and an agent edit are held
// to the same rules by the same code (docs/enforcement.md).
//
// Three scopes, from fastest to fullest:
// - checkFiles: files an edit just touched. Prettier, the policy scan, ESLint.
// - checkChanged: everything that differs from HEAD, plus the type checker.
// - The full gate, `npm test`, is not here: it builds and runs every test.

import fs from 'node:fs';
import path from 'node:path';
import { assert } from './assert.mts';
import { canSkipCheck, readCheckMarker, toolDigest, writeCheckMarker } from './checkMarker.mts';
import { runChild, type ChildResult } from './child.mts';
import { checkStudio, studioAffected } from './studioChecks.mts';
import { POLICY_LIMITS } from './limits.mts';
import { formatViolations, isExempt, normalizePath, scanPaths } from './scan.mts';

export type CheckOutcome = { readonly kind: 'pass' } | { readonly kind: 'fail'; readonly report: string };

// How Prettier treats the files: rewrite them in place (an agent's own edit,
// where formatting is deterministic and a round trip is waste), or only check
// them (a commit, where the author decides what is staged).
export type FormatMode = 'write' | 'check';

// ESLint is the expensive check (a type-aware program load even for one file),
// and its verdict can change when a later edit changes a type. An agent's edit
// therefore runs Prettier and the policy scan only; the stop boundary and the
// commit run ESLint over the full change set (dx-plan.md A3).
export type EslintMode = 'run' | 'skip';

const LINTED_EXTENSIONS = new Set(['.cjs', '.js', '.jsx', '.mjs', '.mts', '.ts', '.tsx']);
// Each build target has its own module and library settings. The broad root
// program alone cannot catch an import that fails the Electron build.
// The dist/ roots the test tree loads through the `#dist/*` import map in
// package.json. The root program includes test/**/*, so a missing root turns
// into thousands of TS2307 lines that describe the checkout, not the change
// (corrections.md C-02). The dist-paths test pins this list against the imports
// the tests actually write.
export const DIST_ROOTS = ['electron', 'scripts', 'shared'] as const;

export function repositoryRoot(): string {
  return path.resolve(import.meta.dirname, '..', '..');
}

export function checkFiles(root: string, candidates: readonly string[], options: { readonly format: FormatMode; readonly eslint: EslintMode }): CheckOutcome {
  const files = relevantFiles(root, candidates);
  const sections: string[] = [];
  // Batches bound each child's command line and memory; every file is checked.
  const batchSize = POLICY_LIMITS.filesPerCheckMax;
  for (let start = 0; start < files.length; start += batchSize) {
    sections.push(...checkBatch(root, files.slice(start, start + batchSize), options.format, options.eslint));
  }
  if (studioAffected(candidates.map((file) => normalizePath(root, file)))) {
    const studio = checkStudio(root, options.format);
    if (studio.status !== 0) {
      sections.push(section('Studio', studio.stdout + studio.stderr));
    }
  }
  return outcome(sections);
}

function checkBatch(root: string, files: readonly string[], format: FormatMode, eslint: EslintMode): string[] {
  assert(files.length > 0, 'checkBatch: a batch has files');
  assert(files.length <= POLICY_LIMITS.filesPerCheckMax, 'checkBatch: batch exceeds the limit');
  const sections: string[] = [];
  const formatted = runPrettier(root, files, format);
  if (formatted.status !== 0) {
    sections.push(section('Prettier', formatted.stdout + formatted.stderr));
  }
  const violations = scanPaths(root, files);
  if (violations.length > 0) {
    sections.push(section('Policy scan', formatViolations(violations)));
  }
  if (eslint === 'run') {
    const linted = files.filter((file) => LINTED_EXTENSIONS.has(path.extname(file)));
    if (linted.length > 0) {
      const lint = runEslint(root, linted);
      if (lint.status !== 0) {
        sections.push(section('ESLint', lint.stdout + lint.stderr));
      }
    }
  }
  return sections;
}

export function checkChanged(root: string): CheckOutcome {
  const files = changedFiles(root);
  // Nothing changed since a passing check on this HEAD with this toolchain:
  // there is nothing new to learn (dx-plan.md A1). check:local and CI do not
  // take this path.
  if (files.length === 0 && checkoutPassedRecently(root)) {
    return { kind: 'pass' };
  }
  const fileOutcome = checkFiles(root, files, { format: 'check', eslint: 'run' });
  const sections = fileOutcome.kind === 'fail' ? [fileOutcome.report] : [];
  // Config edits and deleted modules can break compilation without leaving a
  // changed TypeScript file. Incremental checks make unconditional coverage cheap.
  const missingDist = missingDistRoots(root);
  if (missingDist.length > 0) {
    sections.push(distAdvice(missingDist));
  } else {
    const types = runTypeCheck(root);
    if (types.status !== 0) {
      sections.push(section('TypeScript', types.stdout + types.stderr));
    }
  }
  const paths = runSourcePathCheck(root);
  if (paths.status !== 0) {
    sections.push(section('Test source paths', paths.stdout + paths.stderr));
  }
  const result = outcome(sections);
  if (files.length === 0 && result.kind === 'pass') {
    rememberCheckoutPass(root);
  }
  return result;
}

// The marker names HEAD, the toolchain, and dist's roots. dist's content is not
// keyed: a rebuild from a dirty tree that is then reverted leaves the marker
// valid while the compiler reads the rebuilt output. check:local and CI run
// everything, so the hole costs one local answer, never a released one.
function checkoutPassedRecently(root: string): boolean {
  const tools = toolDigest(root);
  if (tools === undefined) {
    return false;
  }
  return canSkipCheck(readCheckMarker(root), headCommit(root), tools, missingDistRoots(root));
}

function rememberCheckoutPass(root: string): void {
  const tools = toolDigest(root);
  if (tools === undefined) {
    return;
  }
  writeCheckMarker(root, { head: headCommit(root), tools });
}

function headCommit(root: string): string {
  return git(root, ['rev-parse', 'HEAD']).trim();
}

// dist/ roots the type checker needs and the checkout does not have.
export function missingDistRoots(root: string): readonly string[] {
  assert(path.isAbsolute(root), 'missingDistRoots: the root is absolute');
  return DIST_ROOTS.filter((name) => {
    const status = fs.statSync(path.join(root, 'dist', name), { throwIfNoEntry: false });
    return status === undefined || !status.isDirectory();
  });
}

// One line, with the one command that fixes it.
export function distAdvice(missing: readonly string[]): string {
  assert(missing.length > 0, 'distAdvice: something is missing');
  const names = missing.map((name) => `dist/${name}`).join(', ');
  const verb = missing.length === 1 ? 'is' : 'are';
  return `The type checker reads ${names}, which ${verb} missing. Run \`npm run build:runtime\` to build dist/.`;
}

// A partial dist/ (a module moved or a build interrupted) resolves some imports
// and not others; the compiler output then names the unbuilt module. Only a
// module whose source exists is a build prerequisite — a test importing a
// module with no source is a defect the rebuild would not fix, so its TS2307 is
// reported unchanged.
export function unbuiltDistAdvice(root: string, compilerOutput: string): string | undefined {
  assert(path.isAbsolute(root), 'unbuiltDistAdvice: the root is absolute');
  const specifiers = new Set([...compilerOutput.matchAll(/Cannot find module '(#dist\/[^']+)'/g)].map((match) => match[1]));
  const unbuilt = [...specifiers].filter((specifier): specifier is string => specifier !== undefined && sourceExists(root, specifier)).sort();
  if (unbuilt.length === 0) {
    return undefined;
  }
  const first = unbuilt[0];
  assert(first !== undefined, 'unbuiltDistAdvice: a first module exists');
  const more = unbuilt.length - 1;
  const rest = more === 0 ? '' : ` and ${more} more`;
  return `The type checker cannot resolve ${first}${rest} under dist/; run \`npm run build:runtime\` to rebuild it.`;
}

function sourceExists(root: string, specifier: string): boolean {
  assert(specifier.startsWith('#dist/'), 'sourceExists: a #dist/ specifier');
  assert(specifier.endsWith('.js'), 'sourceExists: a compiled JavaScript specifier');
  const modulePath = path.posix.normalize(specifier.slice('#dist/'.length, -'.js'.length));
  if (modulePath.startsWith('..')) {
    return false;
  }
  return ['.ts', '.tsx', '.mts'].some((extension) => fs.existsSync(path.join(root, modulePath + extension)));
}

// Files that differ from HEAD — staged, unstaged, or new and not ignored —
// that still exist. A deletion needs no check of its own.
export function changedFiles(root: string): readonly string[] {
  const tracked = git(root, ['diff', '--name-only', '-z', 'HEAD']);
  const untracked = git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  const names = new Set([...splitNul(tracked), ...splitNul(untracked)]);
  return [...names].filter((file) => fs.existsSync(path.join(root, file))).sort();
}

export function stagedFiles(root: string): readonly string[] {
  const staged = git(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR']);
  return splitNul(staged);
}

export function runTypeCheck(root: string): ChildResult {
  const missingDist = missingDistRoots(root);
  if (missingDist.length > 0) {
    return { status: 1, stdout: '', stderr: distAdvice(missingDist) };
  }
  // The pool runs the seven programs three at a time and stops at the first
  // failure; this call stays synchronous for the hook, so the concurrency lives
  // in that child process.
  const result = runChild(process.execPath, [path.join(root, 'scripts', 'policy', 'typeCheckPool.mts')], { cwd: root });
  if (result.status !== 0) {
    const advice = unbuiltDistAdvice(root, result.stdout);
    if (advice !== undefined) {
      return { status: 1, stdout: '', stderr: advice };
    }
  }
  return result;
}

export function runSourcePathCheck(root: string): ChildResult {
  return runChild(process.execPath, ['test/scripts/gate/sourcePaths.test.js'], { cwd: root });
}

export function runEslint(root: string, files: readonly string[]): ChildResult {
  assert(files.length <= POLICY_LIMITS.filesPerCheckMax, 'runEslint: file limit exceeded');
  const eslint = path.join(root, 'node_modules', 'eslint', 'bin', 'eslint.js');
  // No --cache: ESLint keys a cached result on the linted file and the config only, but the type-aware rules also read the types of every file it
  // imports. A changed dependency therefore left a stale "unsafe argument" verdict that no re-run could clear.
  // The heap is the full gate's (the eslint check in scripts/gate/runTests.ts): type-aware lint of the whole tree, as check:local runs it,
  // passes Node's default heap of about 4 GB and is aborted. The two stay equal; the gate compiles to CommonJS and cannot import this module.
  const argumentsList = ['--max-old-space-size=6144', eslint, '--no-cache', '--max-warnings', '0', '--no-warn-ignored', ...files];
  return runChild(process.execPath, argumentsList, { cwd: root });
}

function runPrettier(root: string, files: readonly string[], mode: FormatMode): ChildResult {
  assert(files.length <= POLICY_LIMITS.filesPerCheckMax, 'runPrettier: file limit exceeded');
  const prettier = path.join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
  const action = mode === 'write' ? '--write' : '--check';
  const argumentsList = [prettier, action, '--ignore-unknown', '--log-level', 'warn', ...files];
  return runChild(process.execPath, argumentsList, { cwd: root });
}

// Normalized, existing, and not exempt. Bounded by the scan's file limit: a
// change larger than the repository limit is a mistake to stop at.
function relevantFiles(root: string, candidates: readonly string[]): readonly string[] {
  assert(candidates.length <= POLICY_LIMITS.scanFilesMax, 'relevantFiles: file limit exceeded');
  const files = candidates
    .map((file) => normalizePath(root, file))
    .filter((file) => !file.startsWith('..'))
    .filter((file) => !isExempt(file))
    .filter((file) => fs.existsSync(path.join(root, file)));
  return [...new Set(files)];
}

function git(root: string, argumentsList: readonly string[]): string {
  const result = runChild('git', argumentsList, { cwd: root });
  assert(result.status === 0, `git ${argumentsList.join(' ')} failed: ${result.stderr}`);
  return result.stdout;
}

function splitNul(text: string): readonly string[] {
  return text.split('\0').filter((entry) => entry.length > 0);
}

function section(title: string, body: string): string {
  return `── ${title} ──\n${body.trim()}`;
}

function outcome(sections: readonly string[]): CheckOutcome {
  if (sections.length === 0) {
    return { kind: 'pass' };
  }
  return { kind: 'fail', report: sections.join('\n\n') };
}
