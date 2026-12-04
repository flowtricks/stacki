// Reads what "Start from GitHub" needs to know about a repository before anything is downloaded: its default branch,
// whether it is private, and, from the root listing and package.json alone, the package manager and formatter it
// already uses (shared/properties/formatting/formatterDetection.ts decides; this gathers the same facts a local
// project gives it). Every answer is GitHub's REST API, read with the GitHub connection's token when there is one.
//
// The fetch, the API's address and the token are injected, so the tests answer from a fake server, never GitHub.
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import { toArray, toRecord } from '../../../shared/core/record';
import { FORMATTER_FACT_LIMITS, detectFormatter, factFileNames, VITE_CONFIG_FILES } from '../../../shared/properties/formatting/formatterDetection';
import { CREATE_FORMATTERS } from '../../../shared/properties/formatting/formatterRegistry';
import { parsePackageManagerField, type PackageManager } from '../../../shared/properties/packageManager';
import {
  GITHUB_START_LIMITS,
  branchValid,
  type GitHubSource,
  type GitHubStartInspection,
  type GitHubStartProblem,
  type RepositoryFormatter,
} from '../../../shared/ipc/githubStart';

export const GITHUB_API_BASE = 'https://api.github.com';
const REQUEST_TIMEOUT_MS = 20_000;

export interface GitHubApi {
  readonly fetch: typeof fetch;
  readonly apiBase: string;
  /** The GitHub connection's token; undefined without one (public repositories still work). */
  readonly token: string | undefined;
}

type Answer =
  | { readonly kind: 'json'; readonly value: unknown }
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'problem'; readonly problem: GitHubStartProblem; readonly status: number };

export async function inspectRepository(api: GitHubApi, source: GitHubSource): Promise<Result<GitHubStartInspection, GitHubStartProblem>> {
  const repositoryPath = `/repos/${encodeURIComponent(source.owner)}/${encodeURIComponent(source.name)}`;
  const repository = await request(api, repositoryPath, 'json');
  if (repository.kind === 'problem') {
    return err(repository.problem);
  }
  assert(repository.kind === 'json', 'inspectRepository: the repository answer was asked for as JSON');
  const fields = toRecord(repository.value);
  const defaultBranch = fields?.['default_branch'];
  if (typeof defaultBranch !== 'string' || !branchValid(defaultBranch)) {
    return err({ code: 'failed', detail: 'GitHub answered without a default branch.' });
  }
  const branch = source.branch ?? defaultBranch;
  const ref = `?ref=${encodeURIComponent(branch)}`;
  const root = await request(api, `${repositoryPath}/contents/${ref}`, 'json');
  if (root.kind === 'problem') {
    return err(root.status === 404 ? { code: 'branch-missing', detail: branch } : root.problem);
  }
  assert(root.kind === 'json', 'inspectRepository: the root listing was asked for as JSON');
  const rootNames = (toArray(root.value) ?? []).slice(0, GITHUB_START_LIMITS.rootNamesMax).flatMap((entry) => {
    const name = toRecord(entry)?.['name'];
    return typeof name === 'string' ? [name] : [];
  });
  const names = new Set(rootNames);
  const packageJson = names.has('package.json') ? await rawJson(api, `${repositoryPath}/contents/package.json${ref}`) : undefined;
  const configTexts: Record<string, string> = {};
  // Only the files whose text decides: a Vite config that may import Vite+, a Deno config that may format.
  for (const file of [...VITE_CONFIG_FILES, 'deno.json', 'deno.jsonc']) {
    if (names.has(file)) {
      const text = await request(api, `${repositoryPath}/contents/${encodeURIComponent(file)}${ref}`, 'text');
      if (text.kind === 'text' && text.value.length <= FORMATTER_FACT_LIMITS.configBytesMax) {
        configTexts[file] = text.value;
      }
    }
  }
  const factNames = new Set(factFileNames());
  const detection = detectFormatter({ rootNames: rootNames.filter((name) => factNames.has(name)), packageJson, configTexts, installed: {} });
  return ok({
    defaultBranch: branch,
    manager: managerOf(rootNames, packageJson),
    formatter: repositoryFormatterOf(detection),
    isPrivate: fields?.['private'] === true,
  });
}

/** The formatter as the dialog offers it: one a new site can be set up with, another tool, or none. */
export function repositoryFormatterOf(detection: ReturnType<typeof detectFormatter>): RepositoryFormatter {
  switch (detection.kind) {
    case 'formatter': {
      const offered = CREATE_FORMATTERS.find((id) => id === detection.id);
      return offered === undefined || offered === 'none' ? { kind: 'none' } : { kind: 'formatter', id: offered };
    }
    case 'other':
      return { kind: 'other', name: detection.name };
    case 'none':
      return { kind: 'none' };
    default: {
      const exhaustive: never = detection;
      return exhaustive;
    }
  }
}

/** package.json's packageManager field, else the lockfile in the root, as electron/project/packageManager.ts reads a local one. */
export function managerOf(rootNames: readonly string[], packageJson: unknown): PackageManager | undefined {
  const declared = parsePackageManagerField(toRecord(packageJson)?.['packageManager']);
  if (declared !== undefined) {
    return declared;
  }
  const names = new Set(rootNames);
  if (names.has('pnpm-lock.yaml') || names.has('pnpm-workspace.yaml')) {
    return 'pnpm';
  }
  if (names.has('yarn.lock')) {
    return 'yarn';
  }
  if (names.has('bun.lock') || names.has('bun.lockb')) {
    return 'bun';
  }
  if (names.has('package-lock.json') || names.has('npm-shrinkwrap.json')) {
    return 'npm';
  }
  return undefined;
}

async function rawJson(api: GitHubApi, path: string): Promise<unknown> {
  const answer = await request(api, path, 'text');
  if (answer.kind !== 'text') {
    return undefined;
  }
  try {
    const parsed: unknown = JSON.parse(answer.value);
    return parsed;
  } catch {
    return undefined;
  }
}

async function request(api: GitHubApi, path: string, as: 'json' | 'text'): Promise<Answer> {
  const headers: Record<string, string> = {
    accept: as === 'json' ? 'application/vnd.github+json' : 'application/vnd.github.raw',
    'x-github-api-version': '2022-11-28',
  };
  if (api.token !== undefined) {
    headers['authorization'] = `Bearer ${api.token}`;
  }
  let response: Response;
  try {
    response = await api.fetch(`${api.apiBase}${path}`, { headers, redirect: 'follow', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (error: unknown) {
    return { kind: 'problem', status: 0, problem: { code: 'offline', detail: error instanceof Error ? error.message : String(error) } };
  }
  if (!response.ok) {
    return { kind: 'problem', status: response.status, problem: problemOf(response, { connected: api.token !== undefined }) };
  }
  const length = Number(response.headers.get('content-length') ?? '0');
  if (length > GITHUB_START_LIMITS.answerBytesMax) {
    return { kind: 'problem', status: response.status, problem: { code: 'failed', detail: 'GitHub’s answer is larger than expected.' } };
  }
  const body = await response.text();
  if (body.length > GITHUB_START_LIMITS.answerBytesMax) {
    return { kind: 'problem', status: response.status, problem: { code: 'failed', detail: 'GitHub’s answer is larger than expected.' } };
  }
  if (as === 'text') {
    return { kind: 'text', value: body };
  }
  try {
    const value: unknown = JSON.parse(body);
    return { kind: 'json', value };
  } catch {
    return { kind: 'problem', status: response.status, problem: { code: 'failed', detail: 'GitHub’s answer could not be read.' } };
  }
}

// A private repository answers 404 to someone who cannot see it, exactly as a missing one does: without a connection
// the person is told it may be private; with one, that it is not there (or not theirs).
function problemOf(response: Response, { connected }: { readonly connected: boolean }): GitHubStartProblem {
  const detail = `${response.status} ${response.statusText}`.trim();
  if (response.status === 404) {
    return { code: connected ? 'not-found' : 'private-needs-connection', detail };
  }
  if (response.status === 403 || response.status === 429) {
    if (response.headers.get('x-ratelimit-remaining') === '0' || response.status === 429) {
      return { code: 'rate-limited', detail };
    }
    return { code: connected ? 'not-found' : 'private-needs-connection', detail };
  }
  if (response.status === 401) {
    return { code: 'private-needs-connection', detail };
  }
  return { code: 'failed', detail };
}
