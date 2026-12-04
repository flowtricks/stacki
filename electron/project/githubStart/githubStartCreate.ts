// Makes a new site from a GitHub repository: one branch copied into a NEW folder with `git clone`, its history
// dropped unless the person keeps it, then the steps every new site gets (handlers/projectHandlers.ts finishNewSite:
// the chosen formatter swapped in, Stacki's defaults, the install with the chosen manager, a first commit).
//
// Why a clone rather than the tarball: git is already the app's tool for GitHub, it speaks the GitHub connection's
// credentials, and `--depth 1` downloads one snapshot just as a tarball would. A private repository is reached with
// the connection's token passed to git in its environment (GIT_CONFIG_*), never on a command line.
//
// The clone's address and the token are injected, so the tests clone a local fixture repository, never GitHub.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { err, ok, type Result } from '../../../shared/core/result';
import { GITHUB_START_LIMITS, githubFullName, type GitHubStartProblem, type GitHubStartRequest } from '../../../shared/ipc/githubStart';
import { cloneIntoNewFolder } from '../cloneFolder';
import { newSiteDirectory } from '../starter';

export const GITHUB_CLONE_BASE = 'https://github.com';

export interface GitHubStartHost {
  /** Where repositories are cloned from: GitHub, or a test's folder of bare repositories. */
  readonly cloneBase: string;
  readonly token: string | undefined;
  /** Runs git in `directory`; rejects with git's own words. */
  readonly git: (
    directory: string,
    argumentsList: readonly string[],
    options: { readonly env: NodeJS.ProcessEnv; readonly timeoutMs: number },
  ) => Promise<unknown>;
  readonly onLog: (text: string) => void;
  /** The steps every new site gets, the install among them; a failure there is the caller's to report. */
  readonly finish: (projectPath: string, request: GitHubStartRequest) => Promise<void>;
}

export async function createFromGitHub(
  host: GitHubStartHost,
  request: GitHubStartRequest,
): Promise<Result<{ readonly projectPath: string }, GitHubStartProblem>> {
  let projectPath: string;
  try {
    projectPath = newSiteDirectory(request.parentPath, request.name);
  } catch (error: unknown) {
    return err({ code: 'target-exists', detail: error instanceof Error ? error.message : String(error) });
  }
  const fullName = githubFullName(request.source);
  host.onLog(
    `> git clone ${request.keepHistory ? '' : '--depth 1 '}${host.cloneBase}/${fullName}${request.source.branch === undefined ? '' : ` (${request.source.branch})`}\n\n`,
  );
  try {
    await cloneIntoNewFolder(projectPath, () =>
      host.git(projectPath, cloneArguments(host.cloneBase, request), {
        env: cloneEnvironment(host.cloneBase, host.token),
        timeoutMs: GITHUB_START_LIMITS.downloadMsMax,
      }),
    );
  } catch (error: unknown) {
    return err(cloneProblem(error instanceof Error ? error.message : String(error), { connected: host.token !== undefined, branch: request.source.branch }));
  }
  if (!request.keepHistory) {
    // A fresh project: the repository's history and its remote stay with the repository.
    fs.rmSync(path.join(projectPath, '.git'), { recursive: true, force: true });
    assert(!fs.existsSync(path.join(projectPath, '.git')), 'createFromGitHub: a site without history has no .git');
  }
  renamePackage(projectPath);
  try {
    await host.finish(projectPath, request);
  } catch (error: unknown) {
    // The copy is there; opening it installs again (the install on open), where Try again and the output are.
    host.onLog(`\n(${error instanceof Error ? error.message : String(error)})\n`);
  }
  return ok({ projectPath });
}

export function cloneArguments(cloneBase: string, request: GitHubStartRequest): readonly string[] {
  const branch = request.source.branch === undefined ? [] : ['--branch', request.source.branch];
  const depth = request.keepHistory ? [] : ['--depth', '1'];
  // `--` ends the options: nothing after it is read as one, whatever the address holds.
  return ['clone', '--single-branch', '--no-tags', ...depth, ...branch, '--', `${cloneBase}/${githubFullName(request.source)}.git`, '.'];
}

// The token as an HTTP header for this one clone, the way GitHub's own checkout action passes it: kept out of the
// process's arguments, the folder's git config and the remote's address.
export function cloneEnvironment(cloneBase: string, token: string | undefined): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  if (token === undefined || !cloneBase.startsWith('https://')) {
    return environment;
  }
  const basic = Buffer.from(`x-access-token:${token}`, 'utf8').toString('base64');
  return {
    ...environment,
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: `http.${cloneBase}/.extraheader`,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}`,
  };
}

/** Why git could not clone, from what it said. */
export function cloneProblem(message: string, context: { readonly connected: boolean; readonly branch: string | undefined }): GitHubStartProblem {
  const { connected, branch } = context;
  const detail = message.trim().slice(-900);
  if (branch !== undefined && /Remote branch .* not found|couldn't find remote ref/i.test(message)) {
    return { code: 'branch-missing', detail: branch };
  }
  if (/Could not resolve host|unable to access|Failed to connect|Network is unreachable|timed out/i.test(message)) {
    return { code: 'offline', detail };
  }
  if (
    /Repository not found|not found|does not appear to be a git repository|Authentication failed|could not read Username|terminal prompts disabled/i.test(
      message,
    )
  ) {
    return { code: connected ? 'not-found' : 'private-needs-connection', detail };
  }
  return { code: 'failed', detail };
}

// The package is the site, so it takes the site's name, as a starter's does (electron/project/starter.ts).
function renamePackage(projectPath: string): void {
  const file = path.join(projectPath, 'package.json');
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    const manifest = toRecord(raw);
    if (manifest !== undefined) {
      const named = {
        ...manifest,
        name: path
          .basename(projectPath)
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, '-'),
      };
      fs.writeFileSync(file, `${JSON.stringify(named, undefined, 2)}\n`, 'utf8');
    }
  } catch {
    // No package.json, or an unusual one: not worth failing the site over.
  }
}
