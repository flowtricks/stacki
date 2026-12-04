// "Start from GitHub" on the welcome screen (Desktop only): a repository becomes a NEW site in a new folder, a copy of
// one branch with no history unless the person keeps it, installed (shared/ipc/dependencyInstall.ts) and opened.
//
// `github:startStatus` says whether the app has a GitHub connection (the GitHub CLI signed in); `github:startRepositories`
// lists the person's repositories and templates when it has. `github:startInspect` reads one repository's default
// branch and, from its root listing and package.json only (no download), its package manager and formatter, so the
// dialog defaults to what the repository already uses. `github:startCreate` makes the site.
import { assert } from '../core/assert';
import { boolean, list, optional, pathText, record, text } from '../core/boundary';
import { err, ok, type Result } from '../core/result';
import { parseCreateFormatter, type CreateFormatter } from '../properties/formatting/formatterRegistry';
import { PACKAGE_MANAGERS, type PackageManager } from '../properties/packageManager';

export const GITHUB_START_LIMITS = {
  /** What the repository field accepts: a URL with a branch fits well within this. */
  sourceCharsMax: 400,
  ownerCharsMax: 39,
  nameCharsMax: 100,
  branchCharsMax: 255,
  /** Repositories listed: GitHub's largest page. */
  repositoriesMax: 100,
  /** A download that takes longer has stalled. */
  downloadMsMax: 5 * 60 * 1000,
  /** A repository answer or package.json larger than this is not what a site's root holds. */
  answerBytesMax: 1024 * 1024,
  /** Root entries looked at when choosing the defaults. */
  rootNamesMax: 1000,
} as const satisfies Record<string, number>;

/** A repository and, when the person named one, its branch. */
export interface GitHubSource {
  readonly owner: string;
  readonly name: string;
  readonly branch: string | undefined;
}

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const NAME_PATTERN = /^[\w.-]{1,100}$/;

/**
 * What the person typed or picked, as a repository: `owner/name`, `owner/name#branch`, a github.com address (with
 * `/tree/<branch>` or `.git`), or `git@github.com:owner/name.git`. Undefined when it is none of these.
 */
export function parseGitHubSource(input: string): GitHubSource | undefined {
  const value = input.trim();
  if (value.length === 0 || value.length > GITHUB_START_LIMITS.sourceCharsMax) {
    return undefined;
  }
  const ssh = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/.exec(value);
  if (ssh !== null) {
    return sourceOf(ssh[1], ssh[2], undefined);
  }
  const address = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+)\/([^/?#]+?)(?:\.git)?(?:\/tree\/([^?#]+))?\/?(?:[?#].*)?$/i.exec(value);
  if (address !== null) {
    return sourceOf(address[1], address[2], address[3] === undefined ? undefined : decodeBranch(address[3]));
  }
  if (value.includes('://') || value.includes(' ')) {
    return undefined;
  }
  const short = /^([^/#]+)\/([^/#]+)(?:#(.+))?$/.exec(value);
  if (short !== null) {
    return sourceOf(short[1], short[2], short[3]);
  }
  return undefined;
}

function decodeBranch(raw: string): string | undefined {
  try {
    return decodeURIComponent(raw.replace(/\/+$/, ''));
  } catch {
    return undefined;
  }
}

function sourceOf(owner: string | undefined, name: string | undefined, branch: string | undefined): GitHubSource | undefined {
  if (owner === undefined || name === undefined) {
    return undefined;
  }
  if (!OWNER_PATTERN.test(owner)) {
    return undefined;
  }
  if (!NAME_PATTERN.test(name) || name === '.' || name === '..') {
    return undefined;
  }
  if (branch !== undefined && !branchValid(branch)) {
    return undefined;
  }
  return { owner, name, branch: branch === undefined || branch.length === 0 ? undefined : branch };
}

/** Git's own rules for a branch name, those that matter on a command line: no leading dash, no `..`, no spaces or controls. */
export function branchValid(branch: string): boolean {
  if (branch.length === 0 || branch.length > GITHUB_START_LIMITS.branchCharsMax) {
    return false;
  }
  if (branch.startsWith('-') || branch.startsWith('/') || branch.endsWith('/') || branch.endsWith('.lock')) {
    return false;
  }
  if (branch.includes('..') || branch.includes('//') || branch.includes('@{')) {
    return false;
  }
  return !/[\s~^:?*[\\\x00-\x1f\x7f]/.test(branch);
}

export function parseGitHubSourceWire(input: unknown): GitHubSource {
  const fields = record(input);
  const owner = text(fields['owner']);
  const name = text(fields['name']);
  const branch = optional(text)(fields['branch']);
  const parsed = sourceOf(owner, name, branch);
  if (parsed === undefined) {
    throw new Error('GitHubSource: not a repository');
  }
  return parsed;
}

export const githubFullName = (source: Pick<GitHubSource, 'owner' | 'name'>): string => `${source.owner}/${source.name}`;

export interface GitHubStartRepository {
  readonly fullName: string;
  readonly isTemplate: boolean;
  readonly isPrivate: boolean;
}

export function parseGitHubStartRepositories(input: unknown): readonly GitHubStartRepository[] {
  const repositories = list((entry: unknown): GitHubStartRepository => {
    const fields = record(entry);
    const fullName = text(fields['fullName']);
    const source = parseGitHubSource(fullName);
    if (source === undefined || source.branch !== undefined) {
      throw new Error('GitHubStartRepository.fullName: not owner/name');
    }
    return { fullName, isTemplate: boolean(fields['isTemplate']), isPrivate: boolean(fields['isPrivate']) };
  })(input);
  if (repositories.length > GITHUB_START_LIMITS.repositoriesMax) {
    throw new Error('GitHubStartRepositories: exceeds limit');
  }
  return repositories;
}

/** The formatter a repository already uses, as the dialog offers it: one Stacki runs, another tool, or none. */
export type RepositoryFormatter =
  | { readonly kind: 'formatter'; readonly id: Exclude<CreateFormatter, 'none'> }
  | { readonly kind: 'other'; readonly name: 'dprint' | 'deno' }
  | { readonly kind: 'none' };

export interface GitHubStartInspection {
  readonly defaultBranch: string;
  /** The manager the repository's packageManager field or lockfile names; undefined when neither does. */
  readonly manager: PackageManager | undefined;
  readonly formatter: RepositoryFormatter;
  readonly isPrivate: boolean;
}

export const GITHUB_START_FAILURES = ['not-found', 'private-needs-connection', 'offline', 'rate-limited', 'branch-missing', 'target-exists', 'failed'] as const;
export type GitHubStartFailure = (typeof GITHUB_START_FAILURES)[number];

export interface GitHubStartProblem {
  readonly code: GitHubStartFailure;
  readonly detail: string;
}

function parseProblem(input: unknown): GitHubStartProblem {
  const fields = record(input);
  const code = GITHUB_START_FAILURES.find((known) => known === fields['code']);
  if (code === undefined) {
    throw new Error('GitHubStartProblem.code: unknown value');
  }
  const detail = text(fields['detail']);
  if (detail.length > 1000) {
    throw new Error('GitHubStartProblem.detail: exceeds limit');
  }
  return { code, detail };
}

function parseRepositoryFormatter(input: unknown): RepositoryFormatter {
  const fields = record(input);
  switch (fields['kind']) {
    case 'formatter': {
      const id = parseCreateFormatter(fields['id']);
      if (id === 'none') {
        throw new Error('RepositoryFormatter.id: none is its own kind');
      }
      return { kind: 'formatter', id };
    }
    case 'other': {
      const name = fields['name'];
      if (name !== 'dprint' && name !== 'deno') {
        throw new Error('RepositoryFormatter.name: unknown tool');
      }
      return { kind: 'other', name };
    }
    case 'none':
      return { kind: 'none' };
    default:
      throw new Error('RepositoryFormatter.kind: unknown value');
  }
}

export function parseGitHubStartInspectReply(input: unknown): Result<GitHubStartInspection, GitHubStartProblem> {
  const fields = record(input);
  if (fields['ok'] !== true) {
    return err(parseProblem(fields['error']));
  }
  const value = record(fields['value']);
  const defaultBranch = text(value['defaultBranch']);
  assert(branchValid(defaultBranch), 'GitHubStartInspection.defaultBranch: a branch name');
  const managerInput = value['manager'];
  const manager = managerInput === undefined ? undefined : PACKAGE_MANAGERS.find((known) => known === managerInput);
  if (managerInput !== undefined && manager === undefined) {
    throw new Error('GitHubStartInspection.manager: unknown value');
  }
  return ok({ defaultBranch, manager, formatter: parseRepositoryFormatter(value['formatter']), isPrivate: boolean(value['isPrivate']) });
}

/** The site's formatter: one to set up (and swap in for the repository's), or `keep` what the repository has. */
export type GitHubStartFormatter = CreateFormatter | 'keep';

export interface GitHubStartRequest {
  readonly source: GitHubSource;
  readonly parentPath: string;
  readonly name: string;
  readonly packageManager: PackageManager;
  readonly formatter: GitHubStartFormatter;
  readonly keepHistory: boolean;
}

export function parseGitHubStartRequest(input: unknown): GitHubStartRequest {
  const fields = record(input);
  const managerInput = fields['packageManager'];
  const packageManager = PACKAGE_MANAGERS.find((known) => known === managerInput);
  if (packageManager === undefined) {
    throw new Error('GitHubStartRequest.packageManager: unknown value');
  }
  const formatterInput = fields['formatter'];
  const formatter: GitHubStartFormatter = formatterInput === 'keep' ? 'keep' : parseCreateFormatter(formatterInput);
  const name = text(fields['name']);
  if (name.length === 0 || name.length > 255) {
    throw new Error('GitHubStartRequest.name: expected a folder name');
  }
  return {
    source: parseGitHubSourceWire(fields['source']),
    parentPath: pathText(fields['parentPath']),
    name,
    packageManager,
    formatter,
    keepHistory: boolean(fields['keepHistory']),
  };
}

export function parseGitHubStartCreateReply(input: unknown): Result<{ readonly projectPath: string }, GitHubStartProblem> {
  const fields = record(input);
  if (fields['ok'] !== true) {
    return err(parseProblem(fields['error']));
  }
  return ok({ projectPath: pathText(record(fields['value'])['projectPath']) });
}

export function parseGitHubStartStatus(input: unknown): { readonly connected: boolean } {
  return { connected: boolean(record(input)['connected']) };
}
