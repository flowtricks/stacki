import { assert } from '../../shared/core/assert';

/** A GitHub CLI version as the three numbers `gh --version` prints. */
export interface GitHubCLIVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/**
 * The first gh that can hold a second account on github.com. Why this exact version: the v2.40.0 release notes say
 * "multi-account support is introduced to gh for GitHub.com and GitHub Enterprise" (several accounts on one host, and
 * `gh auth switch`). An older gh stops at "already logged in, re-authenticate?", a question Stacki's disabled prompts
 * cannot answer, so the sign-in would wait for input that never comes.
 */
export const GITHUB_CLI_MULTI_ACCOUNT_VERSION: GitHubCLIVersion = { major: 2, minor: 40, patch: 0 };

// Why bounded: `gh --version` prints two short lines; anything far longer is not that output.
const VERSION_OUTPUT_CHARS_MAX = 4096;
// Each part has at most four digits, so every part is a safe integer and the comparison cannot overflow.
const VERSION_LINE = /^gh version (\d{1,4})\.(\d{1,4})\.(\d{1,4})(?![\d.])/;

/**
 * Reads the version from what `gh --version` printed. An answer that cannot be read is `undefined` (unknown), never
 * "old": a gh whose output Stacki does not recognize is let through rather than blocked on a guess.
 */
export function parseGitHubCLIVersion(output: string): GitHubCLIVersion | undefined {
  if (output.length > VERSION_OUTPUT_CHARS_MAX) {
    return undefined;
  }
  const firstLine = output.split('\n', 1)[0] ?? '';
  const match = VERSION_LINE.exec(firstLine.trim());
  if (match === null) {
    return undefined;
  }
  const [, major, minor, patch] = match;
  if (major === undefined || minor === undefined || patch === undefined) {
    return undefined;
  }
  const version = { major: Number(major), minor: Number(minor), patch: Number(patch) };
  assert(Number.isSafeInteger(version.major), 'The major version is a safe integer');
  assert(Number.isSafeInteger(version.minor), 'The minor version is a safe integer');
  assert(Number.isSafeInteger(version.patch), 'The patch version is a safe integer');
  return version;
}

/** Whether this gh is older than the first one that supports adding a second account. */
export function githubCLITooOld(version: GitHubCLIVersion): boolean {
  const minimum = GITHUB_CLI_MULTI_ACCOUNT_VERSION;
  if (version.major !== minimum.major) {
    return version.major < minimum.major;
  }
  if (version.minor !== minimum.minor) {
    return version.minor < minimum.minor;
  }
  return version.patch < minimum.patch;
}
