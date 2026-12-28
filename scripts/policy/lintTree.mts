#!/usr/bin/env node
// Runs ESLint over the whole repository, one group of folders at a time.
//
// The type-aware rules load TypeScript's view of every file they lint, and one ESLint process
// keeps all of it until it ends: about 6 GB for the whole tree, but at most about 3 GB for the
// largest group. Each group is its own process, so its memory is freed before the next starts.

import { pathToFileURL } from 'node:url';
import { repositoryRoot, runEslint } from './checks.mts';
import type { ChildResult } from './child.mts';

const FOLDERS = ['src', 'test', 'shared', 'electron'] as const;

export interface LintGroup {
  readonly target: string;
  readonly ignorePatterns: readonly string[];
}

/** The last group is everything the others leave out, so a new folder is linted without being named here. */
export const LINT_GROUPS: readonly LintGroup[] = [
  ...FOLDERS.map((folder) => ({ target: folder, ignorePatterns: [] })),
  { target: '.', ignorePatterns: FOLDERS.map((folder) => `${folder}/`) },
];

/** Lints every group, even after one fails, so a single run reports every finding. */
export function lintTree(lint: (argumentsList: readonly string[]) => ChildResult): ChildResult {
  const results = LINT_GROUPS.map((group) => lint([group.target, ...group.ignorePatterns.flatMap((pattern) => ['--ignore-pattern', pattern])]));
  return {
    status: results.find((result) => result.status !== 0)?.status ?? 0,
    stdout: results.map((result) => result.stdout).join(''),
    stderr: results.map((result) => result.stderr).join(''),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = repositoryRoot();
  const result = lintTree((argumentsList) => runEslint(root, argumentsList));
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.status === 0 ? 0 : 1;
}
